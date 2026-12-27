const mongoose = require('mongoose');

const clusterSchema = new mongoose.Schema(
    {
        label: {
            type: String,
            required: true,
            trim: true
        },
        type: {
            type: String,
            enum: ['paper', 'news'],
            required: true
        },
        itemCount: {
            type: Number,
            default: 0
        },
        representativeItem: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Item',
            default: null
        },
        // Papers on the same subject, best match first.
        relatedPapers: {
            type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Item' }],
            default: undefined
        },
        // Written by AI from exactly the articles that `key` stands for.
        comparison: {
            type: new mongoose.Schema({
                key: String,
                agreed: String,
                unique: [{ _id: false, source: String, detail: String }],
                attempts: { type: Number, default: 0 }
            }, { _id: false }),
            default: undefined
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('Cluster', clusterSchema);
