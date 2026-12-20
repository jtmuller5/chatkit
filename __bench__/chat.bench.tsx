// How long the chat takes: opening 60 messages, a keystroke, a poll that hands over
// fresh objects for the same words, and one update of a long streamed reply.
// `npm run bench`. Measured 2026-12-20, 0.9.7 -> 0.10.0: keystroke 4.4 -> 1.7 ms, poll
// 4.3 -> 2.7 ms, stream update 12.6 -> 5.4 ms (Jest on chonky, so only the ratios matter).
import React from 'react';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import {ChatProvider, ChatView, messageItems, ChatMessage} from '../src';

jest.mock('@react-native-async-storage/async-storage', () => ({__esModule: true, default: {getItem: async () => null, setItem: async () => {}}}));

const para = 'The **value** that `95%` of samples fall under, with a [link](https://x.y) and a list:\n\n- one\n- two\n\n';
const msgs = (n: number): ChatMessage[] =>
  Array.from({length: n}, (_, i) => (i % 2 ? {id: String(i), role: 'assistant', text: para.repeat(3)} : {id: String(i), role: 'user', text: `Question ${i}`}));
const SAME = {};
const view = (m: ChatMessage[]) => (
  <ChatProvider services={SAME}>
    <ChatView items={messageItems(m)} onSend={() => {}} />
  </ChatProvider>
);
const time = (f: () => void) => {
  const t = performance.now();
  f();
  return performance.now() - t;
};

test('bench', () => {
  let tree!: ReactTestRenderer;
  const base = msgs(60);
  const mount = time(() => act(() => void (tree = create(view(base)))));
  const input = () => tree.root.findByProps({accessibilityLabel: 'Message'});
  let typing = 0;
  for (let i = 1; i <= 30; i++) typing += time(() => act(() => input().props.onChangeText('x'.repeat(i))));
  let polls = 0;
  for (let i = 0; i < 10; i++) polls += time(() => act(() => tree.update(view(base.map(m => ({...m}))))));
  const long = para.repeat(40);
  let stream = 0;
  for (let i = 1; i <= 40; i++) {
    const m = [...base, {id: 'r', role: 'assistant' as const, text: long.slice(0, Math.floor((long.length * i) / 40))}];
    stream += time(() => act(() => tree.update(view(m))));
  }
  console.log(JSON.stringify({mount_ms: +mount.toFixed(1), keystroke_ms: +(typing / 30).toFixed(2), poll_ms: +(polls / 10).toFixed(2), stream_update_ms: +(stream / 40).toFixed(2)}));
  act(() => tree.unmount());
});
