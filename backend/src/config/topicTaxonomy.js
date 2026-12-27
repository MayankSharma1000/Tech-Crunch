const { phrasePattern, phraseRegex } = require('../utils/textMatch');

// Maps the topics users can follow to arXiv categories and to the wording
// that papers and articles actually use. Keys are lowercase topic names.
const TOPIC_TAXONOMY = {
    'artificial intelligence': { categories: ['cs.AI'], aliases: [] },
    'machine learning': { categories: ['cs.LG', 'stat.ML'], aliases: [] },
    'ai agents': {
        categories: ['cs.MA'],
        aliases: ['agentic', 'llm agent', 'language agent', 'autonomous agent', 'coding agent']
    },
    'language models': { categories: ['cs.CL'], aliases: ['llm', 'slm'] },
    'computer vision': {
        categories: ['cs.CV'],
        aliases: ['object detection', 'image segmentation', 'image recognition']
    },
    'robotics': { categories: ['cs.RO'], aliases: ['robot', 'robotic', 'humanoid'] },
    'ai safety': {
        categories: [],
        aliases: [
            'ai alignment', 'model alignment', 'safety alignment', 'jailbreak',
            'red teaming', 'prompt injection', 'guardrail', 'ai risk', 'ai governance'
        ]
    },
    'natural language processing': { categories: ['cs.CL'], aliases: ['nlp'] },
    'generative ai': {
        categories: [],
        aliases: [
            'genai', 'generative model', 'diffusion model', 'text-to-image',
            'text-to-video', 'image generation', 'video generation'
        ]
    },
    'data science': {
        categories: [],
        aliases: ['data mining', 'data analysis', 'tabular data', 'time series']
    },
    'multi-agent systems': { categories: ['cs.MA'], aliases: ['multi-agent'] },
    'rag': {
        categories: [],
        aliases: ['retrieval-augmented generation', 'retrieval-augmented']
    },
    'cybersecurity': {
        categories: ['cs.CR'],
        aliases: [
            'cyberattack', 'malware', 'ransomware', 'phishing', 'botnet',
            'zero-day', 'data breach', 'vulnerability', 'vulnerabilities',
            'exploit', 'hacker', 'infostealer', 'backdoor'
        ]
    },
    'cloud computing': {
        categories: ['cs.DC'],
        aliases: [
            'cloud-native', 'cloud service', 'cloud infrastructure', 'kubernetes',
            'serverless', 'data center', 'datacenter', 'aws', 'azure', 'google cloud'
        ]
    },
    'software engineering': {
        categories: ['cs.SE'],
        aliases: [
            'software development', 'developer', 'programming', 'open source',
            'devops', 'compiler', 'code review', 'vibe coding'
        ]
    }
};

const getTopic = topic => {
    const name = String(topic || '').toLowerCase().trim();
    const entry = TOPIC_TAXONOMY[name];

    return {
        name,
        categories: entry?.categories || [],
        phrases: [name, ...(entry?.aliases || [])].filter(Boolean)
    };
};

const matchers = Object.keys(TOPIC_TAXONOMY).map(name => ({
    name,
    title: phraseRegex(getTopic(name).phrases),
    body: new RegExp(phrasePattern(getTopic(name).phrases), 'gi')
}));

// Tags an article without calling an AI service. A single mention in the body
// is not enough; the topic must be in the title or come up repeatedly.
const inferTopics = (title, text = '') => {
    const opening = text.slice(0, 3000);

    return matchers
        .filter(({ title: inTitle, body }) =>
            inTitle.test(title) || (opening.match(body) || []).length >= 2
        )
        .map(({ name }) => name);
};

module.exports = {
    inferTopics, TOPIC_TAXONOMY, getTopic };
