const test = require('node:test');
const assert = require('node:assert/strict');

process.env.OPENROUTER_API_KEY = 'test';
process.env.OPENROUTER_MODEL = 'test';
process.env.ARXIV_MAX_PER_CATEGORY = '3';

const { hasMongod, startMongo } = require('./helpers/mongo');
const { canonicalizeUrl, getTitleKey } = require('../src/utils/dedupe');
const { inferTopics } = require('../src/config/topicTaxonomy');

test('address variants share one canonical form', () => {
    const expected = 'example.com/news/story?id=7';
    for (const url of [
        'https://www.example.com/news/story/?id=7&utm_source=rss#top',
        'http://example.com/news/story?fbclid=x&id=7',
        'https://EXAMPLE.com/news/story/amp/?id=7'
    ]) assert.equal(canonicalizeUrl(url), expected);
    assert.notEqual(canonicalizeUrl('https://example.com/news/story?id=8'), expected);
    assert.equal(canonicalizeUrl('javascript:alert(1)'), '');
});

test('title keys ignore punctuation but skip short, repeated titles', () => {
    assert.equal(
        getTitleKey('OpenAI’s new model: here, today!'),
        getTitleKey("OpenAI's New Model – Here Today")
    );
    assert.equal(getTitleKey('Weekly roundup'), '');
});

test('topics need a title mention or repeated body mentions', () => {
    assert.ok(inferTopics('New ransomware hits hospitals').includes('cybersecurity'));
    assert.deepEqual(inferTopics('Quarterly results', 'One malware mention.'), []);
    assert.ok(inferTopics('Results', 'Kubernetes here. Kubernetes there.').includes('cloud computing'));
    assert.deepEqual(inferTopics('Results', 'Kubernetes here. Kubernetes there.'), ['cloud computing']);
});

test('data rules against a temporary database', { skip: !hasMongod && 'mongod is not installed' }, async t => {
    const stopMongo = await startMongo();
    const Item = require('../src/models/Item');
    const Cluster = require('../src/models/Cluster');
    const UserProfile = require('../src/models/UserProfile');
    require('../src/services/pythonClusteringService').clusterMatches = async () => [];
    const ingestNews = require('../src/ingestion/newsIngestion');
    const ingestArxivPapers = require('../src/ingestion/arxivIngestion');
    const { applyRetention } = require('../src/services/retentionService');
    const realFetch = global.fetch;
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'error', () => {});
    t.mock.method(console, 'warn', () => {});
    t.after(async () => { global.fetch = realFetch; await stopMongo(); });

    const body = 'word '.repeat(50);
    const entry = (title, link) =>
        `<item><title>${title}</title><link>${link}</link><description>${body}</description>` +
        `<pubDate>${new Date().toUTCString()}</pubDate></item>`;
    let feeds = {};
    let topicRequests = 0;
    global.fetch = async target => {
        const url = String(target);
        if (url.includes('openrouter')) {
            topicRequests++;
            return new Response(JSON.stringify({ choices: [{ message: { content: '["a topic"]' } }] }));
        }
        return new Response(`<rss><channel>${feeds[url] || ''}</channel></rss>`);
    };

    await t.test('the same story is stored once across addresses and sources', async () => {
        await Item.create({
            type: 'news', source: 'OpenAI News', externalId: 'https://openai.com/old?utm_source=x',
            title: 'An older story kept from before', url: 'https://openai.com/old?utm_source=x',
            publishedAt: new Date(), rawText: body, summary: 'Kept.', summaryStatus: 'done'
        });
        feeds = {
            'https://openai.com/news/rss.xml':
                entry('An older story kept from before', 'https://openai.com/old') +
                entry('A model that everyone will be using', 'https://openai.com/a') +
                entry('A model that everyone will be using', 'https://openai.com/a-copy'),
            'https://the-decoder.com/feed/':
                entry('A completely different headline about it', 'https://www.openai.com/a/?utm_medium=rss') +
                entry('A model that everyone will be using!', 'https://the-decoder.com/b')
        };
        const stats = await ingestNews();
        assert.equal(stats.inserted, 1);
        assert.equal(stats.duplicates, 3);
        assert.equal(await Item.countDocuments(), 2);
        const kept = await Item.findOne({ title: /older story/ });
        assert.equal(kept.summary, 'Kept.');

        // Running again must neither add items nor repeat finished AI work.
        topicRequests = 0;
        assert.equal((await ingestNews()).inserted, 0);
        assert.equal(topicRequests, 0);
    });

    await t.test('arXiv stops at the category limit', async () => {
        const ids = [];
        global.fetch = async target => {
            const params = new URL(target).searchParams;
            assert.ok(Number(params.get('max_results')) <= 3);
            return new Response(`<feed>${[1, 2, 3].map(i => {
                ids.push(i);
                return `<entry><id>http://arxiv.org/abs/2612.0000${i}v1</id><title>P${i}</title>` +
                    `<summary>A</summary><published>${new Date().toISOString()}</published></entry>`;
            }).join('')}</feed>`);
        };
        await ingestArxivPapers('cs.AI');
        assert.equal(ids.length, 3);
    });

    await t.test('retention reports first, then deletes only unprotected old items', async () => {
        await Promise.all([Item.deleteMany({}), Cluster.deleteMany({})]);
        const daysAgo = days => new Date(Date.now() - days * 86400000);
        const add = (type, days, clusterId = null) => Item.create({
            type, source: 'S', externalId: `${type}-${days}-${Math.random()}`,
            title: `${type} ${days}`, url: 'https://example.com', publishedAt: daysAgo(days), clusterId
        });
        const [shared, emptied] = await Cluster.create([
            { label: 'a', type: 'news', itemCount: 2 }, { label: 'b', type: 'news', itemCount: 1 }
        ], { ordered: true });
        const oldNews = await add('news', 100, shared._id);
        await Cluster.updateOne({ _id: shared._id }, { representativeItem: oldNews._id });
        const newNews = await add('news', 5, shared._id);
        await add('news', 120, emptied._id);
        const saved = await add('paper', 80);
        const oldPaper = await add('paper', 80);
        await UserProfile.create({ userId: 'u', savedItems: [saved._id] });

        // No recent paper yet: old papers must be left alone.
        process.env.RETENTION_ENABLED = 'true';
        const guarded = await applyRetention();
        assert.equal(guarded.paper, 0);
        assert.equal(guarded.news, 2);
        assert.equal(await Item.countDocuments({ type: 'paper' }), 2);

        await add('paper', 1);
        delete process.env.RETENTION_ENABLED;
        assert.deepEqual(await applyRetention(), { enabled: false, paper: 1, news: 0 });
        assert.ok(await Item.findById(oldPaper._id));

        process.env.RETENTION_ENABLED = 'true';
        await applyRetention();
        delete process.env.RETENTION_ENABLED;
        assert.equal(await Item.findById(oldPaper._id), null);
        assert.ok(await Item.findById(saved._id));

        const repaired = await Cluster.findById(shared._id);
        assert.equal(String(repaired.representativeItem), newNews.id);
        assert.equal(repaired.itemCount, 1);
        assert.equal(await Cluster.findById(emptied._id), null);
    });
});
