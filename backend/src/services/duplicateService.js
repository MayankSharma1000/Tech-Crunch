const Item = require('../models/Item');
const { canonicalizeUrl, getTitleKey } = require('../utils/dedupe');

const TITLE_WINDOW_MS = 7 * 86400000;
const FIELDS = 'source externalId rawText topicTags topicsExtracted summary clusterId';

// Returns the stored copy of this article to update, or the reason to skip it
// because another source already covers the identical article.
const findStoredArticle = async item => {
    const existing = await Item.findOne({
        source: item.source, externalId: item.externalId
    }).select(FIELDS);
    if (existing) return { existing };

    if (item.canonicalUrl) {
        const sameUrl = await Item.findOne({
            type: 'news', canonicalUrl: item.canonicalUrl
        }).select(FIELDS);

        if (sameUrl) {
            return sameUrl.source === item.source
                ? { existing: sameUrl }
                : { duplicate: 'url' };
        }
    }

    if (item.titleKey) {
        const published = item.publishedAt.getTime();
        const sameTitle = await Item.exists({
            type: 'news',
            titleKey: item.titleKey,
            publishedAt: {
                $gte: new Date(published - TITLE_WINDOW_MS),
                $lte: new Date(published + TITLE_WINDOW_MS)
            }
        });
        if (sameTitle) return { duplicate: 'title' };
    }

    return {};
};

// Articles stored before duplicate detection existed have no keys yet.
const backfillDuplicateKeys = async () => {
    const items = await Item.find({ type: 'news', canonicalUrl: { $exists: false } })
        .select('url title')
        .lean();

    if (items.length) {
        await Item.bulkWrite(items.map(item => ({
            updateOne: {
                filter: { _id: item._id },
                update: {
                    $set: {
                        canonicalUrl: canonicalizeUrl(item.url),
                        titleKey: getTitleKey(item.title)
                    }
                }
            }
        })));
    }

    return items.length;
};

module.exports = { findStoredArticle, backfillDuplicateKeys };
