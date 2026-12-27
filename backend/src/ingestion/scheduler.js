const cron = require('node-cron');
const runIngestion = require('./runIngestion');

const startScheduler = () => {
    // In production a separate job runs `npm run ingest`, because a sleeping
    // or restarting web server cannot be trusted to run it.
    const enabled = process.env.ENABLE_SCHEDULER
        ? process.env.ENABLE_SCHEDULER === 'true'
        : process.env.NODE_ENV !== 'production';

    if (!enabled) {
        console.log('In-process ingestion scheduler is disabled.');
        return null;
    }

    // Run every day at 2:00 AM in the machine's local timezone.
    const task = cron.schedule(
        '0 2 * * *',
        async () => {
            console.log('Scheduled ingestion triggered.');

            try {
                await runIngestion({ trigger: 'in-process' });
            } catch (error) {
                console.error(
                    'Scheduled ingestion failed:',
                    error.message
                );
            }
        },
        {
            name: 'techcrunch-ingestion',
            noOverlap: true
        }
    );

    console.log('Daily ingestion scheduled for 2:00 AM local time.');

    return task;
};

module.exports = startScheduler;
