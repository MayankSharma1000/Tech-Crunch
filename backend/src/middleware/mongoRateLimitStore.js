const { createHash } = require('crypto');
const mongoose = require('mongoose');

// Keeps sign-in limits in MongoDB. In-memory counts would be separate for each
// serverless instance, which would let an attacker try many more passwords.
const schema = new mongoose.Schema({
    _id: String,
    hits: { type: Number, required: true },
    // MongoDB removes expired counters by itself.
    resetAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false });

const RateLimit = mongoose.models.RateLimit ||
    mongoose.model('RateLimit', schema);

class MongoRateLimitStore {
    localKeys = false;

    constructor(name) {
        this.prefix = name;
    }

    init({ windowMs }) {
        this.windowMs = windowMs;
    }

    // Keys contain email and IP addresses, so only a hash is stored.
    id(key) {
        const hash = createHash('sha256').update(key).digest('hex');
        return `${this.prefix}:${hash}`;
    }

    async increment(key) {
        const now = new Date();
        const active = { $gt: ['$resetAt', now] };
        const count = () => RateLimit.findOneAndUpdate(
            { _id: this.id(key) },
            [{
                $set: {
                    hits: { $cond: [active, { $add: ['$hits', 1] }, 1] },
                    resetAt: {
                        $cond: [
                            active,
                            '$resetAt',
                            new Date(now.getTime() + this.windowMs)
                        ]
                    }
                }
            }],
            { upsert: true, returnDocument: 'after', updatePipeline: true }
        ).lean();

        const entry = await count().catch(error => {
            // Two first attempts at once: the other one created the counter.
            if (error.code === 11000) return count();
            throw error;
        });

        return { totalHits: entry.hits, resetTime: entry.resetAt };
    }

    async decrement(key) {
        await RateLimit.updateOne(
            { _id: this.id(key), hits: { $gt: 0 } },
            { $inc: { hits: -1 } }
        );
    }

    async resetKey(key) {
        await RateLimit.deleteOne({ _id: this.id(key) });
    }
}

module.exports = MongoRateLimitStore;
