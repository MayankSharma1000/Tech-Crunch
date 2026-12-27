const { getTopic } = require('../config/topicTaxonomy');
const { phraseRegex, singularize } = require('../utils/textMatch');

const GENERIC_TAGS = new Set([
    'ai',
    'industry-news',
    'technology',
    'news',
    'artificial intelligence'
]);

// Categories attached to most papers say little about a user's taste.
const BROAD_TAGS = new Set(['cs.ai', 'cs.lg', 'stat.ml', 'machine learning']);

const STOP_WORDS = new Set([
    'about', 'after', 'also', 'and', 'are', 'been', 'but', 'can', 'for',
    'from', 'has', 'have', 'into', 'its', 'more', 'most', 'not', 'our',
    'that', 'the', 'their', 'there', 'these', 'this', 'those', 'use',
    'using', 'with', 'your', 'they', 'them', 'than', 'then', 'will',
    'would', 'could', 'should', 'want', 'what', 'when', 'where', 'which',
    'while', 'were', 'company', 'research', 'assistant', 'artificial',
    'intelligence', 'news', 'latest', 'new', 'build', 'building', 'running',
    'working', 'project', 'application', 'app', 'tool', 'based', 'system',
    'model', 'learning', 'machine', 'data', 'approach', 'method'
]);

const WEIGHTS = {
    primaryCategory: 5,
    secondaryCategory: 3,
    topicTag: 5,
    title: 4,
    text: 2,
    projectTitle: 1,
    projectText: 0.5,
    projectMax: 4,
    affinityMax: 4,
    likedItem: 8
};

const FEEDBACK_WEIGHTS = { liked: 1, saved: 0.5, dismissed: -0.75 };

const normalizeTag = tag => String(tag).trim().toLowerCase();

const tokenize = (text = '') =>
    text.toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(word => word.length >= 3)
        .map(singularize)
        .filter(word => !STOP_WORDS.has(word));

const getSpecificTags = item => [
    ...new Set((item.topicTags || []).map(normalizeTag))
].filter(tag => tag && !GENERIC_TAGS.has(tag));

// Turn feedback history into a signed weight for every tag. Positive means the
// user tends to like items with this tag, negative that they dismiss them.
const buildTagAffinity = ({ liked = [], saved = [], dismissed = [] }) => {
    const affinity = {};

    for (const [items, weight] of [
        [liked, FEEDBACK_WEIGHTS.liked],
        [saved, FEEDBACK_WEIGHTS.saved],
        [dismissed, FEEDBACK_WEIGHTS.dismissed]
    ]) {
        for (const item of items) {
            for (const tag of getSpecificTags(item)) {
                affinity[tag] = (affinity[tag] || 0) + weight;
            }
        }
    }

    return affinity;
};

const affinityScore = (tags, affinity) => {
    let score = 0;

    for (const tag of tags) {
        const value = Object.hasOwn(affinity, tag) ? affinity[tag] : 0;
        // tanh stops one heavily used tag from dominating the ranking.
        score += 3 * Math.tanh(value / 2) * (BROAD_TAGS.has(tag) ? 0.25 : 1);
    }

    return Math.max(-WEIGHTS.affinityMax, Math.min(WEIGHTS.affinityMax, score));
};

// Papers have no generated summary, so fall back to the abstract/source text.
const getBodyText = item => item.summary || item.textSnippet || item.rawText || '';

const rankItems = (items, profile = {}) => {
    const topics = [...new Set((profile.interests || []).map(normalizeTag))]
        .filter(Boolean)
        .map(interest => {
            const topic = getTopic(interest);
            return {
                categories: new Set(topic.categories.map(normalizeTag)),
                regex: phraseRegex(topic.phrases)
            };
        });

    const projectWords = new Set(tokenize(profile.projectDescription || ''));

    const affinity = profile.tagAffinity ||
        Object.fromEntries(
            (profile.likedTopics || []).map(topic => [normalizeTag(topic), 1])
        );

    const likedItemIds = new Set((profile.likedItems || []).map(String));
    const dismissedItemIds = new Set((profile.dismissedItems || []).map(String));

    return items
        .filter(item => !dismissedItemIds.has(String(item._id || item.id || '')))
        .map(item => {
            const title = item.title || '';
            const body = getBodyText(item);
            const allTags = (item.topicTags || []).map(normalizeTag);
            const specificTags = getSpecificTags(item);

            let relevanceScore = 0;

            if (likedItemIds.has(String(item._id || item.id || ''))) {
                relevanceScore += WEIGHTS.likedItem;
            }

            for (const { categories, regex } of topics) {
                // arXiv lists a paper's primary category first.
                if (categories.has(allTags[0])) {
                    relevanceScore += WEIGHTS.primaryCategory;
                } else if (allTags.some(tag => categories.has(tag))) {
                    relevanceScore += WEIGHTS.secondaryCategory;
                } else if (specificTags.some(tag => regex.test(tag))) {
                    relevanceScore += WEIGHTS.topicTag;
                }

                if (regex.test(title)) relevanceScore += WEIGHTS.title;
                if (regex.test(body)) relevanceScore += WEIGHTS.text;
            }

            relevanceScore += affinityScore(specificTags, affinity);

            if (projectWords.size) {
                const titleWords = new Set(tokenize(title));
                const bodyWords = new Set(tokenize(body));
                let projectScore = 0;

                for (const word of projectWords) {
                    if (titleWords.has(word)) projectScore += WEIGHTS.projectTitle;
                    else if (bodyWords.has(word)) projectScore += WEIGHTS.projectText;
                }

                relevanceScore += Math.min(projectScore, WEIGHTS.projectMax);
            }

            const publishedAt = item.publishedAt
                ? new Date(item.publishedAt).getTime()
                : 0;
            const ageInDays = publishedAt > 0
                ? Math.max(0, (Date.now() - publishedAt) / 86400000)
                : 365;
            // Freshness is a small tie-breaker, not the main ranking signal.
            const freshnessScore = Math.max(0, 0.5 - ageInDays * 0.025);

            return {
                ...(item.toObject ? item.toObject() : item),
                relevanceScore: Number(relevanceScore.toFixed(2)),
                freshnessScore: Number(freshnessScore.toFixed(2)),
                rankingScore: Number((relevanceScore + freshnessScore).toFixed(2))
            };
        })
        .sort((a, b) =>
            b.rankingScore - a.rankingScore ||
            new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0)
        );
};

module.exports = {
    rankItems,
    buildTagAffinity,
    getSpecificTags,
    tokenize,
    BROAD_TAGS
};
