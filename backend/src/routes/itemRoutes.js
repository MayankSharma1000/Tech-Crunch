const express = require('express');
const UserProfile = require('../models/UserProfile');
const Cluster = require('../models/Cluster');
const { rankItems } = require('../services/rankingService');
const {
    findItems,
    findCandidates,
    loadTagAffinity,
    toPublicItem
} = require('../services/feedService');
const { searchItems } = require('../services/searchService');
const { addStorySources } = require('../services/storyService');
const { optionalAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Accepts ?interests=a,b as well as repeated ?interests=a&interests=b.
const parseList = value => [value]
    .flat()
    .join(',')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
    .slice(0, 30);

// GET /api/items/search?q=&type=&page=&limit=
// Searches every stored item. Like Explore, it does not need an account.
router.get('/search', async (req, res) => {
    const { q, type } = req.query;

    if (typeof q !== 'string' || !q.trim()) {
        return res.status(400).json({ error: 'Enter something to search for.' });
    }

    if (type !== undefined && !['paper', 'news'].includes(type)) {
        return res.status(400).json({ error: 'Invalid type. Use "paper" or "news".' });
    }

    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));

    try {
        const result = await searchItems({ q, type, page, limit });
        return res.json({
            ...result,
            items: await addStorySources(result.items)
        });
    } catch (error) {
        console.error('Search failed:', error.message);
        return res.status(500).json({ error: 'Search is not available right now.' });
    }
});

// GET /api/items
// Query parameters:
// userId, type, topic, limit
// interests, likedTopics, projectDescription (optional overrides)
router.get('/', optionalAuth, async (req, res) => {
    try {
        // 1. Validate and normalize the requested limit.
        const requestedLimit = Number.parseInt(req.query.limit, 10);

        const limit = Number.isNaN(requestedLimit)
            ? 20
            : Math.min(Math.max(requestedLimit, 1), 50);

        // Fetch enough candidates to fill the feed after deduplication.
        const requestedPage = Number.parseInt(req.query.page, 10);
        const page = Number.isNaN(requestedPage) ? 1 : Math.max(1, requestedPage);
        const candidateLimit = Math.min(Math.max(limit * page * 5, 250), 2000);

        // 2. Build the database filter.
        const filter = {};

        if (req.query.type) {
            if (!['paper', 'news'].includes(req.query.type)) {
                return res.status(400).json({
                    error: 'Invalid type. Use "paper" or "news".'
                });
            }

            filter.type = req.query.type;
        }

        if (req.query.topic) {
            filter.topicTags = String(req.query.topic);
        }

        // ?coverage=multiple: only stories reported in several articles.
        if (req.query.coverage === 'multiple') {
            filter.type = 'news';
            filter.clusterId = {
                $in: await Cluster.distinct('_id', {
                    type: 'news', itemCount: { $gte: 2 }
                })
            };
        }

        // Explore mode ignores personal preferences and dismissed items.
        const exploreMode = req.query.mode === 'explore';

        // 3. Load the saved user profile, if a userId was supplied.
        let profile = {
            interests: [],
            likedTopics: [],
            projectDescription: ''
        };

        let profileSource = 'default';

        if (!exploreMode && !req.auth) {
            return res.status(401).json({ error: 'Please log in to view your personalized feed.' });
        }

        if (req.auth && !exploreMode) {
            const savedProfile = await UserProfile.findOne({
                userId: req.auth.profileId
            }).lean();

            if (savedProfile) {
                profile = savedProfile;
                profileSource = 'saved';
            } else {
                return res.status(404).json({
                    error: 'User profile not found.',
                    userId: req.auth.profileId
                });
            }
        }

        // 4. Allow explicit query parameters to override saved preferences.
        if (req.query.interests !== undefined) {
            profile.interests = parseList(req.query.interests);
        }

        if (req.query.projectDescription !== undefined) {
            profile.projectDescription = String(req.query.projectDescription)
                .slice(0, 1000);
        }

        if (!exploreMode) {
            profile.tagAffinity = await loadTagAffinity(profile);
        }

        if (req.query.likedTopics !== undefined) {
            profile.likedTopics = parseList(req.query.likedTopics);
            profile.tagAffinity = Object.fromEntries(
                profile.likedTopics.map(topic => [topic.toLowerCase(), 1])
            );
        }

        // 5. Exclude items dismissed by this user.
        if (!exploreMode && profile.dismissedItems?.length) {
            filter._id = {
                $nin: profile.dismissedItems
            };
        }

        // 6. Explore lists the newest items; the personalized feed also
        // searches recent weeks for items matching the profile.
        // 7. Rank all candidates before deduplicating.
        const rankedItems = exploreMode
            ? await findItems(filter, candidateLimit)
            : rankItems(
                await findCandidates(filter, profile, candidateLimit),
                profile
            );

        // 8. Keep the highest-ranked representative from each cluster.
        // Items without a cluster are kept unless their normalized title
        // matches another item from the same source.
        const seenClusters = new Set();
        const seenSourceTitles = new Set();
        const uniqueItems = [];

        for (const item of rankedItems) {
            if (item.type === 'news' && item.clusterId) {
                const clusterId = String(item.clusterId);

                if (seenClusters.has(clusterId)) {
                    continue;
                }

                seenClusters.add(clusterId);
            } else if (item.type === 'news') {
                const normalizedTitle = (item.title || '')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, ' ')
                    .trim();

                const sourceTitleKey =
                    `${item.source || ''}::${normalizedTitle}`;

                if (seenSourceTitles.has(sourceTitleKey)) {
                    continue;
                }

                seenSourceTitles.add(sourceTitleKey);
            }

            uniqueItems.push(item);
        }

        const total = uniqueItems.length;
        const pageItems = uniqueItems.slice((page - 1) * limit, page * limit);

        // 9. Return the personalized, deduplicated feed.
        return res.status(200).json({
            count: pageItems.length,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            filters: {
                userId: req.auth?.profileId || null,
                type: req.query.type || 'all',
                topic: req.query.topic || null,
                limit
            },
            personalization: {
                enabled: !exploreMode,
                mode: exploreMode ? 'explore' : 'personalized',
                profileSource,
                interests: profile.interests || [],
                likedTopics: profile.likedTopics || []
            },
            items: await addStorySources(pageItems.map(toPublicItem))
        });
    } catch (error) {
        console.error('Failed to fetch items:', error.message);

        return res.status(500).json({
            error: 'Failed to retrieve items'
        });
    }
});

module.exports = router;
