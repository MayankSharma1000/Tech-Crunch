const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('a hung Python process is stopped and reported', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'techcrunch-py-'));
    const fake = path.join(dir, 'python');
    fs.writeFileSync(fake, '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
    process.env.PYTHON_EXECUTABLE = fake;
    process.env.PYTHON_TIMEOUT_MS = '300';

    const { clusterMatches } = require('../src/services/pythonClusteringService');
    const started = Date.now();
    await assert.rejects(
        clusterMatches({ title: 'a' }, [], 0.4),
        { code: 'PYTHON_UNAVAILABLE' }
    );
    assert.ok(Date.now() - started < 5000);
    fs.rmSync(dir, { recursive: true });
});
