const mongoose = require('mongoose');
const Item = require('../models/Item');
const IngestionRun = require('../models/IngestionRun');

const CHECK_TIMEOUT_MS = 3000;
const MAX_HOURS_SINCE_SUCCESS =
    Number(process.env.MAX_HOURS_SINCE_INGESTION) || 36;
// arXiv publishes nothing at weekends, so allow a longer gap for content.
const MAX_ITEM_AGE_HOURS = 96;

const hoursSince = date =>
    date ? Number(((Date.now() - new Date(date)) / 3600000).toFixed(1)) : null;

const withTimeout = promise => {
    let timer;
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(
                () => reject(new Error('Health check timed out')),
                CHECK_TIMEOUT_MS
            );
        })
    ]).finally(() => clearTimeout(timer));
};

const runChecks = async () => {
    await mongoose.connection.db.admin().ping();

    const newest = type => Item.findOne({ type, publishedAt: { $lte: new Date() } })
        .sort({ publishedAt: -1 })
        .select('publishedAt')
        .lean();

    const [lastRun, lastSuccess, paper, news] = await Promise.all([
        IngestionRun.findOne().sort({ startedAt: -1 }).lean(),
        IngestionRun.findOne({
            status: { $in: ['completed', 'completed_with_errors'] }
        }).sort({ finishedAt: -1 }).lean(),
        newest('paper'),
        newest('news')
    ]);

    const problems = [];
    const sinceSuccess = hoursSince(lastSuccess?.finishedAt);

    if (sinceSuccess === null) problems.push('no_successful_ingestion');
    else if (sinceSuccess > MAX_HOURS_SINCE_SUCCESS) problems.push('ingestion_overdue');

    if (['failed', 'abandoned'].includes(lastRun?.status)) {
        problems.push('last_ingestion_failed');
    }

    for (const [name, item] of [['papers', paper], ['news', news]]) {
        const age = hoursSince(item?.publishedAt);
        if (age === null || age > MAX_ITEM_AGE_HOURS) problems.push(`stale_${name}`);
    }

    return {
        status: problems.length ? 'degraded' : 'ok',
        problems,
        database: 'up',
        ingestion: {
            lastRunStatus: lastRun?.status || null,
            lastRunStartedAt: lastRun?.startedAt || null,
            lastSuccessAt: lastSuccess?.finishedAt || null,
            hoursSinceSuccess: sinceSuccess
        },
        data: {
            newestPaperAt: paper?.publishedAt || null,
            newestNewsAt: news?.publishedAt || null
        }
    };
};

const getHealth = async () => {
    const down = {
        status: 'down', problems: ['database_unavailable'], database: 'down'
    };

    if (mongoose.connection.readyState !== 1) return down;

    try {
        return await withTimeout(runChecks());
    } catch (error) {
        console.error('Health check failed:', error.message);
        return down;
    }
};

module.exports = { getHealth };
