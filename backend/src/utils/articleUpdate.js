const countWords = text =>
    (text || '').trim().split(/\s+/).filter(Boolean).length;

const GROWTH_FOR_NEW_SUMMARY = 1.2;

// Decide what to store when a known article is fetched again. A shorter copy
// (for example after a failed page fetch) must never replace fuller text, and
// small edits must not throw away an existing summary.
const resolveArticleText = (existing, incomingText = '') => {
    const existingText = existing?.rawText || '';
    const existingWords = countWords(existingText);
    const incomingWords = countWords(incomingText);

    if (existingWords > incomingWords) {
        return { rawText: existingText, materiallyChanged: false };
    }

    return {
        rawText: incomingText,
        materiallyChanged:
            incomingWords > existingWords * GROWTH_FOR_NEW_SUMMARY
    };
};

module.exports = { countWords, resolveArticleText };
