const Item = require('../models/Item');
const { TOPIC_TAXONOMY, getTopic } = require('../config/topicTaxonomy');
const { escapeRegex, phrasePattern, singularize } = require('../utils/textMatch');
const { FEED_PROJECTION, toPublicItem } = require('./feedService');

const MAX_QUERY_LENGTH = 100;
const MAX_WORDS = 8;
// Matches ranked per type. Counts beyond this are reported as "1000+".
const MAX_MATCHES = 1000;
const TYPES = ['paper', 'news'];
const TEXT_FIELDS = ['title', 'summary', 'rawText', 'topicTags', 'source', 'authors'];

// Long words also match as a beginning ("kuber" finds "Kubernetes"). Short ones
// must match in full, so "RAG" does not find "rage".
const wordPattern = word => {
    const stem = singularize(word);
    const start = `(?<![a-z0-9])${escapeRegex(stem)}`;
    return stem.length >= 4 ? start : `${start}s?(?![a-z0-9])`;
};

const parseQuery = value => {
    const text = String(value || '')
        .slice(0, MAX_QUERY_LENGTH)
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
    // Drop surrounding punctuation, but keep names such as "c++" and ".net".
    const words = [...new Set(
        text.split(' ')
            .map(word => word.replace(/^["'(#,;:!?]+|["'),;:!?]+$/g, ''))
            .filter(word => /[\p{L}\p{N}]/u.test(word))
    )].slice(0, MAX_WORDS);

    return { text, words };
};

const matches = (field, pattern) => ({
    [field]: { $regex: pattern, $options: 'i' }
});

const buildSearch = ({ text, words }) => {
    // A known topic also finds items that never use its exact name.
    if (Object.hasOwn(TOPIC_TAXONOMY, text)) {
        const { categories, phrases } = getTopic(text);
        const pattern = phrasePattern(phrases);
        const tags = text === 'artificial intelligence'
            ? [...categories, 'AI']
            : categories;

        return {
            title: matches('title', pattern),
            any: {
                $or: [
                    { topicTags: { $in: tags } },
                    ...TEXT_FIELDS.map(field => matches(field, pattern))
                ]
            },
            titlePatterns: [pattern],
            tagPatterns: [pattern],
            tags
        };
    }

    // Every word must appear somewhere, in any order and in any field.
    const patterns = words.map(wordPattern);
    return {
        title: { $and: patterns.map(pattern => matches('title', pattern)) },
        any: {
            $and: patterns.map(pattern => ({
                $or: TEXT_FIELDS.map(field => matches(field, pattern))
            }))
        },
        titlePatterns: patterns,
        tagPatterns: patterns,
        tags: []
    };
};

const createScorer = (search, text) => {
    const toRegex = pattern => new RegExp(pattern, 'i');
    const titleRegexes = search.titlePatterns.map(toRegex);
    const tagRegexes = search.tagPatterns.map(toRegex);
    const tags = new Set(search.tags);

    return item => {
        const title = item.title || '';
        const itemTags = item.topicTags || [];
        const ageInDays = item.publishedAt
            ? Math.max(0, (Date.now() - new Date(item.publishedAt)) / 86400000)
            : 365;
        let score = 0;

        if (title.toLowerCase().includes(text)) score += 2;
        score += 6 * titleRegexes.filter(regex => regex.test(title)).length /
            titleRegexes.length;
        if (
            itemTags.some(tag => tags.has(tag)) ||
            tagRegexes.every(regex => itemTags.some(tag => regex.test(tag)))
        ) score += 3;

        // Prefer recent items among similarly good matches.
        return score + 3 * Math.exp(-ageInDays / 14);
    };
};

const findMatches = async (type, search) => {
    const find = condition => Item.find({ $and: [{ type }, condition] })
        .sort({ publishedAt: -1 })
        .limit(MAX_MATCHES)
        .select('type title topicTags publishedAt clusterId')
        .lean();

    // Title matches are fetched separately, so the limit never hides them.
    const [any, title] = await Promise.all([find(search.any), find(search.title)]);
    const byId = new Map(
        [...any, ...title].map(item => [String(item._id), item])
    );

    return { items: [...byId.values()], capped: any.length === MAX_MATCHES };
};

const searchItems = async ({ q, type, page = 1, limit = 10 }) => {
    const query = parseQuery(q);
    const result = {
        query: query.text, page, limit,
        total: 0, counts: { paper: 0, news: 0 }, capped: false, items: []
    };

    if (!query.words.length) return result;

    const search = buildSearch(query);
    const score = createScorer(search, query.text);
    const found = await Promise.all(TYPES.map(name => findMatches(name, search)));

    // Show one article per story, as in the feed.
    const seenClusters = new Set();
    const ranked = found
        .flatMap(({ items }) => items)
        .map(item => ({ item, score: score(item) }))
        .sort((a, b) => b.score - a.score)
        .map(({ item }) => item)
        .filter(item => {
            if (item.type !== 'news' || !item.clusterId) return true;
            const id = String(item.clusterId);
            if (seenClusters.has(id)) return false;
            seenClusters.add(id);
            return true;
        });

    for (const item of ranked) result.counts[item.type]++;

    const selected = type ? ranked.filter(item => item.type === type) : ranked;
    const ids = selected
        .slice((page - 1) * limit, page * limit)
        .map(item => item._id);
    const documents = await Item.find({ _id: { $in: ids } })
        .select(FEED_PROJECTION)
        .lean();
    const byId = new Map(documents.map(item => [String(item._id), item]));

    result.total = selected.length;
    result.capped = found.some(
        ({ capped }, index) => capped && (!type || type === TYPES[index])
    );
    result.items = ids
        .map(id => byId.get(String(id)))
        .filter(Boolean)
        .map(toPublicItem);

    return result;
};

module.exports = { searchItems };
