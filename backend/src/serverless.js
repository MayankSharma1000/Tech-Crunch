// Runs the API as a Vercel function (see frontend/api/index.js). There is no
// startup step here: the first request connects, and later requests to the same
// instance reuse that connection.
process.env.NODE_ENV ??= 'production';

const mongoose = require('mongoose');
const app = require('./app');
const connectDB = require('./config/database');

let connecting = null;

const ensureDatabase = () => {
    if (mongoose.connection.readyState === 1) return null;

    // Requests that arrive together share one attempt. After a failure the app
    // answers 503, and the next request tries again.
    connecting ??= connectDB({
        serverSelectionTimeoutMS: 5000,
        // Many instances can run at once, so each keeps few connections.
        maxPoolSize: 5,
        maxIdleTimeMS: 60000
    })
        .catch(() => {})
        .finally(() => { connecting = null; });

    return connecting;
};

module.exports = async (req, res) => {
    // The liveness check must answer without a database.
    if (!req.url.startsWith('/api/health/live')) await ensureDatabase();
    return app(req, res);
};
