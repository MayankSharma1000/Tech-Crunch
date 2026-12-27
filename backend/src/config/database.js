const mongoose = require('mongoose');

const connectDB = async (options = {}) => {
    if (!process.env.MONGODB_URI) {
        throw new Error('MONGODB_URI is not set.');
    }

    try{
        await mongoose.connect(process.env.MONGODB_URI, {
            socketTimeoutMS: 60000,
            serverSelectionTimeoutMS: 10000,
            ...options
        });
        console.log("MongoDB connected successfully");
    }
    catch(error){
        console.error('MongoDB connection failed: ', error.message);
        throw error;
    }
};

const sleep = ms => new Promise(resolve => {
    setTimeout(resolve, ms).unref();
});

// Used by the web server: keep trying instead of exiting, so the API recovers
// by itself. After the first connection, the driver reconnects on its own.
const connectWithRetry = async ({ maxDelayMs = 30000 } = {}) => {
    for (let attempt = 0; ; attempt++) {
        try {
            return await connectDB();
        } catch {
            const delay = Math.min(1000 * 2 ** attempt, maxDelayMs);
            console.error(`Retrying MongoDB in ${delay / 1000}s.`);
            await sleep(delay);
        }
    }
};

module.exports = connectDB;
module.exports.connectWithRetry = connectWithRetry;
