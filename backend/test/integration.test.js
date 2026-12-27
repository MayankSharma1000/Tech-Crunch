const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('crypto');

process.env.JWT_SECRET = 'test-secret-'.repeat(4);
process.env.OPENROUTER_API_KEY = 'test';
process.env.OPENROUTER_MODEL = 'test';
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY_HOPS = '1';

const { hasMongod, startMongo } = require('./helpers/mongo');

test('against a temporary database', { skip: !hasMongod && 'mongod is not installed' }, async t => {
    const stopMongo = await startMongo();
    const Item = require('../src/models/Item');
    const Cluster = require('../src/models/Cluster');
    const python = require('../src/services/pythonClusteringService');
    let representativesSeen;
    python.clusterMatches = async (_item, representatives) => {
        representativesSeen = representatives;
        return [];
    };
    const { assignCluster } = require('../src/services/clusterAssignmentService');
    const { summarizePendingItems } = require('../src/services/summaryService');
    const ingestNews = require('../src/ingestion/newsIngestion');
    const app = require('../src/app');

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const realFetch = global.fetch;
    let cookie = '';

    const call = async (path, { method = 'GET', body, ip = '203.0.113.1' } = {}) => {
        const response = await realFetch(base + path, {
            method,
            headers: {
                cookie, 'x-forwarded-for': ip,
                ...(body ? { 'content-type': 'application/json' } : {})
            },
            body: body && JSON.stringify(body)
        });
        return { status: response.status, headers: response.headers, data: await response.json() };
    };
    const addItem = (fields = {}) => {
        const id = randomUUID();
        return Item.create({
            type: 'paper', source: 'arXiv', externalId: id, title: `Item ${id}`,
            url: `https://example.com/${id}`, publishedAt: new Date(), ...fields
        });
    };
    const silence = t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});

    t.after(async () => {
        silence.mock.restore();
        global.fetch = realFetch;
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await stopMongo();
    });

    await Item.init();

    await t.test('feed finds relevant papers beyond the newest 250', async () => {
        const registered = await call('/auth/register', {
            method: 'POST',
            body: { name: 'Tester', email: 'tester@example.com', password: 'a-long-password' }
        });
        assert.equal(registered.status, 201);
        cookie = registered.headers.get('set-cookie').split(';')[0];
        await call('/auth/onboarding', {
            method: 'PATCH', body: { interests: ['Computer Vision', 'RAG'] }
        });

        await Item.insertMany(Array.from({ length: 300 }, (_, i) => ({
            type: 'paper', source: 'arXiv', externalId: `filler-${i}`,
            title: `Leveraging theory ${i}`, url: 'https://example.com',
            topicTags: ['cs.CR'], publishedAt: new Date(Date.now() - i * 1000)
        })));
        const old = new Date(Date.now() - 5 * 86400000);
        const vision = await addItem({ topicTags: ['cs.CV'], publishedAt: old });
        const rag = await addItem({
            topicTags: ['cs.IR'], publishedAt: old,
            rawText: 'A study of retrieval-augmented generation.'
        });

        const { status, data } = await call('/items?type=paper&limit=50');
        assert.equal(status, 200);
        assert.deepEqual(
            data.items.slice(0, 2).map(item => item._id).sort(),
            [vision.id, rag.id].sort()
        );
        const returned = data.items.find(item => item._id === rag.id);
        assert.equal(returned.abstract, 'A study of retrieval-augmented generation.');
        assert.ok(!('textSnippet' in returned) && !('rawText' in returned));
    });

    await t.test('publisher article text is never exposed', async () => {
        await addItem({ type: 'news', source: 'Paper', rawText: 'full article text' });
        const { data } = await call('/items?type=news&mode=explore');
        assert.ok(!JSON.stringify(data).includes('full article text'));
    });

    await t.test('dismissing a liked item unlearns it and lowers similar items', async () => {
        const item = await addItem({ type: 'news', source: 'A', topicTags: ['AI', 'gaming'] });
        const similar = await addItem({ type: 'news', source: 'B', topicTags: ['AI', 'gaming'] });
        const similarScore = async () => (await call('/items?type=news')).data.items
            .find(entry => entry._id === similar.id).relevanceScore;
        const send = action => call('/feedback', {
            method: 'POST', body: { itemId: item.id, action }
        });

        assert.deepEqual((await send('like')).data.feedback.likedTopics, ['gaming']);
        assert.ok(await similarScore() > 0);
        assert.deepEqual((await send('dismiss')).data.feedback.likedTopics, []);
        assert.ok(await similarScore() < 0);
    });

    await t.test('malformed requests get a 4xx, not a crash', async () => {
        assert.equal((await call('/feedback', { method: 'POST' })).status, 400);
        assert.equal((await call('/items?interests=a&interests=b')).status, 200);
    });

    await t.test('failed sign-ins only lock out that account and address', async () => {
        const login = (email, ip) => call('/auth/login', {
            method: 'POST', ip, body: { email, password: 'wrong-password' }
        });
        for (let i = 0; i < 10; i++) await login('a@example.com', '203.0.113.9');
        assert.equal((await login('a@example.com', '203.0.113.9')).status, 429);
        assert.equal((await login('b@example.com', '203.0.113.9')).status, 401);
        assert.equal((await login('a@example.com', '203.0.113.10')).status, 401);
    });

    await t.test('clustering compares against representatives only', async () => {
        await Item.deleteMany({});
        const representative = await addItem({ type: 'news', source: 'A' });
        const cluster = await Cluster.create({
            label: 'x', type: 'news', representativeItem: representative._id
        });
        await Item.updateOne({ _id: representative._id }, { clusterId: cluster._id });
        await addItem({ type: 'news', source: 'B', clusterId: cluster._id });
        const candidate = await addItem({ type: 'news', source: 'C' });

        await assignCluster(candidate._id);
        assert.deepEqual(representativesSeen.map(item => String(item._id)), [representative.id]);
    });

    const aiReply = content => async () => new Response(
        JSON.stringify({ choices: [{ message: { content } }] })
    );
    const longText = Array(60).fill('word').join(' ');

    await t.test('unusable items do not block the summary queue', async () => {
        await Item.deleteMany({});
        const short = await addItem({ type: 'news', source: 'A', rawText: 'too short' });
        const good = await addItem({
            type: 'news', source: 'B', rawText: longText,
            publishedAt: new Date(Date.now() - 86400000)
        });
        global.fetch = aiReply(`${Array(15).fill('fact').join(' ')}.`);

        assert.equal((await summarizePendingItems(1)).skipped, 1);
        assert.equal((await summarizePendingItems(1)).summarized, 1);
        assert.equal((await Item.findById(short.id)).summaryStatus, 'insufficient');
        assert.equal((await Item.findById(good.id)).summaryStatus, 'done');
    });

    await t.test('INSUFFICIENT_SOURCE and repeated bad output are retired', async () => {
        await Item.deleteMany({});
        const item = await addItem({ type: 'news', source: 'A', rawText: longText });
        global.fetch = aiReply('INSUFFICIENT_SOURCE');
        await summarizePendingItems(1);
        assert.equal((await Item.findById(item.id)).summaryStatus, 'insufficient');

        await Item.updateOne({ _id: item._id }, { summaryStatus: 'pending' });
        global.fetch = aiReply('Too short.');
        for (let i = 0; i < 3; i++) await summarizePendingItems(1);
        assert.equal((await Item.findById(item.id)).summaryStatus, 'failed');
    });

    await t.test('re-ingesting with a failed page fetch keeps text and summary', async () => {
        await Item.deleteMany({});
        const url = 'https://openai.com/story';
        const feed = `<rss><channel><item><title>Animating worlds</title><link>${url}</link>` +
            `<description>Short teaser.</description><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`;
        global.fetch = async target => {
            const href = String(target);
            if (href === 'https://openai.com/news/rss.xml') return new Response(feed);
            if (href.includes('openrouter')) return aiReply('["animation", "world models", "video"]')();
            if (href === url) return new Response('', { status: 500 });
            return new Response('<rss><channel></channel></rss>');
        };
        await addItem({
            type: 'news', source: 'OpenAI News', externalId: url, url, rawText: longText,
            summary: 'Existing summary.', summaryStatus: 'done',
            topicTags: ['AI', 'industry-news', 'animation']
        });

        const stats = await ingestNews();
        const [saved] = await Item.find({});
        assert.equal(stats.failed, 0);
        assert.equal(saved.rawText, longText);
        assert.equal(saved.summary, 'Existing summary.');
        assert.equal(saved.summaryStatus, 'done');
    });
});
