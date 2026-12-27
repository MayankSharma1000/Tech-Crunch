const test = require('node:test');
const assert = require('node:assert/strict');
const { phraseRegex } = require('../src/utils/textMatch');
const { rankItems, buildTagAffinity } = require('../src/services/rankingService');

const paper = (id, title, topicTags, rawText = '') => ({
    _id: id, type: 'paper', title, topicTags, rawText, publishedAt: new Date()
});
const scoreOf = (item, profile) => rankItems([item], profile)[0].relevanceScore;

test('phrases match whole words only', () => {
    const rag = phraseRegex(['rag']);
    assert.ok(rag.test('Evaluating RAG pipelines'));
    assert.ok(!rag.test('Leveraging coverage and storage'));

    const agents = phraseRegex(['ai agents']);
    assert.ok(agents.test('An AI agent for law'));
    assert.ok(agents.test('AI-agents at work'));
    assert.ok(phraseRegex(['robotics']).test('Robotics news'));
});

test('topics match arXiv categories, primary above secondary', () => {
    const profile = { interests: ['Computer Vision'] };
    const primary = scoreOf(paper('1', 'Surfels', ['cs.CV', 'cs.AI']), profile);
    const secondary = scoreOf(paper('2', 'Surfels', ['cs.AI', 'cs.CV']), profile);
    const none = scoreOf(paper('3', 'Surfels', ['cs.CR']), profile);
    assert.ok(primary > secondary && secondary > none);
    assert.equal(none, 0);
});

test('abstracts are used when there is no summary', () => {
    const item = paper('1', 'A new pipeline', ['cs.IR'], 'We study retrieval-augmented generation.');
    assert.ok(scoreOf(item, { interests: ['RAG'] }) > 0);
});

test('project description ignores filler and matches whole words', () => {
    const profile = { projectDescription: 'AI running locally in browsers' };
    assert.equal(scoreOf(paper('1', 'A running system', ['cs.LG']), profile), 0);
    assert.ok(scoreOf(paper('2', 'Browser inference', ['cs.LG']), profile) > 0);
});

test('likes raise and dismissals lower similar items', () => {
    const tagged = { topicTags: ['AI', 'gaming'] };
    const news = paper('1', 'Story', ['AI', 'gaming']);
    const score = feedback => scoreOf(news, { tagAffinity: buildTagAffinity(feedback) });
    assert.ok(score({ liked: [tagged] }) > 0);
    assert.ok(score({ dismissed: [tagged] }) < 0);
    assert.ok(score({ dismissed: [tagged, tagged] }) < score({ dismissed: [tagged] }));
});

test('tags named like object properties are harmless', () => {
    assert.equal(
        scoreOf(paper('1', 'Story', ['constructor']), { tagAffinity: {} }), 0
    );
});

test('dismissed items are removed', () => {
    assert.equal(rankItems([paper('1', 'x', [])], { dismissedItems: ['1'] }).length, 0);
});
