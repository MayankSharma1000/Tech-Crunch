const mongoose = require('mongoose');
const Item = require('../models/Item');
const Cluster = require('../models/Cluster');
const newsSources = require('../config/newsSources');
const python = require('./pythonClusteringService');

const WINDOW_DAYS = 14;
const LEAD_LENGTH = 1500;
const OFFICIAL = new Set(
    newsSources.filter(source => source.official).map(source => source.name)
);

// Regroups all recent news into stories. A story keeps its cluster id when its
// articles already had one, so ids stay stable between runs.
const groupRecentNews = async () => {
    const articles = await Item.find({
        type: 'news',
        publishedAt: { $gte: new Date(Date.now() - WINDOW_DAYS * 86400000) }
    })
        .sort({ publishedAt: 1 })
        .select({
            title: 1, source: 1, publishedAt: 1, clusterId: 1,
            text: { $substrCP: [{ $ifNull: ['$rawText', ''] }, 0, LEAD_LENGTH] }
        })
        .lean();
    if (!articles.length) return { stories: 0, multiSourceStories: 0 };

    const byId = new Map(articles.map(article => [String(article._id), article]));
    const groups = (await python.groupArticles(articles.map(article => ({
        id: String(article._id),
        title: article.title,
        text: article.text,
        source: article.source,
        official: OFFICIAL.has(article.source),
        publishedAt: article.publishedAt.toISOString()
    })))).map(ids => ids.map(id => byId.get(id)));

    const grouped = new Set(groups.flat());
    const stories = [
        ...groups.sort((a, b) => b.length - a.length),
        ...articles.filter(article => !grouped.has(article)).map(article => [article])
    ];

    const claimed = new Set();
    const affected = new Set();
    const newClusters = [];
    const moves = [];

    for (const story of stories) {
        let clusterId = story
            .map(article => article.clusterId && String(article.clusterId))
            .find(id => id && !claimed.has(id));

        if (!clusterId) {
            clusterId = String(new mongoose.Types.ObjectId());
            newClusters.push({
                _id: clusterId,
                type: 'news',
                label: story[0].title,
                itemCount: story.length,
                representativeItem: story[0]._id
            });
        }
        claimed.add(clusterId);

        for (const article of story) {
            const previous = article.clusterId && String(article.clusterId);
            if (previous === clusterId) continue;
            if (previous) affected.add(previous);
            affected.add(clusterId);
            moves.push({
                updateOne: {
                    filter: { _id: article._id },
                    update: { $set: { clusterId: new mongoose.Types.ObjectId(clusterId) } }
                }
            });
        }
    }

    // Clusters first, so an article never points at one that does not exist.
    if (newClusters.length) await Cluster.insertMany(newClusters);
    if (moves.length) await Item.bulkWrite(moves);

    // Refresh every changed cluster from what it now contains.
    const ids = [...affected].map(id => new mongoose.Types.ObjectId(id));
    const contents = await Item.aggregate([
        { $match: { clusterId: { $in: ids } } },
        { $sort: { publishedAt: 1 } },
        {
            $group: {
                _id: '$clusterId',
                itemCount: { $sum: 1 },
                representativeItem: { $first: '$_id' },
                label: { $first: '$title' }
            }
        }
    ]);
    if (contents.length) {
        await Cluster.bulkWrite(contents.map(({ _id, ...fields }) => ({
            updateOne: { filter: { _id }, update: { $set: fields } }
        })));
    }
    const filled = new Set(contents.map(({ _id }) => String(_id)));
    await Cluster.deleteMany({ _id: { $in: ids.filter(id => !filled.has(String(id))) } });

    return {
        stories: stories.length,
        multiSourceStories: groups.filter(story =>
            new Set(story.map(article => article.source)).size > 1).length
    };
};

module.exports = { groupRecentNews };
