const mongoose = require('mongoose');

const ingestionRunSchema = new mongoose.Schema(
    {
        status: {
            type: String,
            enum: ['running', 'completed', 'completed_with_errors', 'failed', 'abandoned'],
            required: true
        },
        trigger: { type: String, default: 'manual' },
        startedAt: { type: Date, required: true },
        heartbeatAt: { type: Date, required: true },
        finishedAt: { type: Date, default: null },
        error: { type: String, default: '' },
        stats: { type: mongoose.Schema.Types.Mixed, default: null }
    },
    { timestamps: false }
);

// Only one run may be active at a time, across every machine.
ingestionRunSchema.index(
    { status: 1 },
    { unique: true, partialFilterExpression: { status: 'running' }, name: 'single_active_run' }
);
ingestionRunSchema.index({ finishedAt: -1 });
// Keep 90 days of history.
ingestionRunSchema.index({ startedAt: 1 }, { expireAfterSeconds: 90 * 86400 });

module.exports = mongoose.model('IngestionRun', ingestionRunSchema);
