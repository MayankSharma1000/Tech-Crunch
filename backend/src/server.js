// Long-lived server: local development, Docker and Render.
require('dotenv').config();

const mongoose = require('mongoose');
const app = require('./app');
const { connectWithRetry } = require('./config/database');
const startScheduler = require('./ingestion/scheduler');

const PORT = process.env.PORT || 3000;

// Listen before connecting: the host sees a live service, and the health
// check can report a database problem instead of requests hanging.
const server = app.listen(PORT, error => {
    if (error) {
        console.error('Could not start the server:', error.message);
        process.exit(1);
    }
    console.log(`Server listening on port ${PORT}`);
});

connectWithRetry().then(startScheduler);

// Finish open requests when the host stops or redeploys the service.
for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => {
        console.log(`${signal} received. Shutting down.`);
        setTimeout(() => process.exit(1), 10000).unref();
        server.close(async () => {
            await mongoose.disconnect().catch(() => {});
            process.exit(0);
        });
    });
}
