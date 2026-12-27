const crypto = require('crypto');
const Item = require('../models/Item');
const Cluster = require('../models/Cluster');
const python = require('./pythonClusteringService');
const { compareSources } = require('./aiService');
const { FEED_PROJECTION, toPublicItem } = require('./feedService');

const WINDOW_DAYS = 14;
const PAPER_WINDOW_DAYS = 45;
const MAX_PAPERS = 5000;
const LEAD_LENGTH = 1500;
const MAX_ARTICLES = 12;
// Enough for a feed teaser: some publishers do not let us read the full page.
const MIN_WORDS = 20;
const MAX_ATTEMPTS = 3;

const daysAgo = days => new Date(Date.now() - days * 86400000);
const lead = {
    $substrCP: [{ $ifNull: ['$rawText', ''] }, 0, LEAD_LENGTH]
};

// Identifies the exact articles a comparison was written from, so one that no
// longer matches the story is neither shown nor kept.
const articleKey = articles => crypto.createHash('sha256')
    .update(articles.map(article => String(article._id)).sort().join())
    .digest('hex')
    .slice(0, 16);

const loadStories = async () => {
    const recent = await Item.distinct('clusterId', {
        type: 'news',
        clusterId: { $ne: null },
        publishedAt: { $gte: daysAgo(WINDOW_DAYS) }
    });
    const clusters = await Cluster.find({
        _id: { $in: recent }, type: 'news', itemCount: { $gte: 2 }
    }).lean();
    const articles = await Item.find({
        type: 'news', clusterId: { $in: clusters.map(({ _id }) => _id) }
    })
        .sort({ publishedAt: 1 })
        .select({ title: 1, source: 1, clusterId: 1, publishedAt: 1, text: lead })
        .lean();

    return clusters.map(cluster => ({
        cluster,
        articles: articles.filter(
            article => String(article.clusterId) === String(cluster._id)
        )
    }));
};

const linkPapers = async stories => {
    const papers = await Item.find({
        type: 'paper', publishedAt: { $gte: daysAgo(PAPER_WINDOW_DAYS) }
    })
        .sort({ publishedAt: -1 })
        .limit(MAX_PAPERS)
        .select({ title: 1, text: lead })
        .lean();
    if (!papers.length) return 0;

    const links = await python.relatePapers(
        stories.map(({ cluster, articles }) => ({
            id: String(cluster._id),
            text: articles
                .map(({ title, text }) => `${title} ${title} ${text}`)
                .join(' ')
        })),
        papers.map(({ _id, title, text }) => ({ id: String(_id), title, text }))
    );

    await Cluster.bulkWrite(stories.map(({ cluster }) => ({
        updateOne: {
            filter: { _id: cluster._id },
            update: { $set: { relatedPapers: links[String(cluster._id)] || [] } }
        }
    })));
    return Object.keys(links).length;
};

const compareStories = async (stories, limit) => {
    const stats = { compared: 0, failed: 0 };
    const pending = stories
        .map(story => ({
            ...story,
            key: articleKey(story.articles),
            // One article per source, and only those with enough to compare.
            sources: [...new Map(
                story.articles
                    .filter(({ text }) => text.split(/\s+/).length >= MIN_WORDS)
                    .map(article => [article.source, article])
            ).values()].slice(0, 5)
        }))
        .filter(({ cluster, key, sources }) => {
            const last = cluster.comparison;
            if (sources.length < 2) return false;
            return last?.key !== key ||
                (!last.agreed && last.attempts < MAX_ATTEMPTS);
        })
        // The most widely covered stories first, in case the AI quota runs out.
        .sort((a, b) => b.sources.length - a.sources.length)
        .slice(0, limit);

    for (const { cluster, key, sources } of pending) {
        const save = comparison => Cluster.updateOne(
            { _id: cluster._id }, { $set: { comparison: { key, ...comparison } } }
        );

        try {
            await save({ ...await compareSources(sources), attempts: 0 });
            stats.compared++;
        } catch (error) {
            stats.failed++;
            console.error(`Comparison failed for "${cluster.label}":`, error.message);
            if (error.isQuotaExhausted) break;
            if (error.isInvalidOutput) {
                const last = cluster.comparison;
                await save({
                    agreed: '', unique: [],
                    attempts: (last?.key === key ? last.attempts : 0) + 1
                });
            }
        }
    }

    return stats;
};

// Prepares what the story page shows besides the articles themselves.
const updateStoryDetails = async (comparisonLimit = 10) => {
    const stories = await loadStories();
    const stats = { stories: stories.length, withPapers: 0, compared: 0, failed: 0 };
    if (!stories.length) return stats;

    try {
        stats.withPapers = await linkPapers(stories);
    } catch (error) {
        stats.failed++;
        console.error('Linking papers to stories failed:', error.message);
    }

    const { compared, failed } = await compareStories(stories, comparisonLimit);
    stats.compared = compared;
    stats.failed += failed;
    return stats;
};

const getStory = async id => {
    const [cluster, articles] = await Promise.all([
        Cluster.findOne({ _id: id, type: 'news' }).lean(),
        Item.find({ type: 'news', clusterId: id })
            .sort({ publishedAt: 1 })
            .select('type title source url imageUrl summary topicTags publishedAt clusterId')
            .lean()
    ]);
    if (!cluster || !articles.length) return null;

    const { comparison } = cluster;
    const current = comparison?.agreed && comparison.key === articleKey(articles);
    const papers = await Item.find({
        _id: { $in: cluster.relatedPapers || [] }, type: 'paper'
    }).select(FEED_PROJECTION).lean();

    return {
        id: String(cluster._id),
        title: articles[0].title,
        articleCount: articles.length,
        sourceCount: new Set(articles.map(({ source }) => source)).size,
        articles: articles.slice(0, MAX_ARTICLES),
        comparison: current
            ? { agreed: comparison.agreed, unique: comparison.unique }
            : null,
        papers: (cluster.relatedPapers || [])
            .map(paperId => papers.find(({ _id }) => String(_id) === String(paperId)))
            .filter(Boolean)
            .map(toPublicItem)
    };
};

module.exports = { updateStoryDetails, getStory };
