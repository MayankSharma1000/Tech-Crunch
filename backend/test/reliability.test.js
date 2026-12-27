const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hasMongod, startMongo, freePort } = require('./helpers/mongo');

const backend = path.resolve(__dirname, '..');
const skip = !hasMongod && 'mongod is not installed';

const run = (args, env) => {
    const child = spawn(process.execPath, args, {
        cwd: backend, env: { ...process.env, ...env }
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    const exited = new Promise(resolve => child.once('exit', resolve));
    return { child, exited, output: () => output };
};

const waitFor = async (check, timeoutMs = 25000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const result = await check().catch(() => null);
        if (result) return result;
        if (Date.now() > deadline) throw new Error('Timed out waiting');
        await new Promise(resolve => setTimeout(resolve, 150));
    }
};

test('server starts without a database, reports it, then recovers', { skip }, async () => {
    const [port, dbPort] = [await freePort(), await freePort()];
    const server = run(['src/server.js'], {
        PORT: String(port), NODE_ENV: 'production', ENABLE_SCHEDULER: 'false',
        MONGODB_URI: `mongodb://127.0.0.1:${dbPort}/test?serverSelectionTimeoutMS=500`
    });
    const get = async route => {
        const response = await fetch(`http://127.0.0.1:${port}/api${route}`);
        return { status: response.status, body: await response.json() };
    };
    let stopMongo;

    try {
        assert.equal((await waitFor(() => get('/health/live'))).status, 200);
        const down = await get('/health');
        assert.equal(down.status, 503);
        assert.equal(down.body.database, 'down');
        assert.equal((await get('/items?mode=explore')).status, 503);

        stopMongo = await startMongo({ port: dbPort });
        const up = await waitFor(async () => {
            const result = await get('/health');
            return result.body.database === 'up' && result;
        }, 45000);
        assert.equal(up.status, 200);
        assert.equal(up.body.status, 'degraded');
        assert.equal((await get('/health?strict=1')).status, 503);
        assert.equal((await get('/items?mode=explore')).status, 200);

        server.child.kill('SIGTERM');
        assert.equal(await server.exited, 0, server.output());
    } finally {
        server.child.kill('SIGKILL');
        await stopMongo?.();
    }
});

test('ingestion job records runs', { skip }, async t => {
    const stopMongo = await startMongo();
    const IngestionRun = require('../src/models/IngestionRun');
    const Item = require('../src/models/Item');
    const { startRun, finishRun, ABANDONED_AFTER_MS } =
        require('../src/services/ingestionRunService');
    const { getHealth } = require('../src/services/healthService');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techcrunch-job-'));
    const python = path.join(dir, 'python');
    fs.writeFileSync(python, '#!/bin/sh\ncat > /dev/null\necho "[]"\n', { mode: 0o755 });

    const job = network => run(
        ['--require', './test/helpers/fakeNetwork.js', 'src/jobs/ingest.js'],
        {
            MONGODB_URI: process.env.MONGODB_URI, FAKE_NETWORK: network,
            PYTHON_EXECUTABLE: python, INGEST_TRIGGER: 'test',
            OPENROUTER_API_KEY: 'test', OPENROUTER_MODEL: 'test'
        }
    );
    const latest = () => IngestionRun.findOne().sort({ startedAt: -1 }).lean();

    t.after(async () => {
        await stopMongo();
        fs.rmSync(dir, { recursive: true });
    });

    await t.test('total failure exits 1 and is recorded', async () => {
        const failed = job('down');
        assert.equal(await failed.exited, 1, failed.output());
        assert.equal((await latest()).status, 'failed');
        assert.ok((await getHealth()).problems.includes('last_ingestion_failed'));
    });

    await t.test('success exits 0 and health turns ok', async () => {
        const succeeded = job('up');
        assert.equal(await succeeded.exited, 0, succeeded.output());
        const record = await latest();
        assert.match(record.status, /^completed/);
        assert.equal(record.trigger, 'test');
        assert.ok(record.finishedAt && record.stats.newsResult.upserted === 1);
        assert.equal(await Item.countDocuments(), 2);
        assert.deepEqual(await getHealth().then(h => [h.status, h.problems]), ['ok', []]);
    });

    await t.test('overlapping runs are skipped, killed ones are replaced', async () => {
        const attempts = await Promise.all([startRun('a'), startRun('b'), startRun('c')]);
        const [active] = attempts.filter(Boolean);
        assert.equal(attempts.filter(Boolean).length, 1);

        const skipped = job('up');
        assert.equal(await skipped.exited, 0);
        assert.match(skipped.output(), /another ingestion run is active/);

        active.stopHeartbeat();
        await IngestionRun.updateOne({ _id: active.id }, {
            heartbeatAt: new Date(Date.now() - ABANDONED_AFTER_MS - 1000)
        });
        const next = await startRun('d');
        assert.ok(next);
        assert.equal((await IngestionRun.findById(active.id)).status, 'abandoned');
        await finishRun(next, 'completed', {});
    });

    await t.test('overdue ingestion is reported', async () => {
        await IngestionRun.updateMany({}, {
            finishedAt: new Date(Date.now() - 48 * 3600000)
        });
        assert.ok((await getHealth()).problems.includes('ingestion_overdue'));
    });
});
