const test = require('node:test');
const assert = require('node:assert/strict');
const { hasMongod, startMongo } = require('./helpers/mongo');

const skip = !hasMongod && 'mongod is not installed';

test('story sources and saved items', { skip }, async t => {
    process.env.JWT_SECRET = 'x'.repeat(40);
    process.env.OPENROUTER_API_KEY = 'test';
    process.env.OPENROUTER_MODEL = 'test/model';
    const stopMongo = await startMongo();
    const Item = require('../src/models/Item');
    const Cluster = require('../src/models/Cluster');
    const server = require('../src/app').listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    t.after(async () => { server.close(); await stopMongo(); });

    const cluster = await Cluster.create({ label: 'Launch', type: 'news', itemCount: 3 });
    const article = (n, source, extra = {}) => ({
        type: 'news', externalId: `n${n}`, title: `Launch report ${n}`, source,
        url: `https://example.test/${n}`, rawText: 'private article text',
        publishedAt: new Date(Date.now() - n * 60000), ...extra
    });
    const [first, second, , single] = await Item.create([
        article(1, 'Alpha', { clusterId: cluster._id }),
        article(2, 'Beta', { clusterId: cluster._id }),
        article(3, 'Beta', { clusterId: cluster._id }),
        article(4, 'Gamma', { title: 'Something else' })
    ]);

    const registered = await fetch(`${base}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Test', email: 'a@example.test', password: 'long-enough' })
    });
    const cookie = registered.headers.get('set-cookie').split(';')[0];
    const get = async route =>
        (await fetch(`${base}${route}`, { headers: { cookie } })).json();
    const send = (item, action) => fetch(`${base}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify({ itemId: String(item._id), action })
    });

    const checkStory = items => {
        const story = items.find(item => item.clusterId);
        assert.equal(story.sourceCount, 2);
        assert.equal(story.articleCount, 3);
        assert.deepEqual(story.sources.map(source => source.name), ['Beta', 'Beta', 'Alpha']);
        assert.equal(story.sources[2].url, 'https://example.test/1');
        assert.ok(!JSON.stringify(items).includes('private article text'));
    };

    await t.test('the feed and search list every source of a story', async () => {
        const feed = await get('/items?mode=explore&type=news');
        assert.equal(feed.items.length, 2);
        checkStory(feed.items);
        assert.equal(feed.items.find(item => !item.clusterId).sources, undefined);
        checkStory((await get('/items/search?q=launch')).items);

        const covered = await get('/items?mode=explore&coverage=multiple');
        assert.equal(covered.items.length, 1);
        checkStory(covered.items);
    });

    await t.test('a story page lists its articles, papers and comparison', async () => {
        const python = require('../src/services/pythonClusteringService');
        const { updateStoryDetails } = require('../src/services/storyDetailsService');
        const realFetch = global.fetch;
        const story = () => get(`/stories/${cluster._id}`);
        t.mock.method(console, 'error', () => {});

        const plain = await story();
        assert.deepEqual(plain.articles.map(({ source }) => source), ['Beta', 'Beta', 'Alpha']);
        assert.equal(plain.comparison, null);
        assert.deepEqual(plain.papers, []);
        assert.ok(!JSON.stringify(plain).includes('private article text'));
        assert.equal((await get('/stories/nonsense')).error, 'This story does not exist.');
        assert.ok((await get('/stories/' + 'a'.repeat(24))).error);

        const paper = await Item.create(article(9, 'arXiv', { type: 'paper', title: 'Launch theory' }));
        python.relatePapers = async stories => ({ [stories[0].id]: [paper.id] });
        await Item.updateMany({ clusterId: cluster._id }, { rawText: 'costs 40 dollars '.repeat(20) });
        const reply = value => {
            global.fetch = (url, options) => String(url).includes('openrouter')
                ? Promise.resolve(new Response(JSON.stringify({
                    choices: [{ message: { content: JSON.stringify(value) } }]
                })))
                : realFetch(url, options);
        };
        t.after(() => { global.fetch = realFetch; });

        // An invented number makes the whole comparison unusable.
        reply({ agreed: 'Both of the articles say that the new launch costs 99 dollars.' });
        assert.equal((await updateStoryDetails()).failed, 1);
        assert.equal((await story()).comparison, null);

        reply({
            agreed: 'Both of the articles say that the new launch costs 40 dollars.',
            unique: [
                { source: 'Alpha', detail: 'Only this one mentions the 40 dollars price.' },
                { source: 'Beta', detail: 'It will reach exactly 7 countries next year.' },
                { source: 'Nobody', detail: 'This source is not part of the story.' }
            ]
        });
        assert.equal((await updateStoryDetails()).compared, 1);
        assert.equal((await updateStoryDetails()).compared, 0);
        const full = await story();
        assert.match(full.comparison.agreed, /40 dollars/);
        assert.deepEqual(full.comparison.unique.map(({ source }) => source), ['Alpha']);
        assert.deepEqual(full.papers.map(({ title }) => title), ['Launch theory']);

        // A new article makes the old comparison out of date.
        const late = await Item.create(article(5, 'Delta', { clusterId: cluster._id }));
        assert.equal((await story()).comparison, null);
        await Item.deleteMany({ _id: { $in: [late._id, paper._id] } });
        global.fetch = realFetch;
    });

    await t.test('news can be saved and removed again', async () => {
        assert.equal((await send(first, 'save')).status, 200);
        checkStory((await get('/feedback/saved')).items);
        await send(first, 'unsave');
        assert.equal((await get('/feedback/saved')).count, 0);
    });

    await t.test('simultaneous clicks are all kept', async () => {
        const replies = await Promise.all([
            send(first, 'like'), send(second, 'like'), send(single, 'dismiss'),
            send(first, 'save'), send(second, 'save'), send(single, 'save')
        ]);
        assert.deepEqual(replies.map(reply => reply.status), Array(6).fill(200));
        assert.equal((await get('/feedback/liked')).count, 2);
        assert.equal((await get('/feedback/dismissed')).count, 1);
        assert.equal((await get('/feedback/saved')).count, 3);
    });

    await t.test('liking a dismissed item restores it', async () => {
        await send(single, 'like');
        assert.equal((await get('/feedback/dismissed')).count, 0);
        assert.equal((await get('/feedback/liked')).count, 3);
    });
});
