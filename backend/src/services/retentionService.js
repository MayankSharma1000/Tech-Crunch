const Item = require('../models/Item');
const Cluster = require('../models/Cluster');
const UserProfile = require('../models/UserProfile');

const DAY_MS = 86400000;

const getRetentionDays = () => ({
    paper: Number(process.env.PAPER_RETENTION_DAYS) || 60,
    news: Number(process.env.NEWS_RETENTION_DAYS) || 90
});

const getProtectedIds = async () => {
    const lists = await Promise.all(
        ['likedItems', 'savedItems', 'dismissedItems']
            .map(field => UserProfile.distinct(field))
    );
    return lists.flat();
};

// Clusters must not point at deleted articles.
const repairClusters = async clusterIds => {
    for (const clusterId of clusterIds) {
        const remaining = await Item.find({ clusterId })
            .sort({ publishedAt: 1 })
            .select('_id title')
            .lean();

        if (!remaining.length) {
            await Cluster.deleteOne({ _id: clusterId });
            continue;
        }

        const cluster = await Cluster.findById(clusterId);
        if (!cluster) continue;

        cluster.itemCount = remaining.length;
        const hasRepresentative = remaining.some(
            item => item._id.equals(cluster.representativeItem)
        );
        if (!hasRepresentative) {
            cluster.representativeItem = remaining[0]._id;
            cluster.label = remaining[0].title;
        }
        await cluster.save();
    }
};

// Removes items past their retention period, except anything a user liked,
// saved or dismissed. Deletion is permanent, so without RETENTION_ENABLED=true
// this only reports what it would delete.
const applyRetention = async () => {
    const enabled = process.env.RETENTION_ENABLED === 'true';
    const result = { enabled, paper: 0, news: 0 };

    for (const [type, days] of Object.entries(getRetentionDays())) {
        const cutoff = new Date(Date.now() - days * DAY_MS);

        // Never empty the site because ingestion has been down for a while.
        const hasRecent = await Item.exists({ type, publishedAt: { $gte: cutoff } });
        if (!hasRecent) continue;

        const filter = {
            type,
            publishedAt: { $lt: cutoff },
            _id: { $nin: await getProtectedIds() }
        };

        if (!enabled) {
            result[type] = await Item.countDocuments(filter);
            continue;
        }

        const clusterIds = await Item.distinct('clusterId', {
            ...filter, clusterId: { $ne: null }
        });
        result[type] = (await Item.deleteMany(filter)).deletedCount;
        await repairClusters(clusterIds);
    }

    return result;
};

module.exports = { applyRetention };
