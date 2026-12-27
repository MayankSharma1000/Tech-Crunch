const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema(
    {
        type: {
            type: String,
            enum: ['paper', 'news'],
            required: true
        },
        externalId: {
            type: String,
            required: true
        },
        title:{
            type: String,
            required: true,
            trim: true
        },
        source: {
            type: String,
            required: true
        },
        authors: {
            type: [String],
            default: []
        },
        publishedAt: {
            type: Date
        },
        url: {
            type: String,
            required: true
        },
        imageUrl: {
            type: String,
            default: ''
        },
        rawText: {
            type: String,
            default: ''
        },
        summary: {
            type: String,
            default: ''
        },
        // 'insufficient' and 'failed' items are not retried until their text changes.
        summaryStatus: {
            type: String,
            enum: ['pending', 'done', 'insufficient', 'failed'],
            default: 'pending'
        },
        summaryAttempts: {
            type: Number,
            default: 0
        },
        embedding: {
            type: [Number],
            default: undefined
        },
        topicTags: {
            type: [String],
            default: []
        },
        // Undefined on items stored before this field existed.
        topicsExtracted: { type: Boolean },
        // Keys for finding the same article under another address or source.
        canonicalUrl: { type: String },
        titleKey: { type: String },
        clusterId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Cluster',
            default: null
        }
    },

    {
        timestamps: true
    }
);

itemSchema.index(
    {source: 1, externalId: 1},
    {unique: true}
);

itemSchema.index({ type: 1, publishedAt: -1 });
itemSchema.index({ publishedAt: -1 });
itemSchema.index({ topicTags: 1, publishedAt: -1 });
itemSchema.index({ clusterId: 1 });
itemSchema.index({ canonicalUrl: 1 }, { sparse: true });
itemSchema.index({ titleKey: 1 }, { sparse: true });

module.exports = mongoose.model('Item', itemSchema);
