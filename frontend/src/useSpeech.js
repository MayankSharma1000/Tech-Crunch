import { useCallback, useEffect, useRef, useState } from 'react';

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window
  ? window.speechSynthesis
  : null;

// Reads a list of short texts aloud with the browser's own voice. Pausing stops
// and later repeats the current text, because the browser's own pause does not
// work on every phone.
export default function useSpeech(script) {
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [failed, setFailed] = useState(false);
  // Events of a cancelled reading still arrive and must be ignored.
  const reading = useRef(0);
  // Chrome drops utterances that nothing refers to, along with their events.
  const current = useRef(null);

  const stop = useCallback(() => {
    reading.current++;
    synth?.cancel();
    setPlaying(false);
  }, []);

  const play = useCallback(from => {
    if (!synth) return;
    const id = ++reading.current;
    synth.cancel();
    setFailed(false);
    setPlaying(true);

    const speak = index => {
      if (id !== reading.current) return;
      if (index >= script.length) {
        setPlaying(false);
        setPosition(0);
        return;
      }
      setPosition(index);
      const utterance = new SpeechSynthesisUtterance(script[index].text);
      utterance.lang = 'en-US';
      utterance.onend = () => speak(index + 1);
      utterance.onerror = () => {
        if (id !== reading.current) return;
        setPlaying(false);
        setFailed(true);
      };
      current.current = utterance;
      synth.speak(utterance);
    };
    speak(from);
  }, [script]);

  // A changed script or a closed page must not keep talking.
  useEffect(() => {
    setPosition(0);
    return stop;
  }, [script, stop]);

  return { supported: Boolean(synth), playing, position, failed, play, stop, setPosition };
}
