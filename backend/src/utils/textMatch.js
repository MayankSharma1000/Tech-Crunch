const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "models" -> "model", but leave words such as "robotics" and "analysis" alone.
const singularize = word =>
    word.length > 3 && /s$/.test(word) && !/(ss|us|is|ics)$/.test(word)
        ? word.slice(0, -1)
        : word;

// Regex source matching any phrase as whole words, so "rag" never matches
// "leverage". Hyphens and spaces are interchangeable; simple plurals match.
// The source is valid in both JavaScript and MongoDB (use the "i" flag).
const phrasePattern = phrases => {
    const alternatives = phrases
        .map(phrase => {
            const words = String(phrase)
                .toLowerCase()
                .split(/[\s-]+/)
                .filter(Boolean);

            if (!words.length) return null;

            words.push(singularize(words.pop()));
            return `${words.map(escapeRegex).join('[\\s-]+')}(?:s|es)?`;
        })
        .filter(Boolean);

    return alternatives.length
        ? `(?<![a-z0-9])(?:${alternatives.join('|')})(?![a-z0-9])`
        : null;
};

const phraseRegex = phrases => {
    const pattern = phrasePattern(phrases);
    return pattern ? new RegExp(pattern, 'i') : null;
};

module.exports = { escapeRegex, phrasePattern, phraseRegex, singularize };
