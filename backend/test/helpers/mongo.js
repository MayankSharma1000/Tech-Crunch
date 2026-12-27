// Starts a throwaway MongoDB so tests can never touch the real database.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');

const hasMongod = spawnSync('mongod', ['--version']).status === 0;

const freePort = () => new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        server.close(() => resolve(port));
    });
});

const startMongo = async ({ port } = {}) => {
    const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'techcrunch-test-'));
    port ??= await freePort();
    const child = spawn('mongod', [
        '--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1'
    ], { stdio: 'ignore' });
    const uri = `mongodb://127.0.0.1:${port}/test`;

    // Overrides backend/.env for everything loaded afterwards.
    process.env.MONGODB_URI = uri;
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 20000 });

    return async () => {
        await mongoose.disconnect();
        const exited = new Promise(resolve => child.once('exit', resolve));
        child.kill('SIGTERM');
        await exited;
        fs.rmSync(dbPath, { recursive: true, force: true });
    };
};

module.exports = { hasMongod, startMongo, freePort };
