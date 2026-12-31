import type {ChatServices, ListenEvents} from './types';

/**
 * A microphone: 16-bit mono PCM at 16 kHz, handed over in chunks as base64. `chatkit-mic`
 * is one (Android). `start` resolves once it records and rejects when it cannot (no
 * permission, no microphone).
 */
export type Microphone = {
  /** [failed] is told when the microphone stops by itself. May resolve to a stop for this
   * recording alone, which a listen uses instead of `stop`, so a listen that ends late
   * cannot stop a newer one. */
  start: (chunk: (base64: string) => void, failed?: (why: string) => void) => Promise<(() => void) | void>;
  /** Stops whatever is recording. A `start` that throws must leave nothing recording:
   * a listen does not call `stop` after a failed start. */
  stop: () => void;
};

export type RealtimeOptions = {
  /** The transcriber's realtime WebSocket (`ws://host:port/realtime`), which speaks the
   * OpenAI realtime transcription events. */
  url: string;
  mic: Microphone;
  /** How often a partial of the sentence under way comes back. */
  partialMs?: number;
  /** The pause that ends a sentence. The listen itself goes on until stopped. */
  pauseMs?: number;
  language?: string;
  /** The longest listen, in seconds, before it stops by itself. */
  maxSeconds?: number;
  /** Fix up each sentence before it is shown (a list of the speaker's own corrections). */
  fix?: (text: string) => string;
};

/** How long the last words are waited for once the mic is off. */
const FINISH_MS = 15000;

// Characters the transcriber sometimes hallucinates on noise (CJK, full-width forms).
const STRAY = /[぀-ヿ㐀-䶿一-鿿가-힯　-〿＀-￯]+/g;
export const cleanHeard = (text: string) => text.replace(STRAY, '').replace(/\s{2,}/g, ' ').trim();

const B64 = new Uint8Array(128);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => (B64[c.charCodeAt(0)] = i));

/**
 * How loud a chunk of base64 16-bit PCM is, 0 (a quiet room) to 1 (speaking up). Read from
 * one sample in twelve: eight characters are three samples, so every fourth eight starts
 * on one, and nothing is decoded whole.
 */
export function loudness(base64: string): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 3 < base64.length; i += 32) {
    const [a, b, c] = [B64[base64.charCodeAt(i) & 127], B64[base64.charCodeAt(i + 1) & 127], B64[base64.charCodeAt(i + 2) & 127]];
    const lo = (a << 2) | (b >> 4);
    const hi = ((b & 15) << 4) | (c >> 2);
    const v = (((hi << 8) | lo) << 16) >> 16;
    sum += v * v;
    n++;
  }
  if (!sum) return 0;
  // Decibels, as an ear hears it: -50 dB is a quiet room, -15 a raised voice.
  const db = 20 * Math.log10(Math.sqrt(sum / n) / 32768);
  return Math.min(1, Math.max(0, (db + 50) / 35));
}

/**
 * DICTATION THAT KEEPS GOING: the microphone streamed to a realtime transcriber, as a
 * `ChatServices.listen`. Unlike a voice command it does not end at the first pause:
 * every sentence is kept as it lands, and it listens until stopped (or [maxSeconds]).
 * Audio recorded while the socket opens is held and sent the moment it does, so the first
 * word is not lost.
 */
export function realtimeListen(o: RealtimeOptions): NonNullable<ChatServices['listen']> {
  return async (heard: ListenEvents) => {
    const fix = (s: string) => (o.fix ? o.fix(cleanHeard(s)) : cleanHeard(s));
    let over = false;
    let open = false;
    const early: string[] = [];
    let limit: ReturnType<typeof setTimeout> | undefined;
    // This listen's own stop for the microphone, once it is open; used once.
    let micOff: (() => void) | null = null;
    const stopMic = () => {
      const off = micOff;
      micOff = null;
      off?.();
    };
    const ws = new WebSocket(o.url);

    const end = (error?: string) => {
      if (over) return;
      over = true;
      if (limit) clearTimeout(limit);
      stopMic();
      try {
        ws.close();
      } catch {
        // already closed
      }
      heard.ended(error);
    };

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            partial_interval_ms: o.partialMs ?? 400,
            final_transcript: false,
            input_audio_transcription: {language: o.language ?? 'English'},
            turn_detection: {type: 'server_vad', silence_duration_ms: o.pauseMs ?? 900},
          },
        }),
      );
      open = true;
      for (const m of early.splice(0)) ws.send(m);
    };
    ws.onmessage = e => {
      let ev: {type?: string; text?: string; message?: string; error?: {message?: string}};
      try {
        ev = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (ev.type === 'conversation.item.input_audio_transcription.text') {
        if (!over) heard.partial(fix(ev.text ?? ''));
      } else if (ev.type === 'conversation.item.input_audio_transcription.completed') {
        // An empty final still ends the sentence.
        heard.final(fix(ev.text ?? ''));
      } else if (ev.type === 'session.finished') {
        end();
      } else if (ev.type === 'error') {
        end(ev.error?.message ?? ev.message ?? 'The transcriber failed');
      }
    };
    ws.onerror = () => end(open ? 'Lost the transcriber' : 'Could not reach the transcriber');
    ws.onclose = () => end();

    let off: (() => void) | void;
    try {
      off = await o.mic.start(b64 => {
        if (over) return;
        heard.level?.(loudness(b64));
        const m = `{"type":"input_audio_buffer.append","audio":"${b64}"}`;
        if (open) ws.send(m);
        else if (early.length < 100) early.push(m);
      }, why => end(why));
    } catch (e) {
      over = true;
      try {
        ws.close();
      } catch {
        // never opened
      }
      throw e;
    }
    micOff = off ?? (() => o.mic.stop());
    // The socket failed while the microphone was opening: it is stopped again at once.
    if (over) {
      stopMic();
      return () => {};
    }
    limit = setTimeout(() => finish(), (o.maxSeconds ?? 600) * 1000);

    // Stopping keeps what was said: the transcriber finishes the sentence under way, then
    // ends the session. If it never answers, the listen ends anyway (4 s was too short for a
    // busy transcriber, and lost the last words: 2026-12-31).
    let finishing = false;
    function finish() {
      stopMic();
      if (over || finishing) return;
      if (!open) return end();
      finishing = true;
      try {
        ws.send('{"type":"session.finish"}');
      } catch {
        return end();
      }
      setTimeout(() => end(), FINISH_MS);
    }
    return finish;
  };
}
