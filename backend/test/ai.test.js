const test = require('node:test');
const assert = require('node:assert/strict');

process.env.OPENROUTER_API_KEY = 'test-key';
process.env.OPENROUTER_MODEL = 'example/main:free';
process.env.OPENROUTER_FALLBACK_MODELS =
    'example/second:free, example/main:free, example/third:free, example/fourth:free';

const { summarizeText } = require('../src/services/aiService');

test('AI requests name fallback models and turn thinking off', async t => {
    const realFetch = global.fetch;
    t.after(() => { global.fetch = realFetch; });

    let body;
    global.fetch = async (url, options) => {
        body = JSON.parse(options.body);
        const content = `${Array(15).fill('fact').join(' ')}.`;
        return Response.json({ choices: [{ message: { content } }] });
    };

    await summarizeText('Some source text.');

    // No duplicates, and no more than the three models OpenRouter accepts.
    assert.deepEqual(body.models, [
        'example/main:free', 'example/second:free', 'example/third:free'
    ]);
    assert.deepEqual(body.reasoning, { enabled: false });
});
