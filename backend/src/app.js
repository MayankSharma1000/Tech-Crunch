require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const mongoose = require('mongoose');
const { connectWithRetry } = require('./config/database');
const startScheduler = require('./ingestion/scheduler');

const healthRoutes = require('./routes/healthRoutes');
const itemRoutes = require('./routes/itemRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const profileRoutes = require('./routes/profileRoutes');
const authRoutes = require('./routes/authRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// Behind Render's proxy, req.ip is only the real client when the proxy is
// trusted. Set TRUST_PROXY_HOPS if more proxies sit in front of the API.
const trustProxyHops = Number(
    process.env.TRUST_PROXY_HOPS ??
    (process.env.NODE_ENV === 'production' ? 1 : 0)
);
app.set('trust proxy', Number.isInteger(trustProxyHops) ? trustProxyHops : 0);

const allowedOrigins = [
    'http://localhost:5173',
    'http://localhost:8080',
    ...(process.env.FRONTEND_URL || '').split(','),
    ...(process.env.CORS_ORIGIN || '').split(',')
]
    .map(url => url.trim().replace(/\/$/, ''))
    .filter(Boolean);

// Security headers
app.use(helmet());

// Cross-origin resource sharing
app.use(cors({
    origin: allowedOrigins,
    credentials: true
}));

app.use(express.json());

// API rate limiting
const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    skip: req => req.path === '/health/live',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
        status: 'error',
        message: 'Too many requests. Please try again later.'
    }
});

app.use('/api', apiLimiter);

// API routes
app.use('/api/health', healthRoutes);

// Fail fast instead of letting requests wait for a missing database.
app.use('/api', (req, res, next) => {
    if (mongoose.connection.readyState === 1) return next();
    return res.status(503).json({
        error: 'The service is temporarily unavailable. Please try again shortly.'
    });
});

app.use('/api/auth', authRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/profiles', profileRoutes);

const startServer = () => {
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
};

if (require.main === module) {
    startServer();
}

module.exports = app;
