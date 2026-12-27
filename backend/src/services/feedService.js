const Item = require('../models/Item');
const { getTopic } = require('../config/topicTaxonomy');
const { phrasePattern } = require('../utils/textMatch');
const { buildTagAffinity, tokenize, BROAD_TAGS } = require('./rankingService');

const CANDIDATE_WINDOW_DAYS = 30;
const PER_INTEREST_LIMIT = 200;
const FEEDBACK_HISTORY_LIMIT = 200;
const SNIPPET_LENGTH = 3000;

// Everything the client needs, plus a bounded text snippet used for matching.
const FEED_PROJECTION = {
    type: 1, externalId: 1, title: 1, source: 1, authors: 1, publishedAt: 1,
    url: 1, imageUrl: 1, summary: 1, topicTags: 1, clusterId: 1,
    createdAt: 1, updatedAt: 1,
    textSnippet: {
        $substrCP: [{ $ifNull: ['$rawText', ''] }, 0, SNIPPET_LENGTH]
    }
};

const findItems = (filter, limit) =>
    Item.find(filter)
        .sort({ publishedAt: -1 })
        .limit(limit)
        .select(FEED_PROJECTION)
        .lean();

const textConditions = pattern => ['title', 'summary', 'rawText', 'topicTags']
    .map(field => ({ [field]: { $regex: pattern, $options: 'i' } }));

// arXiv abstracts are meant to be shown; publishers' article text is not.
const toPublicItem = ({ textSnippet, rawText, embedding, ...item }) =>
    item.type === 'paper'
        ? { ...item, abstract: textSnippet ?? rawText ?? '' }
        : item;

// The newest items alone cover only a few hours of arXiv, so also look for
// matches to each interest, to learned tags and to the project description.
const findCandidates = async (filter, profile, newestLimit) => {
    const windowed = {
        ...filter,
        publishedAt: {
            $gte: new Date(Date.now() - CANDIDATE_WINDOW_DAYS * 86400000)
        }
    };

    const queries = [findItems(filter, newestLimit)];

    for (const interest of new Set(profile.interests || [])) {
        const { categories, phrases } = getTopic(interest);
        const pattern = phrasePattern(phrases);

        // Queried separately so a busy category cannot crowd out text matches.
        if (categories.length) {
            const topicFilter = { topicTags: { $in: categories } };
            queries.push(findItems(
                { $and: [windowed, topicFilter] },
                PER_INTEREST_LIMIT
            ));
        }

        if (pattern) {
            queries.push(findItems(
                { ...windowed, $or: textConditions(pattern) },
                PER_INTEREST_LIMIT
            ));
        }
    }

    const likedTags = Object.entries(profile.tagAffinity || {})
        .filter(([tag, weight]) => weight > 0 && !BROAD_TAGS.has(tag))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([tag]) => tag);
    const projectWords = [
        ...new Set(tokenize(profile.projectDescription || ''))
    ].slice(0, 40);

    for (const phrases of [likedTags, projectWords]) {
        const pattern = phrasePattern(phrases);

        if (pattern) {
            queries.push(findItems(
                { ...windowed, $or: textConditions(pattern) },
                PER_INTEREST_LIMIT
            ));
        }
    }

    const byId = new Map();
    for (const items of await Promise.all(queries)) {
        for (const item of items) byId.set(String(item._id), item);
    }

    return [...byId.values()];
};

const loadTagAffinity = async profile => {
    const recent = field => (profile[field] || []).slice(-FEEDBACK_HISTORY_LIMIT);
    const groups = {
        liked: recent('likedItems'),
        saved: recent('savedItems'),
        dismissed: recent('dismissedItems')
    };
    const ids = Object.values(groups).flat();

    if (!ids.length) return {};

    const items = await Item.find({ _id: { $in: ids } })
        .select('topicTags')
        .lean();
    const byId = new Map(items.map(item => [String(item._id), item]));
    const pick = list => list.map(id => byId.get(String(id))).filter(Boolean);

    return buildTagAffinity({
        liked: pick(groups.liked),
        saved: pick(groups.saved),
        dismissed: pick(groups.dismissed)
    });
};

module.exports = {
    findItems,
    findCandidates,
    loadTagAffinity,
    toPublicItem,
    FEED_PROJECTION
};
