require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const connectDB = require('./config/database');
const startScheduler = require('./ingestion/scheduler');

const healthRoutes = require('./routes/healthRoutes');
const itemRoutes = require('./routes/itemRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const profileRoutes = require('./routes/profileRoutes');
const authRoutes = require('./routes/authRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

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
    limit: 100,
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
app.use('/api/auth', authRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/profiles', profileRoutes);

const startServer = async () => {
    try {
        await connectDB();

        startScheduler();

        app.listen(PORT, () => {
            console.log(`Server listening on port ${PORT}`);
        });
    } catch (error) {
        console.error('Application startup failed:', error.message);
        process.exit(1);
    }
};

startServer();
