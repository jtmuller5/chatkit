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

// Characters the transcriber sometimes hallucinates on noise (CJK, full-width forms).
const STRAY = /[぀-ヿ㐀-䶿一-鿿가-힯　-〿＀-￯]+/g;
export const cleanHeard = (text: string) => text.replace(STRAY, '').replace(/\s{2,}/g, ' ').trim();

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
            partial_interval_ms: o.partialMs ?? 700,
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
    // ends the session. If it does not answer within a few seconds, the listen ends anyway.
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
      setTimeout(() => end(), 4000);
    }
    return finish;
  };
}
