// Standalone ingestion job: `npm run ingest`.
// Exits with code 1 when the run fails, so the scheduler reports it.
const runIngestion = require('../ingestion/runIngestion');

const MAX_RUNTIME_MS =
    (Number(process.env.INGEST_TIMEOUT_MINUTES) || 110) * 60 * 1000;

const main = async () => {
    // Last resort: a stuck job must not stay alive forever.
    setTimeout(() => {
        console.error('Ingestion exceeded its time limit. Stopping.');
        process.exit(1);
    }, MAX_RUNTIME_MS).unref();

    const result = await runIngestion({
        trigger: process.env.INGEST_TRIGGER || 'manual'
    });

    if (result.skipped) {
        console.log('Nothing to do: another ingestion run is active.');
        return 0;
    }

    // The articles are saved, but a dead AI model should not go unnoticed.
    const { summarized = 0, failed = 0 } = result.summaryResult || {};
    if (failed > 0 && summarized === 0) {
        console.log(
            `::warning::All ${failed} AI summaries failed. ` +
            'Check OPENROUTER_MODEL and the errors above.'
        );
    }

    return result.status === 'failed' ? 1 : 0;
};

main()
    .catch(error => {
        console.error('Ingestion job failed:', error.message);
        return 1;
    })
    .then(code => process.exit(code));
