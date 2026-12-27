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

module.exports = { TOPIC_TAXONOMY, getTopic };
