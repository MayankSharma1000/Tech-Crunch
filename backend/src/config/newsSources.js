// aiOnly:   every article is about AI, so nothing is filtered out.
// topic:    a specialist source; every article is kept and tagged with it.
// anyTopic: a general source; kept when it matches any topic in the taxonomy.
// official: an organization's own blog, not a news outlet.
// Otherwise only AI-related articles are kept.
const newsSources = [
    {
        name: 'OpenAI News',
        official: true,
        url: 'https://openai.com/news/rss.xml',
        aiOnly: true
    },
    {
        name: 'Google DeepMind',
        official: true,
        url: 'https://deepmind.google/blog/rss.xml',
        aiOnly: true
    },
    {
        name: 'Microsoft Research',
        official: true,
        url: 'https://www.microsoft.com/en-us/research/feed/'
    },
    {
        name: 'NVIDIA Blog',
        official: true,
        url: 'https://blogs.nvidia.com/feed/'
    },
    {
        name: 'TechCrunch AI',
        url: 'https://techcrunch.com/category/artificial-intelligence/feed/'
    },
    {
        name: 'The Verge AI',
        url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml'
    },
    {
        name: 'MIT Technology Review AI',
        url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed/'
    },
    {
        name: 'Ars Technica AI',
        url: 'https://arstechnica.com/ai/feed/'
    },
    {
        name: 'BleepingComputer',
        url: 'https://www.bleepingcomputer.com/feed/',
        topic: 'cybersecurity'
    },
    {
        name: 'The Hacker News',
        url: 'https://feeds.feedburner.com/TheHackersNews',
        topic: 'cybersecurity'
    },
    {
        name: 'Dark Reading',
        url: 'https://www.darkreading.com/rss.xml',
        topic: 'cybersecurity'
    },
    {
        name: 'SecurityWeek',
        url: 'https://www.securityweek.com/feed/',
        topic: 'cybersecurity'
    },
    {
        name: 'Google Cloud Blog',
        official: true,
        url: 'https://cloudblog.withgoogle.com/rss/',
        topic: 'cloud computing'
    },
    {
        name: 'Cloudflare Blog',
        official: true,
        url: 'https://blog.cloudflare.com/rss/',
        topic: 'cloud computing'
    },
    {
        name: 'CNCF',
        official: true,
        url: 'https://www.cncf.io/feed/',
        topic: 'cloud computing'
    },
    {
        name: 'The New Stack',
        url: 'https://thenewstack.io/feed/',
        topic: 'software engineering'
    },
    {
        name: 'InfoQ',
        url: 'https://feed.infoq.com/',
        topic: 'software engineering'
    },
    {
        name: 'GitHub Blog',
        official: true,
        url: 'https://github.blog/feed/',
        topic: 'software engineering'
    },
    {
        name: 'The Register',
        url: 'https://www.theregister.com/headlines.atom',
        anyTopic: true
    },
    {
        name: 'The Decoder',
        url: 'https://the-decoder.com/feed/',
        aiOnly: true
    },
    {
        name: 'WIRED AI',
        url: 'https://www.wired.com/feed/tag/ai/latest/rss'
    },
    {
        name: 'Hugging Face',
        official: true,
        url: 'https://huggingface.co/blog/feed.xml',
        aiOnly: true
    },
    {
        name: 'Google Research',
        official: true,
        url: 'https://research.google/blog/rss/',
        aiOnly: true
    }
];

module.exports = newsSources;
