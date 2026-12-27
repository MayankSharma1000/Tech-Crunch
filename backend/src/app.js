// The Express app only. server.js runs it as a long-lived server, and
// serverless.js runs it as a Vercel function.
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const mongoose = require('mongoose');

const healthRoutes = require('./routes/healthRoutes');
const itemRoutes = require('./routes/itemRoutes');
const storyRoutes = require('./routes/storyRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const profileRoutes = require('./routes/profileRoutes');
const authRoutes = require('./routes/authRoutes');

const app = express();

// Behind the host's proxy, req.ip is only the real client when the proxy is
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
app.use('/api/stories', storyRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/profiles', profileRoutes);

module.exports = app;
