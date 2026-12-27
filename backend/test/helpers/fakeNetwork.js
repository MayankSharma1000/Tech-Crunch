// Preloaded into the ingestion job by tests: fakes every outside service.
const realSetTimeout = global.setTimeout;
// Shorten retry and politeness delays only.
global.setTimeout = (callback, delay, ...args) => realSetTimeout(
    callback, delay >= 500 && delay <= 6000 ? 5 : delay, ...args
);

global.fetch = async target => {
    const url = String(target);
    if (process.env.FAKE_NETWORK === 'down') throw new Error('network down');
    if (url.includes('arxiv.org')) {
        return new Response(
            `<feed><entry><id>http://arxiv.org/abs/2612.00001v1</id><title>Paper</title>` +
            `<summary>Abstract</summary><published>${new Date().toISOString()}</published>` +
            `<category term="cs.AI"/></entry></feed>`
        );
    }
    if (url === 'https://openai.com/news/rss.xml') {
        return new Response(
            `<rss><channel><item><title>News</title><link>https://openai.com/a</link>` +
            `<description>${'word '.repeat(50)}</description>` +
            `<pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`
        );
    }
    if (url.includes('openrouter')) {
        return new Response(JSON.stringify({
            choices: [{ message: { content: '["one", "two", "three"]' } }]
        }));
    }
    return new Response('<rss><channel></channel></rss>');
};
