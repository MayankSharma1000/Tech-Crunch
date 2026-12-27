import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Layers3, Pause, Play } from 'lucide-react';
import { buildScript, greeting, idOf, leadOf, minutesToRead } from './briefingContent';
import useSpeech from './useSpeech';

// Two colours per story: the wave blends from the first into the second.
const COLORS = [
  [[43, 124, 255], [255, 93, 158]], [[122, 76, 255], [64, 200, 255]],
  [[20, 184, 140], [80, 130, 255]], [[255, 140, 60], [214, 70, 220]],
  [[70, 110, 255], [30, 210, 190]]
];
const LINES = 30;

function Wave({ index, lively, paused }) {
  const canvasRef = useRef(null);
  const target = useRef({});
  const still = useReducedMotion();
  target.current = { index, lively };

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    const state = { colors: COLORS[target.current.index % COLORS.length].map(color => [...color]), energy: 0, shift: target.current.index, time: 0 };
    let frame = 0;
    let last = 0;
    let onScreen = true;

    const draw = now => {
      const elapsed = Math.min(50, now - last);
      last = now;
      const { index: story, lively: speaking } = target.current;
      const ease = still ? 1 : 0.045;
      COLORS[story % COLORS.length].forEach((color, side) => color.forEach((value, channel) => {
        state.colors[side][channel] += (value - state.colors[side][channel]) * ease;
      }));
      state.energy += ((speaking ? 1 : 0) - state.energy) * ease;
      state.shift += (story - state.shift) * ease;
      state.time += still ? 0 : elapsed * (0.00022 + state.energy * 0.0004);

      const { width, height } = canvas;
      context.clearRect(0, 0, width, height);
      const gradient = context.createLinearGradient(0, 0, width, 0);
      state.colors.forEach((color, side) => gradient.addColorStop(side, `rgb(${color.map(Math.round).join()})`));
      context.strokeStyle = gradient;

      for (let line = 0; line < LINES; line++) {
        const spread = line / (LINES - 1) - 0.5;
        context.globalAlpha = 0.2 + 0.6 * Math.cos(spread * Math.PI);
        context.lineWidth = (1 + (line % 3) * 0.4) * (width / canvas.clientWidth || 1);
        context.beginPath();
        for (let step = 0; step <= 48; step++) {
          const x = step / 48;
          const twist = Math.sin(x * 4.2 + state.time * 1.3 + state.shift * 1.1);
          const swell = Math.sin(x * 5.4 - state.time * 2 + state.shift * 1.7) * (0.13 + state.energy * 0.03);
          const y = 0.52 + swell + spread * twist * (0.5 + state.energy * 0.14);
          if (step) context.lineTo(x * width, y * height);
          else context.moveTo(0, y * height);
        }
        context.stroke();
      }
      if (!still) schedule();
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      if (onScreen) frame = requestAnimationFrame(draw);
    };

    const fit = new ResizeObserver(() => {
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      schedule();
    });
    // Nothing is drawn while scrolled away.
    const watch = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      last = performance.now();
      schedule();
    });
    fit.observe(canvas);
    watch.observe(canvas);
    return () => { cancelAnimationFrame(frame); fit.disconnect(); watch.disconnect(); };
    // Without motion, each story is drawn once.
  }, [still, still && index, paused]);

  return <canvas ref={canvasRef} className="briefing-wave" aria-hidden="true" />;
}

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

  return <section className="briefing" aria-label="Today's briefing">
    <Wave index={index} lively={playing} paused={hidden} />
    <div className="briefing-shade" />

    <div className="briefing-steps">
      {items.map((entry, step) => <button key={idOf(entry)} aria-label={`Story ${step + 1}: ${entry.title}`} aria-current={step === index ? 'true' : undefined} onClick={() => goTo(step)}><span className={step <= index ? 'is-filled' : ''} /></button>)}
    </div>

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
      <p className="briefing-greeting">{greeting()}{name ? `, ${name}` : ''}. Story {index + 1} of {items.length}</p>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={idOf(item)} aria-live={playing ? 'off' : 'polite'} initial={still ? false : { opacity: 0, y: 26 }} animate={{ opacity: 1, y: 0 }} exit={still ? undefined : { opacity: 0, y: -18 }} transition={{ duration: 0.32, ease: 'easeOut' }}>
          <span className="briefing-kind">{kindOf(item)}</span>
          <h1 className={item.title.length > 85 ? 'is-long' : ''}>{item.title}</h1>
          <p className="briefing-lead">{leadOf(item) || 'Open the original for the full story.'}</p>
        </motion.div>
      </AnimatePresence>
      <div className="briefing-actions">
        {hasTimeline
          ? <button className="briefing-enter" onClick={() => open(onOpenStory)}><Layers3 size={18} /> See how it unfolded <ArrowRight size={18} /></button>
          : <button className="briefing-enter" onClick={() => open(onOpen)}>{item.type === 'paper' ? 'Read the paper' : 'Read the story'} <ArrowUpRight size={18} /></button>}
        <button className="briefing-save" aria-pressed={saved} onClick={() => onSave(item)}>{saved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}{saved ? 'Saved' : 'Save'}</button>
      </div>
    </motion.div>

    <div className="briefing-player">
      {supported && <>
        <button className="briefing-play" aria-label={playing ? 'Pause the briefing' : 'Listen to the briefing'} onClick={() => playing ? stop() : play(position)}>{playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}</button>
        <div className="briefing-track">
          <strong>{failed ? 'The voice stopped. Press play to try again.' : playing ? 'Reading your briefing' : "Listen to today's briefing"}</strong>
          <div className="briefing-progress"><span style={{ transform: `scaleX(${position / (script.length - 1)})` }} /></div>
        </div>
        <span className="briefing-minutes">{minutesToRead(script)} min</span>
      </>}
      <div className="briefing-arrows">
        <button aria-label="Previous story" onClick={() => goTo(index - 1)}><ChevronLeft size={20} /></button>
        <button aria-label="Next story" onClick={() => goTo(index + 1)}><ChevronRight size={20} /></button>
      </div>
    </div>

    <div className="briefing-list">
      {items.map((entry, step) => <button key={idOf(entry)} aria-current={step === index ? 'true' : undefined} style={{ '--from': COLORS[step % COLORS.length][0].join(), '--to': COLORS[step % COLORS.length][1].join() }} onClick={() => goTo(step)}>
        <i aria-hidden="true">{step + 1}</i>
        <span><small>{kindOf(entry)}</small>{entry.title}</span>
      </button>)}
    </div>
  </section>;
}
