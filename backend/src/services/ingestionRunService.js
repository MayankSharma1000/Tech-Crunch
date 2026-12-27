const IngestionRun = require('../models/IngestionRun');

const HEARTBEAT_MS = 60 * 1000;
// A run that stops reporting for this long is assumed to have been killed.
const ABANDONED_AFTER_MS = 10 * 60 * 1000;

const startRun = async trigger => {
    // The unique index is the lock, so it must exist before the first insert.
    await IngestionRun.init();

    const now = new Date();
    await IngestionRun.updateMany(
        {
            status: 'running',
            heartbeatAt: { $lt: new Date(now - ABANDONED_AFTER_MS) }
        },
        {
            $set: {
                status: 'abandoned',
                finishedAt: now,
                error: 'The process stopped before the run finished.'
            }
        }
    );

    let run;
    try {
        run = await IngestionRun.create({
            status: 'running', trigger, startedAt: now, heartbeatAt: now
        });
    } catch (error) {
        if (error.code === 11000) return null;
        throw error;
    }

    const timer = setInterval(() => {
        IngestionRun.updateOne(
            { _id: run._id, status: 'running' },
            { $set: { heartbeatAt: new Date() } }
        ).catch(error => console.error('Run heartbeat failed:', error.message));
    }, HEARTBEAT_MS);
    timer.unref();

    return { id: run._id, stopHeartbeat: () => clearInterval(timer) };
};

const finishRun = async (run, status, stats, error = '') => {
    run.stopHeartbeat();
    await IngestionRun.updateOne(
        { _id: run.id },
        { $set: { status, stats, error, finishedAt: new Date() } }
    );
};

// "failed" means nothing useful was collected from papers or from news.
const getRunStatus = stats => {
    const papersFailed = stats.completedCategories.length === 0;
    const newsFailed =
        stats.newsStatus === 'failed' || !stats.newsResult?.fetched;

    if (papersFailed && newsFailed) return 'failed';

    const hasErrors =
        stats.failedCategories.length > 0 ||
        newsFailed ||
        stats.newsResult.failed > 0 ||
        Boolean(stats.summaryError) ||
        Boolean(stats.retentionError) ||
        stats.summaryResult?.failed > 0;

    return hasErrors ? 'completed_with_errors' : 'completed';
};

module.exports = { startRun, finishRun, getRunStatus, ABANDONED_AFTER_MS };
