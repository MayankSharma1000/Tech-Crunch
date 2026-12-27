const express = require('express');
const { getHealth } = require('../services/healthService');

const router = express.Router();

// Is the process running? Use this for the host's restart/deploy check, so a
// database outage does not trigger pointless restarts.
router.get('/live', (req, res) => {
    res.json({ status: 'ok', service: 'TechCrunch' });
});

// Does the application work? 503 when the database is unreachable; 200 with
// "degraded" when the site works but its data is stale. Add ?strict=1 to get a
// 503 for "degraded" too, which suits uptime monitors.
router.get('/', async (req, res) => {
    const health = await getHealth();
    const unhealthy = health.status === 'down' ||
        (req.query.strict === '1' && health.status !== 'ok');

    res.set('Cache-Control', 'no-store')
        .status(unhealthy ? 503 : 200)
        .json({ service: 'TechCrunch', ...health });
});

module.exports = router;
