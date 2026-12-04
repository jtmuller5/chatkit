import {useCallback, useEffect, useRef, useState} from 'react';

import type {ChatMessage, ChatModel} from './types';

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

export type GatewayMessage = {role: 'system' | 'user' | 'assistant'; content: string};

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
    async models(): Promise<ChatModel[]> {
      const r = await fetch(`${base}/models`);
      if (!r.ok) throw new Error(`The gateway answered ${r.status}`);
      const rows: any[] = (await r.json()).models ?? [];
      return rows.map(m => ({id: m.id, label: m.label ?? m.id, short: m.short || undefined, group: m.group || undefined, maker: m.maker || undefined}));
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
export function useGatewayChat({baseUrl, app, model, system}: {baseUrl: string; app: string; model: string; system?: string}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<ChatModel[]>([]);
  const running = useRef<{stop: () => void} | null>(null);
  const log = useRef<ChatMessage[]>([]);

  useEffect(() => {
    let live = true;
    gateway(baseUrl, app)
      .models()
      .then(m => live && setModels(m))
      .catch(() => {});
    return () => {
      live = false;
      running.current?.stop();
    };
  }, [baseUrl, app]);

  const show = (next: ChatMessage[]) => {
    log.current = next;
    setMessages(next);
  };

  const send = useCallback(
    async ({text}: {text: string}) => {
      const stamp = Date.now();
      const mine: ChatMessage = {id: `u${stamp}`, role: 'user', text};
      const reply: ChatMessage = {id: `a${stamp}`, role: 'assistant', text: ''};
      const before = [...log.current, mine];
      show(before);
      setBusy(true);
      let said = '';
      const paint = (patch: Partial<ChatMessage>) => show([...before, {...reply, text: said, ...patch}]);
      const run = gateway(baseUrl, app).chat(
        {
          model,
          messages: [
            ...(system ? [{role: 'system' as const, content: system}] : []),
            ...before.filter(m => !m.failed).map(m => ({role: m.role, content: m.text})),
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
      running.current = run;
      await run.done;
      running.current = null;
      setBusy(false);
    },
    [baseUrl, app, model, system],
  );

  const stop = useCallback(() => running.current?.stop(), []);
  return {messages, busy, models, send, stop};
}
