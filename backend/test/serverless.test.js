const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const mongoose = require('mongoose');
const { hasMongod, startMongo, freePort } = require('./helpers/mongo');

const skip = !hasMongod && 'mongod is not installed';

test('the API works as a serverless function', { skip }, async t => {
    process.env.JWT_SECRET = 'x'.repeat(40);
    process.env.NODE_ENV = 'production';
    const port = await freePort();
    process.env.MONGODB_URI =
        `mongodb://127.0.0.1:${port}/test?serverSelectionTimeoutMS=300`;

    // Vercel calls the handler directly; nothing connects at startup.
    const handler = (await import('../../frontend/api/index.js')).default;
    const server = http.createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    let stopMongo;
    t.after(async () => { server.close(); await stopMongo?.(); });

    await t.test('without a database it answers instead of hanging', async () => {
        assert.equal((await fetch(`${base}/health/live`)).status, 200);
        assert.equal((await fetch(`${base}/items?mode=explore`)).status, 503);
    });

    await t.test('the first requests connect to the database', async () => {
        stopMongo = await startMongo({ port });
        await mongoose.disconnect();
        process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/test`;

        const replies = await Promise.all(Array.from({ length: 10 }, () =>
            fetch(`${base}/items?mode=explore`)));
        assert.deepEqual(new Set(replies.map(reply => reply.status)), new Set([200]));
        assert.equal((await (await fetch(`${base}/health`)).json()).database, 'up');
    });

    const post = (route, body) => fetch(`${base}/auth/${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.5' },
        body: JSON.stringify(body)
    });

    await t.test('sign-up, session cookie and sign-in work', async () => {
        const account = { name: 'Test', email: 'a@example.test', password: 'long-enough' };
        const created = await post('register', account);
        assert.equal(created.status, 201);
        const cookie = created.headers.get('set-cookie').split(';')[0];
        assert.equal((await fetch(`${base}/auth/me`, { headers: { cookie } })).status, 200);
        assert.equal((await post('login', account)).status, 200);
    });

    await t.test('sign-in limits are shared between instances', async () => {
        const Store = require('../src/middleware/mongoRateLimitStore');
        const [one, two] = [new Store('login'), new Store('login')];
        for (const store of [one, two]) store.init({ windowMs: 60000 });

        const hits = await Promise.all(Array.from({ length: 12 }, (_, i) =>
            (i % 2 ? one : two).increment('somebody')));
        assert.deepEqual(
            hits.map(hit => hit.totalHits).sort((a, b) => a - b),
            Array.from({ length: 12 }, (_, i) => i + 1)
        );

        const bad = { email: 'a@example.test', password: 'wrong-password' };
        const statuses = [];
        for (let i = 0; i < 11; i++) statuses.push((await post('login', bad)).status);
        assert.deepEqual(statuses, [...Array(10).fill(401), 429]);

        const stored = await mongoose.connection.collection('ratelimits').find().toArray();
        assert.ok(stored.length && !JSON.stringify(stored).includes('example.test'));

        await mongoose.connection.collection('ratelimits')
            .updateMany({}, { $set: { resetAt: new Date(0) } });
        assert.equal((await post('login', bad)).status, 401);
    });
});
