const Item = require('../models/Item');

const MAX_ARTICLES = 10;

// Lists every stored article about the same story, so a card can link to all
// of its sources. One query covers the whole page of items.
const addStorySources = async items => {
    const clusterIds = items
        .filter(item => item.type === 'news' && item.clusterId)
        .map(item => item.clusterId);
    if (!clusterIds.length) return items;

    const articles = await Item.find({
        type: 'news', clusterId: { $in: clusterIds }
    })
        .sort({ publishedAt: 1 })
        .select('title source url publishedAt clusterId')
        .lean();

    const stories = new Map();
    for (const article of articles) {
        const id = String(article.clusterId);
        if (!stories.has(id)) stories.set(id, []);
        stories.get(id).push(article);
    }

    return items.map(item => {
        const story = item.type === 'news' && stories.get(String(item.clusterId));
        if (!story) return item;

        return {
            ...item,
            sourceCount: new Set(story.map(article => article.source)).size,
            articleCount: story.length,
            sources: story.slice(0, MAX_ARTICLES).map(article => ({
                name: article.source,
                title: article.title,
                url: article.url,
                publishedAt: article.publishedAt
            }))
        };
    });
};

module.exports = { addStorySources };
