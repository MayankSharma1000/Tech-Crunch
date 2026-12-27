import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Layers3, Pause, Play } from 'lucide-react';
import { buildScript, greeting, idOf, leadOf, minutesToRead } from './briefingContent';
import useSpeech from './useSpeech';

const kindOf = item => item.type === 'paper'
  ? 'Research paper'
  : item.sourceCount > 1 ? `${item.sourceCount} sources` : item.source;

export default function Briefing({ items, name, hidden, savedIds, onSave, onOpen, onOpenStory }) {
  const [selected, setSelected] = useState(null);
  const still = useReducedMotion();
  // Refreshing the feed must not restart the reading of the same stories.
  const key = items.map(idOf).join();
  const script = useMemo(() => buildScript(items, name), [key, name]);
  const { supported, playing, position, failed, play, stop, setPosition } = useSpeech(script);

  useEffect(() => { if (hidden) stop(); }, [hidden, stop]);

  const index = Math.max(0, items.findIndex(item => idOf(item) === selected));
  // The page follows the voice.
  useEffect(() => {
    if (playing) setSelected(idOf(items[script[position].story]));
  }, [playing, position]);

  const item = items[index];
  const saved = savedIds.includes(idOf(item));
  const hasTimeline = item.type === 'news' && item.clusterId && item.articleCount > 1;

  const goTo = next => {
    const story = (next + items.length) % items.length;
    const start = script.findIndex(part => part.story === story);
    setSelected(idOf(items[story]));
    if (playing) play(start);
    else setPosition(start);
  };
  const open = action => { stop(); action(item); };

  return <section className="briefing" aria-label="Today's top stories">
    <header className="briefing-head">
      <div>
        <h1>{greeting()}{name ? `, ${name}` : ''}</h1>
        <p>{failed ? 'The voice stopped. Press Listen to try again.' : `Your top ${items.length} for today`}</p>
      </div>
      {supported && <button className="button-secondary button-sm" onClick={() => playing ? stop() : play(position)}>{playing ? <Pause size={15} /> : <Play size={15} />}{playing ? 'Pause' : `Listen, ${minutesToRead(script)} min`}</button>}
      <div className="briefing-arrows">
        <button aria-label="Previous story" onClick={() => goTo(index - 1)}><ChevronLeft size={18} /></button>
        <span>{index + 1}/{items.length}</span>
        <button aria-label="Next story" onClick={() => goTo(index + 1)}><ChevronRight size={18} /></button>
      </div>
    </header>

    <motion.div
      className="briefing-story"
      drag={still ? false : 'x'}
      dragDirectionLock
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.18}
      onDragEnd={(_, { offset, velocity }) => {
        if (Math.abs(offset.x) > 70 || Math.abs(velocity.x) > 500) goTo(index + (offset.x < 0 ? 1 : -1));
      }}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={idOf(item)} aria-live={playing ? 'off' : 'polite'} initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={still ? undefined : { opacity: 0 }} transition={{ duration: 0.15 }}>
          <span className="briefing-kind">{kindOf(item)}</span>
          <h2>{item.title}</h2>
          <p className="briefing-lead">{leadOf(item) || 'Open the original for the full story.'}</p>
        </motion.div>
      </AnimatePresence>
      <div className="briefing-actions">
        {hasTimeline
          ? <button className="button-primary button-sm" onClick={() => open(onOpenStory)}><Layers3 size={15} /> See timeline</button>
          : <button className="button-primary button-sm" onClick={() => open(onOpen)}>{item.type === 'paper' ? 'Read paper' : 'Read story'} <ArrowUpRight size={15} /></button>}
        <button className={`button-secondary button-sm ${saved ? 'button-selected' : ''}`} aria-pressed={saved} onClick={() => onSave(item)}>{saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}{saved ? 'Saved' : 'Save'}</button>
      </div>
    </motion.div>

    <ol className="briefing-list">
      {items.map((entry, step) => <li key={idOf(entry)}><button aria-current={step === index ? 'true' : undefined} onClick={() => goTo(step)}><b>{step + 1}</b><span>{entry.title}</span></button></li>)}
    </ol>
  </section>;
}
