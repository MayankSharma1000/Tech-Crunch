const { spawn } = require('child_process');
const path = require('path');

const pythonScript = path.resolve(
    __dirname,
    '../../python/clustering.py'
);

const pythonExecutable = process.env.PYTHON_EXECUTABLE ||
    path.resolve(__dirname, '../../python/.venv/bin/python');

const TIMEOUT_MS = Number(process.env.PYTHON_TIMEOUT_MS) || 60000;

// Marks failures of the Python runtime itself, where retrying is pointless.
const unavailable = message =>
    Object.assign(new Error(message), { code: 'PYTHON_UNAVAILABLE' });

const runPython = input => {
    return new Promise((resolve, reject) => {
        const child = spawn(pythonExecutable, [pythonScript], {
            stdio: ['pipe', 'pipe', 'pipe']
        });

        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(unavailable(
                `Python clustering timed out after ${TIMEOUT_MS} ms`
            ));
        }, TIMEOUT_MS);

        let stdout = '';
        let stderr = '';

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');

        child.stdout.on('data', chunk => {
            stdout += chunk;
        });

        child.stderr.on('data', chunk => {
            stderr += chunk;
        });

        child.on('error', error => {
            clearTimeout(timer);
            reject(unavailable(
                `Could not start Python clustering: ${error.message}`
            ));
        });

        child.on('close', code => {
            clearTimeout(timer);

            if (code !== 0) {
                reject(new Error(
                    `Python clustering failed (${code}): ${stderr || stdout}`
                ));
                return;
            }

            try {
                resolve(JSON.parse(stdout));
            } catch {
                reject(new Error(
                    `Python clustering returned invalid JSON: ${stdout}`
                ));
            }
        });

        child.stdin.on('error', error => {
            reject(error);
        });

        child.stdin.end(JSON.stringify(input));
    });
};

// Returns groups of article ids that report the same event.
const groupArticles = items => runPython({ items });

// Returns { storyId: [paperId] }, best match first. Stories without a good
// match are left out.
const relatePapers = (stories, papers) => runPython({ stories, papers });

module.exports = { groupArticles, relatePapers };
