import React from 'react';
import {Text} from 'react-native';
import {GitFork} from 'lucide-react-native';
import {act, create, ReactTestRenderer} from 'react-test-renderer';

import {Attachment, ChatMessage, ChatModel, ChatProvider, ChatServices, ChatView, messageItems, modelName, parseStream} from '../src';

const MODELS: ChatModel[] = [
  {id: 'role:smart', label: 'GLM · the smart role', short: 'GLM', group: 'Roles'},
  {id: 'claude:opus', label: 'Opus (latest)', short: 'Opus', group: 'Claude plan'},
  {id: 'local:off', label: 'Qwen 3.8', group: 'Local servers', unavailable: 'Needs GLM mode on Spark-4'},
];
const MESSAGES: ChatMessage[] = [
  {id: '1', role: 'user', text: 'What is p95?'},
  {id: '2', role: 'assistant', text: 'The value **95%** of samples fall under.', caption: 'Opus'},
];

function mount(props: Partial<React.ComponentProps<typeof ChatView>> = {}, services: ChatServices = {}) {
  let tree!: ReactTestRenderer;
  const onSend = jest.fn();
  act(() => {
    tree = create(
      <ChatProvider services={services}>
        <ChatView items={messageItems(MESSAGES)} onSend={onSend} {...props} />
      </ChatProvider>,
    );
  });
  // A held message says where it is on screen. Jest's View measures nothing, so answer for it.
  for (const n of tree.root.findAll(x => !!x.instance && typeof (x.instance as any).measureInWindow === 'function')) {
    (n.instance as any).measureInWindow = (cb: (...at: number[]) => void) => cb(10, 300, 200, 60);
  }
  return {tree, onSend};
}

const byLabel = (tree: ReactTestRenderer, label: string) => tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const has = (tree: ReactTestRenderer, label: string) => tree.root.findAll(n => n.props.accessibilityLabel === label).length > 0;
const texts = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const type = (tree: ReactTestRenderer, text: string) => act(() => tree.root.findByProps({accessibilityLabel: 'Message'}).props.onChangeText(text));
const flush = () => act(async () => {});

test('Send is off with nothing typed, sends what was typed, and clears', async () => {
  const {tree, onSend} = mount();
  expect(byLabel(tree, 'Send').props.disabled).toBe(true);
  type(tree, '  hello  ');
  await act(async () => byLabel(tree, 'Send').props.onPress());
  expect(onSend).toHaveBeenCalledWith({text: 'hello', attachments: []});
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('');
});

test('a send that fails puts the words back and says why', async () => {
  const onSend = jest.fn().mockRejectedValue(new Error('The server is down'));
  const {tree} = mount({onSend});
  type(tree, 'hello');
  await act(async () => byLabel(tree, 'Send').props.onPress());
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('hello');
  expect(texts(tree)).toContain('The server is down');
});

test('while a turn runs Send is Stop, until something is typed', () => {
  const onStop = jest.fn();
  const {tree} = mount({busy: true, onStop, working: 'Reading the file'});
  expect(texts(tree)).toContain('Reading the file');
  act(() => byLabel(tree, 'Stop').props.onPress());
  expect(onStop).toHaveBeenCalled();
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.placeholder).toBe('Queue a message…');
  type(tree, 'and another thing');
  expect(has(tree, 'Stop')).toBe(false);
  expect(byLabel(tree, 'Send')).toBeDefined();
});

test('the chip names the model and its sheet changes it', () => {
  const onModel = jest.fn();
  const {tree} = mount({models: MODELS, model: 'claude:opus', onModel, modelNote: 'thinking low'});
  expect(texts(tree)).toContain('Opus · thinking low');
  act(() => byLabel(tree, 'Model: Opus · thinking low').props.onPress());
  expect(texts(tree)).toEqual(expect.arrayContaining(['ROLES', 'CLAUDE PLAN', 'GLM · the smart role', 'Needs GLM mode on Spark-4']));
  expect(tree.root.findAll(n => n.props.accessibilityLabel === 'Qwen 3.8' && n.props.disabled === true).length).toBeGreaterThan(0);
  act(() => byLabel(tree, 'GLM · the smart role').props.onPress());
  expect(onModel).toHaveBeenCalledWith('role:smart');
  expect(texts(tree)).not.toContain('ROLES'); // the sheet closed
  expect(modelName(MODELS, 'nope')).toBe('nope');
});

test('an app with its own picker opens that from the chip', () => {
  const onPickModel = jest.fn();
  const {tree} = mount({models: MODELS, model: 'role:smart', onPickModel});
  act(() => byLabel(tree, 'Model: GLM').props.onPress());
  expect(onPickModel).toHaveBeenCalled();
  expect(texts(tree)).not.toContain('ROLES');
});

test('with no models, or nothing to do with a choice, there is no chip', () => {
  expect(mount({models: MODELS, model: 'claude:opus'}).tree.root.findAll(n => String(n.props.accessibilityLabel).startsWith('Model:')).length).toBe(0);
});

test('attachments are staged, shown, removable, and sent', async () => {
  const photo: Attachment = {kind: 'image', uri: 'file:///a.jpg', name: 'a.jpg'};
  const doc: Attachment = {kind: 'file', uri: 'file:///notes.pdf', name: 'notes.pdf'};
  const services: ChatServices = {pickImages: async () => [photo], pickFiles: async () => [doc]};
  const {tree, onSend} = mount({}, services);
  act(() => byLabel(tree, 'Attach').props.onPress());
  await act(async () => byLabel(tree, 'Choose from gallery').props.onPress());
  act(() => byLabel(tree, 'Attach').props.onPress());
  await act(async () => byLabel(tree, 'Choose files').props.onPress());
  expect(texts(tree)).toContain('notes.pdf');
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.placeholder).toBe('Add a question (optional)');
  act(() => byLabel(tree, 'Remove a.jpg').props.onPress());
  await act(async () => byLabel(tree, 'Send').props.onPress()); // a file alone can be sent
  expect(onSend).toHaveBeenCalledWith({text: '', attachments: [doc]});
});

test('one way to attach needs no menu, and none means no button', async () => {
  const picked: Attachment = {kind: 'file', uri: 'file:///x', name: 'x'};
  const {tree} = mount({}, {pickFiles: async () => [picked]});
  await act(async () => byLabel(tree, 'Attach').props.onPress());
  expect(texts(tree)).toContain('x');
  expect(has(mount().tree, 'Attach')).toBe(false);
  expect(has(mount({canAttach: false}, {pickFiles: async () => []}).tree, 'Attach')).toBe(false);
});

test('holding a message opens its menu: the built-in actions, then the app\'s', async () => {
  const copy = jest.fn();
  const haptic = jest.fn();
  const fork = jest.fn();
  const {tree} = mount(
    {messageActions: m => ({actions: [{icon: GitFork, label: `Fork from ${m.id}`, onPress: fork}]})},
    {copy, haptic},
  );
  const reply = tree.root.findAll(n => n.props.accessibilityHint === 'Hold for actions' && typeof n.props.onLongPress === 'function');
  act(() => reply[0].props.onLongPress()); // the list is inverted: the newest message first
  expect(haptic).toHaveBeenCalled();
  expect(texts(tree)).toEqual(expect.arrayContaining(['Copy', 'Select text', 'Fork from 2']));
  expect(texts(tree)).not.toContain('Share'); // the app lends no share
  jest.useFakeTimers();
  act(() => tree.root.findAll(n => n.props.accessibilityLabel === 'Fork from 2' && n.props.onPress)[0].props.onPress());
  expect(texts(tree)).not.toContain('Select text'); // the menu went first
  act(() => jest.runAllTimers());
  jest.useRealTimers();
  expect(fork).toHaveBeenCalled();

  act(() => reply[0].props.onLongPress());
  act(() => tree.root.findAll(n => n.props.accessibilityLabel === 'Select text' && n.props.onPress)[0].props.onPress());
  await flush();
  expect(tree.root.findAll(n => n.props.selectable === true).length).toBeGreaterThan(0);
});

test('what the app draws between messages is kept in order, and an empty chat shows its own words', () => {
  const {tree} = mount({
    items: [{kind: 'message', message: MESSAGES[0]}, {kind: 'custom', key: 'steps', render: () => <Text>3 steps</Text>}],
  });
  expect(texts(tree)).toContain('3 steps');
  expect(texts(mount({items: [], empty: <Text>Ask anything</Text>}).tree)).toContain('Ask anything');
});

test('what was sent shows at once, and goes when the app has it or the send fails', async () => {
  let finish!: () => void;
  const onSend = jest.fn(() => new Promise<void>(resolve => (finish = resolve)));
  const {tree} = mount({onSend});
  type(tree, 'on its way');
  await act(async () => {
    byLabel(tree, 'Send').props.onPress();
  });
  expect(texts(tree)).toContain('on its way'); // shown while the server has not answered
  expect(tree.root.findAll(n => n.props.accessibilityHint === 'Hold for actions' && n.props.onLongPress).length).toBe(2); // not the pending one
  await act(async () => finish());
  expect(texts(tree)).not.toContain('on its way'); // the app's own list takes over
});

test('completions are offered for what is typed and a tap takes one', () => {
  const completions = (draft: string) =>
    draft.startsWith('/') ? [{label: '/clear', detail: 'Start a fresh chat', insert: '/clear '}, {label: '/audit', insert: '/audit '}].filter(c => c.label.startsWith(draft)) : [];
  const {tree} = mount({completions});
  expect(texts(tree)).not.toContain('/clear');
  type(tree, '/c');
  expect(texts(tree)).toEqual(expect.arrayContaining(['/clear', 'Start a fresh chat']));
  expect(texts(tree)).not.toContain('/audit');
  act(() => byLabel(tree, '/clear').props.onPress());
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('/clear ');
  expect(texts(tree)).not.toContain('Start a fresh chat'); // "/clear " matches nothing now
});

test('the gateway stream is read a piece at a time', () => {
  const chunk = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
  const first = chunk({choices: [{delta: {role: 'assistant', content: ''}}]}) + chunk({choices: [{delta: {content: 'Let me look. '}}]});
  const cut = chunk({choices: [{delta: {}}], gateway: {reset: true}}) + 'data: {"choices":[{"delta":{"con';
  const a = parseStream(first + cut);
  expect(a.events).toEqual([{type: 'delta', text: 'Let me look. '}, {type: 'reset'}]);
  const b = parseStream(a.rest + 'tent":"pong"}}]}\n\n' + chunk({choices: [{delta: {}}], gateway: {step: 'ran'}}) + chunk({choices: [{delta: {}, finish_reason: 'stop'}], gateway: {final: 'pong'}}) + chunk({choices: [], usage: {total_tokens: 5}}) + 'data: [DONE]\n\n');
  expect(b.events).toEqual([{type: 'delta', text: 'pong'}, {type: 'step', value: 'ran'}, {type: 'final', text: 'pong'}]);
  expect(parseStream(chunk({error: {message: 'You have hit your limit.'}})).events).toEqual([{type: 'error', message: 'You have hit your limit.'}]);
  expect(parseStream('garbage\ndata: not json\n').events).toEqual([]);
});
