const express = require('express');
const mongoose = require('mongoose');
const { getStory } = require('../services/storyDetailsService');

const router = express.Router();

// GET /api/stories/:id
// Every article about one event, oldest first. Like Explore, it is public.
router.get('/:id', async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return res.status(404).json({ error: 'This story does not exist.' });
    }

    try {
        const story = await getStory(req.params.id);
        if (!story) {
            return res.status(404).json({ error: 'This story is no longer available.' });
        }
        return res.json(story);
    } catch (error) {
        console.error('Loading a story failed:', error.message);
        return res.status(500).json({ error: 'This story could not be loaded.' });
    }
});

module.exports = router;
