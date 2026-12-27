import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft, ArrowUpRight, Bookmark, BookmarkCheck, FileText, Link2, Sparkles
} from 'lucide-react';
import { api } from './api';

const HOUR = 3600000;
const COLORS = ['#e5484d', '#245fe8', '#8a3ffc', '#0f9d76', '#e08700'];
// The curve swings towards the card on either side of it. In percent.
const CURVE_Y = [28, 72];

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const duration = milliseconds => {
  const hours = Math.round(milliseconds / HOUR);
  if (hours < 1) return 'less than an hour';
  return hours < 36 ? plural(hours, 'hour') : plural(Math.round(hours / 24), 'day');
};

const timeLabel = (article, first) => {
  if (article === first) return 'First report';
  const gap = new Date(article.publishedAt) - new Date(first.publishedAt);
  return gap < HOUR / 2 ? 'Around the same time' : `${duration(gap)} later`;
};

const exactTime = value => new Date(value).toLocaleString(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
});

const curvePath = count => {
  const point = index => [index * 100 + 50, CURVE_Y[index % 2]];
  let path = `M0 50 C 20 50, 25 ${CURVE_Y[0]}, 50 ${CURVE_Y[0]}`;
  for (let index = 1; index < count; index++) {
    const [x, y] = point(index);
    path += ` C ${x - 50} ${CURVE_Y[(index - 1) % 2]}, ${x - 50} ${y}, ${x} ${y}`;
  }
  const last = CURVE_Y[(count - 1) % 2];
  return `${path} C ${count * 100 - 25} ${last}, ${count * 100 - 20} 50, ${count * 100} 50`;
};

function Timeline({ articles, details }) {
  const still = useReducedMotion();
  const [active, setActive] = useState(null);
  const count = articles.length;
  const appear = index => still ? {} : {
    initial: { opacity: 0, y: 18 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: 0.25 + index * 0.22, duration: 0.45 }
  };

  return <div className="timeline-scroll">
    <ol className="timeline" style={{ '--stops': count }}>
      <li className="timeline-curve" aria-hidden="true">
        <svg viewBox={`0 0 ${count * 100} 100`} preserveAspectRatio="none">
          <defs><linearGradient id="story-line" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={count * 100} y2="0">
            {articles.map((article, index) => <stop key={article._id} offset={(index + 0.5) / count} stopColor={COLORS[index % COLORS.length]} />)}
          </linearGradient></defs>
          <motion.path d={curvePath(count)} stroke="url(#story-line)" initial={still ? false : { clipPath: 'inset(-20% 100% -20% 0%)' }} animate={{ clipPath: 'inset(-20% 0% -20% 0%)' }} transition={{ duration: 0.4 + count * 0.25, ease: 'easeInOut' }} />
        </svg>
      </li>
      {articles.map((article, index) => <li
        key={article._id}
        className={`timeline-stop ${index % 2 ? 'is-below' : 'is-above'} ${active === index ? 'is-active' : ''} ${active !== null && active !== index ? 'is-quiet' : ''}`}
        style={{ '--stop': index + 1, '--stop-color': COLORS[index % COLORS.length], '--node-y': `${CURVE_Y[index % 2]}%` }}
        onMouseEnter={() => setActive(index)}
        onMouseLeave={() => setActive(null)}
        onFocus={() => setActive(index)}
        onBlur={() => setActive(null)}
      >
        <span className="timeline-node" aria-hidden="true" />
        <motion.div className="timeline-time" {...appear(index)}>
          <strong>{timeLabel(article, articles[0])}</strong>
          <time dateTime={article.publishedAt}>{exactTime(article.publishedAt)}</time>
        </motion.div>
        <motion.article className="timeline-card" {...appear(index)}>
          <span className="timeline-source">{article.source}</span>
          <h2>{article.title}</h2>
          {details[article.source] && articles.findIndex(({ source }) => source === article.source) === index
            ? <p><b>Adds:</b> {details[article.source]}</p>
            : article.summary && <p className="timeline-summary">{article.summary}</p>}
          <a href={article.url} target="_blank" rel="noreferrer">Read the article <ArrowUpRight size={15} /></a>
        </motion.article>
      </li>)}
    </ol>
  </div>;
}

export default function StoryPage({ id, onBack, onTopic, onNotify, savedIds, onSave, renderError, loading }) {
  const [story, setStory] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setStory(null);
    setError('');
    api.getStory(id, controller.signal)
      .then(setStory)
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [id, attempt]);

  const back = <button className="quiet-button story-back" onClick={onBack}><ArrowLeft size={16} /> Back</button>;
  if (error) return <div className="story-page">{back}{renderError(error, () => setAttempt(attempt + 1))}</div>;
  if (!story) return <div className="story-page">{back}{loading}</div>;

  const { articles, comparison, papers } = story;
  // Any saved article of the story counts, whichever card it was saved from.
  const savedArticle = articles.find(article => savedIds.includes(article._id));
  const span = new Date(articles.at(-1).publishedAt) - new Date(articles[0].publishedAt);
  const topics = [...new Set(articles.flatMap(article => article.topicTags || []))]
    .filter(topic => topic !== 'industry-news').slice(0, 6);
  const details = Object.fromEntries((comparison?.unique || []).map(({ source, detail }) => [source, detail]));
  const hidden = story.articleCount - articles.length;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      onNotify('Link copied.');
    } catch {
      onNotify('The link could not be copied. Copy it from the address bar instead.');
    }
  };

  return <div className="story-page">
    <div className="story-bar">{back}
      <div>
        <button className="button-secondary button-sm" onClick={copyLink}><Link2 size={15} /> Copy link</button>
        <button className={`button-secondary button-sm ${savedArticle ? 'button-selected' : ''}`} onClick={() => onSave(savedArticle || articles[0])}>{savedArticle ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}{savedArticle ? 'Saved' : 'Save story'}</button>
      </div>
    </div>
    <header className="story-heading">
      <h1>{story.title}</h1>
      <p>{story.sourceCount > 1
        ? `${plural(story.sourceCount, 'source')} covered this${span >= HOUR ? ` over ${duration(span)}` : ''}, shown in the order they reported it.`
        : `${plural(story.articleCount, 'article')} from one source.`}</p>
      {topics.length > 0 && <div className="story-topics">{topics.map(topic => <button key={topic} className="topic-pill" onClick={() => onTopic(topic)}>{topic}</button>)}</div>}
    </header>

    <Timeline articles={articles} details={details} />
    {hidden > 0 && <p className="story-more">And {plural(hidden, 'more article')}.</p>}

    {(comparison || papers.length > 0) && <div className="story-panels">
      {comparison && <section className="story-agreed">
        <h2>What the sources agree on</h2>
        <p>{comparison.agreed}</p>
        <small><Sparkles size={13} /> Compared by AI from the articles above. Check the originals for details.</small>
      </section>}
      {papers.length > 0 && <section className="story-research">
        <h2>Related research</h2>
        {papers.map(paper => <a key={paper._id} href={paper.url} target="_blank" rel="noreferrer"><FileText size={17} /><span>{paper.title}</span><ArrowUpRight size={15} /></a>)}
      </section>}
    </div>}
  </div>;
}
