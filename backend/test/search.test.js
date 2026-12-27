const test = require('node:test');
const assert = require('node:assert/strict');
const { hasMongod, startMongo } = require('./helpers/mongo');

process.env.JWT_SECRET = 'test-secret-'.repeat(4);

test('search', { skip: !hasMongod && 'mongod is not installed' }, async t => {
    const stopMongo = await startMongo();
    const Item = require('../src/models/Item');
    const app = require('../src/app');
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const search = async params => {
        const response = await fetch(
            `http://127.0.0.1:${server.address().port}/api/items/search?${new URLSearchParams(params)}`
        );
        return { status: response.status, body: await response.json() };
    };
    const titles = async params => (await search(params)).body.items.map(item => item.title);

    t.after(async () => {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await stopMongo();
    });

    const daysAgo = days => new Date(Date.now() - days * 86400000);
    let id = 0;
    const doc = (title, fields = {}) => ({
        type: 'paper', source: 'arXiv', externalId: String(id++), title,
        url: 'https://example.com', publishedAt: daysAgo(1), ...fields
    });
    const clusterId = '65f000000000000000000001';

    await Item.insertMany([
        ...Array.from({ length: 1200 }, (_, i) => doc(`Filler ${i}`, { rawText: 'common text' })),
        doc('Old Kubernetes security guide', { publishedAt: daysAgo(50) }),
        doc('Scheduling clusters', { rawText: 'We run Kubernetes workloads.' }),
        doc('Surfels everywhere', { topicTags: ['cs.CV'] }),
        doc('Leveraging coverage'),
        doc('Better RAG pipelines'),
        doc('Written by someone', { authors: ['Ada Lovelace'] }),
        doc('Common title match', { publishedAt: daysAgo(55) }),
        doc('Modern C++ (part 2)'),
        doc('Acme launches robot', { type: 'news', source: 'A', clusterId, rawText: 'secret full text' }),
        doc('Acme launches a robot', { type: 'news', source: 'B', clusterId })
    ]);

    await t.test('finds old items, title matches before body matches', async () => {
        assert.deepEqual(await titles({ q: 'kubernetes' }), ['Old Kubernetes security guide', 'Scheduling clusters']);
        assert.deepEqual(await titles({ q: 'security KUBER' }), ['Old Kubernetes security guide']);
        assert.deepEqual(await titles({ q: 'lovelace' }), ['Written by someone']);
    });

    await t.test('topics match categories; short words match whole', async () => {
        assert.deepEqual(await titles({ q: 'Computer Vision' }), ['Surfels everywhere']);
        assert.deepEqual(await titles({ q: 'rag' }), ['Better RAG pipelines']);
    });

    await t.test('special characters are plain text', async () => {
        assert.deepEqual(await titles({ q: 'c++' }), ['Modern C++ (part 2)']);
        for (const q of ['.*', '(((', '[a-z]+$', '\\', '???']) {
            const { status, body } = await search({ q });
            assert.equal(status, 200, q);
            assert.equal(body.total, 0, q);
        }
    });

    await t.test('counts, filters, pages and story grouping agree', async () => {
        const { body } = await search({ q: 'acme' });
        assert.deepEqual([body.total, body.counts], [1, { paper: 0, news: 1 }]);
        assert.ok(!JSON.stringify(body).includes('secret full text'));
        assert.equal((await search({ q: 'acme', type: 'paper' })).body.total, 0);

        const first = await search({ q: 'filler', limit: 10 });
        const second = await search({ q: 'filler', limit: 10, page: 2 });
        assert.equal(first.body.capped, true);
        const ids = [...first.body.items, ...second.body.items].map(item => item._id);
        assert.equal(new Set(ids).size, 20);
    });

    await t.test('the match limit never hides a title match', async () => {
        assert.equal((await titles({ q: 'common' }))[0], 'Common title match');
    });

    await t.test('invalid requests are rejected', async () => {
        assert.equal((await search({ q: ' ' })).status, 400);
        assert.equal((await search({ q: 'a', type: 'x' })).status, 400);
    });
});
