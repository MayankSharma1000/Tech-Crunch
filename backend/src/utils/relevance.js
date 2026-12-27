const { phraseRegex } = require('./textMatch');

const AI_REGEX = phraseRegex([
    // General terms
    'ai', 'a.i.', 'artificial intelligence', 'agi', 'machine learning',
    'deep learning', 'language model', 'llm', 'generative', 'computer vision',
    'neural network', 'robot', 'robotics', 'chatbot', 'deepfake',
    'transformer model', 'text-to-image', 'image generation',
    'video generation', 'speech recognition', 'natural language processing',
    'reinforcement learning', 'multimodal', 'model training', 'vibe coding',
    'vibe coder', 'superintelligence',
    // Companies and products
    'openai', 'chatgpt', 'gpt', 'sora', 'codex', 'anthropic', 'claude',
    'deepmind', 'gemini', 'copilot', 'mistral', 'deepseek', 'hugging face',
    'perplexity', 'grok', 'xai'
]);

const isAiRelevant = (title, description) =>
    AI_REGEX.test(`${title} ${description}`);

module.exports = { isAiRelevant };
