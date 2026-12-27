import {useCallback, useEffect, useRef, useState} from 'react';

import {loadModelRows, modelsFromRows} from './modelList';
import type {Attachment, ChatMessage, ChatModel} from './types';

/**
 * THE LLM GATEWAY (`~/projects/gateway`): the list of models, and a reply streamed from
 * any of them. `GET /models`, `POST /v1/chat/completions` with the app named in `X-App`.
 */
export type GatewayEvent =
  | {type: 'delta'; text: string}
  /** The text so far led into a tool call and is not part of the reply. */
  | {type: 'reset'}
  | {type: 'step'; value: unknown}
  | {type: 'final'; text: string}
  | {type: 'error'; message: string};

/** A piece of a message, as OpenAI's API has them: words, a picture, or a file. */
export type GatewayPart =
  | {type: 'text'; text: string}
  | {type: 'image_url'; image_url: {url: string}}
  | {type: 'file'; file: {filename: string; file_data: string}};

export type GatewayMessage = {role: 'system' | 'user' | 'assistant'; content: string | GatewayPart[]};

/** Reads an attachment as a `data:` URL. */
export type AttachmentReader = (a: Attachment) => Promise<string>;

/**
 * An attachment's bytes as a `data:` URL, with what React Native has (no native module):
 * an XMLHttpRequest for the uri as a blob (file:// and content:// both work), then a
 * FileReader. An app that has its own way in passes it to `useGatewayChat` as `read`.
 */
export const readAttachment: AttachmentReader = a =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.responseType = 'blob';
    xhr.onload = () => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const url = String(reader.result ?? '');
        // Some readers give the blob's type as application/octet-stream: say what it is.
        resolve(a.mime && url.startsWith('data:application/octet-stream') ? url.replace('application/octet-stream', a.mime) : url);
      };
      reader.onerror = () => reject(new Error(`Couldn't read ${a.name}`));
      reader.readAsDataURL(xhr.response);
    };
    xhr.onerror = () => reject(new Error(`Couldn't read ${a.name}`));
    xhr.open('GET', a.uri);
    xhr.send();
  });

/**
 * A message's words and attachments as the gateway takes them: pictures as `image_url`
 * parts, anything else as `file` parts. The gateway hands them on: a CLI model (Claude
 * on the plan) reads them from a folder of the turn's own, a model server gets the
 * pictures and text files inlined. With nothing attached it is just the words.
 */
export async function messageContent(text: string, attachments: Attachment[] = [],
                                     read: AttachmentReader = readAttachment): Promise<string | GatewayPart[]> {
  if (!attachments.length) return text;
  const parts: GatewayPart[] = [{type: 'text', text: text || '(see the attached)'}];
  for (const a of attachments) {
    const url = await read(a);
    if (a.kind === 'image') parts.push({type: 'image_url', image_url: {url}});
    else parts.push({type: 'file', file: {filename: a.name, file_data: url}});
  }
  return parts;
}

/** The events in one piece of the stream. `rest` is the unfinished line to keep. */
export function parseStream(buffer: string): {events: GatewayEvent[]; rest: string} {
  const lines = buffer.split('\n');
  const rest = lines.pop() ?? '';
  const events: GatewayEvent[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    let chunk: any;
    try {
      chunk = JSON.parse(data);
    } catch {
      continue;
    }
    if (chunk.error) {
      events.push({type: 'error', message: String(chunk.error.message ?? 'The model failed.')});
      continue;
    }
    const note = chunk.gateway ?? {};
    if (note.reset) events.push({type: 'reset'});
    if ('step' in note) events.push({type: 'step', value: note.step});
    const text = chunk.choices?.[0]?.delta?.content;
    if (text) events.push({type: 'delta', text});
    if (typeof note.final === 'string') events.push({type: 'final', text: note.final});
  }
  return {events, rest};
}

export function gateway(baseUrl: string, app: string) {
  const base = baseUrl.replace(/\/+$/, '');
  return {
    /** The gateway's list as the picker shows it (modelList.ts: one list for every app). */
    async models(): Promise<ChatModel[]> {
      return modelsFromRows(await loadModelRows(base));
    },

    /**
     * Ask a model and hear the reply as it comes. React Native's fetch cannot read a
     * body as it streams, so this is an XMLHttpRequest read on every progress event.
     * `stop()` ends it; `done` resolves either way and never rejects.
     */
    chat(body: {model: string; messages: GatewayMessage[]; [more: string]: unknown}, on: (ev: GatewayEvent) => void) {
      const xhr = new XMLHttpRequest();
      let seen = 0;
      let rest = '';
      let failed = false;
      const read = () => {
        const parsed = parseStream(rest + xhr.responseText.slice(seen));
        seen = xhr.responseText.length;
        rest = parsed.rest;
        for (const ev of parsed.events) {
          if (ev.type === 'error') failed = true;
          on(ev);
        }
      };
      const done = new Promise<void>(resolve => {
        xhr.onprogress = () => xhr.status === 200 && read();
        xhr.onload = () => {
          if (xhr.status === 200) {
            rest += '\n';
            read();
          } else if (!failed) {
            let message = `The gateway answered ${xhr.status}`;
            try {
              message = JSON.parse(xhr.responseText).error.message;
            } catch {}
            on({type: 'error', message});
          }
          resolve();
        };
        xhr.onerror = () => {
          on({type: 'error', message: 'The gateway did not answer.'});
          resolve();
        };
        xhr.onabort = () => resolve();
      });
      xhr.open('POST', `${base}/v1/chat/completions`);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.setRequestHeader('X-App', app);
      xhr.send(JSON.stringify({...body, stream: true}));
      return {stop: () => xhr.abort(), done};
    },
  };
}

/**
 * A CONVERSATION WITH ANY MODEL, kept on this screen: for an app that just wants to talk
 * to a model, with no server of its own in between. Gives what `ChatView` takes.
 */
let sends = 0;

export function useGatewayChat({baseUrl, app, model, system, read = readAttachment}: {
  baseUrl: string;
  app: string;
  model: string;
  system?: string;
  /** How an attachment's bytes are read (default: `readAttachment`). */
  read?: AttachmentReader;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<ChatModel[]>([]);
  const runs = useRef(new Set<{stop: () => void; done: Promise<unknown>}>());
  const log = useRef<ChatMessage[]>([]);
  // What each of my messages was sent as, pictures and files included, so a later turn
  // sends the same conversation without reading them again.
  const sent = useRef(new Map<string, string | GatewayPart[]>());

  useEffect(() => {
    let live = true;
    gateway(baseUrl, app)
      .models()
      .then(m => live && setModels(m))
      .catch(() => {});
    return () => {
      live = false;
      runs.current.forEach(r => r.stop());
    };
  }, [baseUrl, app]);

  const show = (next: ChatMessage[]) => {
    log.current = next;
    setMessages(next);
  };

  const send = useCallback(
    async ({text, attachments = []}: {text: string; attachments?: Attachment[]}) => {
      // Unique even for two sends in one millisecond (a queued message).
      const stamp = `${Date.now()}-${++sends}`;
      // Read before anything is shown: a file that can't be read throws, and ChatView
      // puts the words and the attachments back in the box with why.
      const content = await messageContent(text, attachments, read);
      const mine: ChatMessage = {
        id: `u${stamp}`,
        role: 'user',
        text,
        at: Date.now() / 1000,
        images: attachments.filter(a => a.kind === 'image').map(a => ({uri: a.uri})),
        files: attachments.filter(a => a.kind === 'file').map(a => ({name: a.name})),
      };
      sent.current.set(mine.id, content);
      const reply: ChatMessage = {id: `a${stamp}`, role: 'assistant', text: ''};
      const before = [...log.current, mine];
      show(before);
      setBusy(true);
      let said = '';
      // The reply is patched where it is in the conversation as it is now, so a message
      // queued while this one streams (and its own reply) stays.
      const paint = (patch: Partial<ChatMessage>) => {
        reply.at ??= Date.now() / 1000; // when its first words came
        const now = {...reply, text: said, ...patch};
        const at = log.current.findIndex(m => m.id === reply.id);
        if (at >= 0) return show(log.current.map((m, i) => (i === at ? now : m)));
        // The reply's first words: it goes right under its own message, above any sent since.
        const mi = log.current.findIndex(m => m.id === mine.id);
        show(mi < 0 ? [...log.current, now] : [...log.current.slice(0, mi + 1), now, ...log.current.slice(mi + 1)]);
      };
      // A message sent while a reply streams waits for it, so the model sees that reply
      // whole, then answers this one.
      const prior = Promise.all([...runs.current].map(r => r.done));
      let stopped = false;
      let inner: {stop: () => void; done: Promise<unknown>} | null = null;
      const run = {
        stop: () => {
          stopped = true;
          inner?.stop();
        },
        done: (async () => {
          await prior;
          if (stopped) return;
          const upTo = log.current.findIndex(m => m.id === mine.id);
          const history = (upTo < 0 ? before : log.current.slice(0, upTo + 1)).filter(m => !m.failed && (m.role !== 'assistant' || m.text));
          inner = gateway(baseUrl, app).chat(
            {
              model,
              messages: [
                ...(system ? [{role: 'system' as const, content: system}] : []),
                ...history.map(m => ({role: m.role, content: sent.current.get(m.id) ?? m.text})),
              ],
            },
            ev => {
              if (ev.type === 'delta') said += ev.text;
              else if (ev.type === 'reset') said = '';
              else if (ev.type === 'final') said = ev.text || said;
              else if (ev.type === 'error') return paint({text: ev.message, failed: true});
              else return;
              paint({});
            },
          );
          await inner.done;
        })(),
      };
      runs.current.add(run);
      // Sent once it shows: the reply streams in on its own, so the composer does not hold
      // a pending copy of the message for the whole reply.
      void run.done.finally(() => {
        runs.current.delete(run);
        setBusy(runs.current.size > 0);
      });
    },
    [baseUrl, app, model, system, read],
  );

  const stop = useCallback(() => runs.current.forEach(r => r.stop()), []);
  return {messages, busy, models, send, stop};
}
