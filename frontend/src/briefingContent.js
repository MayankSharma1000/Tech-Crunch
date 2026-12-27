const SIZE = 5;
const DAY = 86400000;

const idOf = item => String(item._id || item.id);

// The feed is already ordered for the reader. Widely covered recent stories go
// first, and one paper is always included when there is one.
export const pickBriefing = (stories, papers) => {
  const isFresh = item => Date.now() - new Date(item.publishedAt) < 4 * DAY;
  const covered = stories.slice(0, 25)
    .filter(item => item.sourceCount > 1 && isFresh(item))
    .sort((a, b) => b.sourceCount - a.sourceCount)
    .slice(0, 2);
  const others = stories.filter(item => !covered.includes(item));
  const news = [...covered, ...others];
  const paperCount = Math.min(papers.length, Math.max(1, SIZE - news.length));
  const picked = news.slice(0, SIZE - paperCount);
  picked.splice(2, 0, ...papers.slice(0, paperCount));
  return picked;
};

// Abstracts contain LaTeX such as $\\alpha$. Dollar amounts stay as they are.
const plain = text => String(text || '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/\$([^$\d\s][^$]*)\$/g, '$1')
  .replace(/[\\{}]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

const sentences = text => plain(text).split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/).filter(Boolean);

// The opening sentences, cut at a word when they run long.
export const leadOf = (item, limit = 230) => {
  let lead = '';
  for (const sentence of sentences(item.summary || item.abstract)) {
    if (lead && lead.length + sentence.length > limit) break;
    lead += `${lead ? ' ' : ''}${sentence}`;
  }
  if (lead.length <= limit) return lead;
  return `${lead.slice(0, limit).replace(/\s+\S*$/, '').replace(/[,;:.]$/, '')}…`;
};

export const greeting = (hour = new Date().getHours()) =>
  hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

// Short pieces: some browsers silently stop reading a long text halfway.
export const buildScript = (items, name) => {
  const script = items.flatMap((item, story) => {
    const intro = story === 0
      ? `${greeting()}${name ? `, ${name}` : ''}. Here is your briefing.`
      : story === items.length - 1 ? 'And finally.' : 'Next.';
    const kind = item.type === 'paper' ? 'A new research paper: ' : '';
    const coverage = item.sourceCount > 1 ? [`${item.sourceCount} sources are covering this.`] : [];
    return [intro, `${kind}${plain(item.title)}.`, ...sentences(leadOf(item, 420).replace(/…$/, '.')), ...coverage]
      .map(text => ({ story, text }));
  });
  return [...script, { story: items.length - 1, text: 'That was your briefing.' }];
};

export const minutesToRead = script => Math.max(1, Math.round(
  script.reduce((words, { text }) => words + text.split(' ').length, 0) / 155
));

export { idOf };
