import {useEffect, useRef, useState} from 'react';
import {AppState} from 'react-native';

import {useKit} from './theme';

/** Two sentences joined the way they are spoken: with a space, unless one is empty. */
export const join = (a: string, b: string) => (!a ? b : !b ? a : /\s$/.test(a) ? a + b : `${a} ${b}`);

export type Phase = 'idle' | 'starting' | 'on' | 'finishing';
type Listen = {stop: (() => void) | null; send: boolean; heard: string; partial: string; timer?: ReturnType<typeof setTimeout>};

/** Send waits this long for the last words, then goes with what is on screen. */
const SEND_WAIT_MS = 1500;

/**
 * The composer's dictation, one listen at a time: idle, starting (the permission and the
 * connection), on, then finishing (the transcriber sends the last words after the mic is
 * off). What is heard is TENTATIVE: [words] is only shown, and the box's own text is not
 * touched until the listen ends.
 *
 * - `stop`: the last words are waited for, then all of it goes into the box.
 * - `send`: the same, but it is sent. A transcriber that is slow holds it up by
 *   `SEND_WAIT_MS` at most; one that failed leaves the words in the box, with why.
 * - `cancel`: the words are thrown away, at any point, and the box is as it was.
 *
 * Leaving the page, or the app going to the background, keeps the words as `stop` does:
 * only X loses them.
 */
export function useDictation(value: string, onChange: (text: string) => void, onSend: (text?: string) => void) {
  const {services} = useKit();
  const listen = services.listen;
  const [phase, setPhase] = useState<Phase>('idle');
  const [words, setWords] = useState('');
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Listen | null>(null);
  const latest = useRef({value, onChange, onSend});
  latest.current = {value, onChange, onSend};
  /** Told how loud it is, by the waveform while it is shown: no render of the composer. */
  const onLevel = useRef<((loud: number) => void) | null>(null);

  /** The listen is over and hears no more; its words are handed back. */
  const close = (l: Listen) => {
    current.current = null;
    if (l.timer) clearTimeout(l.timer);
    return join(l.heard, l.partial);
  };
  const keep = (said: string) => said && latest.current.onChange(join(latest.current.value, said));
  const settle = (l: Listen, why?: string) => {
    const said = close(l);
    setPhase('idle');
    setWords('');
    if (why) setError(why);
    if (l.send && !why) latest.current.onSend(join(latest.current.value, said));
    else keep(said);
  };

  useEffect(
    () => () => {
      const l = current.current;
      if (!l) return;
      keep(close(l));
      l.stop?.();
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const finish = (l: Listen, send: boolean) => {
    if (send && !l.send) {
      l.send = true;
      l.timer = setTimeout(() => {
        if (current.current !== l) return;
        settle(l);
        l.stop?.();
      }, SEND_WAIT_MS);
    }
    setPhase('finishing');
    l.stop?.();
  };

  // Android gives a backgrounded app silence, not the microphone.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active' && current.current?.stop) finish(current.current, false);
    });
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    if (!listen || current.current) return;
    const mine: Listen = {stop: null, send: false, heard: '', partial: ''};
    current.current = mine;
    setError(null);
    setWords('');
    setPhase('starting');
    const here = () => current.current === mine;
    const show = () => setWords(join(mine.heard, mine.partial));
    try {
      const stop = await listen({
        partial: text => {
          if (!here()) return;
          mine.partial = text;
          show();
        },
        final: text => {
          if (!here()) return;
          mine.heard = join(mine.heard, text);
          mine.partial = '';
          show();
        },
        ended: why => here() && settle(mine, why),
        level: loud => here() && onLevel.current?.(loud),
      });
      // Cancelled, or sent, while it opened.
      if (!here()) return stop();
      mine.stop = stop;
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') return finish(mine, false);
      setPhase('on');
    } catch (e) {
      if (here()) settle(mine, e instanceof Error ? e.message : String(e));
    }
  };

  const cancel = () => {
    const l = current.current;
    if (!l) return;
    close(l);
    setPhase('idle');
    setWords('');
    l.stop?.();
  };

  // Before the mic is open there is nothing to wait for: the listen is dropped where it is.
  const end = (send: boolean) => {
    const l = current.current;
    if (!l) return;
    if (l.stop) return finish(l, send);
    l.send = send;
    settle(l);
  };

  return {can: !!listen, phase, error, words, start, cancel, stop: () => end(false), send: () => end(true), onLevel};
}

export type Dictation = ReturnType<typeof useDictation>;
