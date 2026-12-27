const test = require('node:test');
const assert = require('node:assert/strict');
const { isAiRelevant } = require('../src/utils/relevance');
const { resolveArticleText } = require('../src/utils/articleUpdate');
const { normalizeArticle } = require('../src/ingestion/newsIngestion');

const words = count => Array(count).fill('word').join(' ');

test('keeps AI stories the old filter rejected', () => {
    for (const title of [
        'How Gemini 4 is helping scientists accelerate their research',
        'Study finds AI chatbots abandon safe medical advice',
        'Friend’s AI pendant is now $999 per month',
        'OpenAI resumes testing model that wrote poetry'
    ]) assert.ok(isAiRelevant(title, ''), title);
});

test('still rejects unrelated stories', () => {
    for (const title of [
        'Congress made it harder to keep the trade truce with China',
        'The night sky is not your server farm',
        'Rain is said to delay repairs'
    ]) assert.ok(!isAiRelevant(title, ''), title);
});

test('AI-only sources skip the keyword filter, but not the date filter', () => {
    const article = {
        title: 'Animating worlds', link: 'https://example.com/a',
        pubDate: new Date().toUTCString()
    };
    assert.ok(normalizeArticle(article, { name: 'Lab', aiOnly: true }));
    assert.equal(normalizeArticle(article, { name: 'Magazine' }), null);
    assert.equal(normalizeArticle(
        { ...article, pubDate: 'Mon, 01 Jan 2024 00:00:00 GMT' },
        { name: 'Lab', aiOnly: true }
    ), null);
});

test('a shorter copy never replaces fuller text', () => {
    const existing = { rawText: words(500) };
    assert.deepEqual(resolveArticleText(existing, words(20)), {
        rawText: existing.rawText, materiallyChanged: false
    });
    assert.equal(resolveArticleText(existing, '').materiallyChanged, false);
    assert.equal(resolveArticleText(existing, words(510)).materiallyChanged, false);
    assert.equal(resolveArticleText({ rawText: words(20) }, words(500)).materiallyChanged, true);
});
