import React from 'react';
import {FlatList, Linking, Text} from 'react-native';
import {GitFork} from 'lucide-react-native';
import {act, create, ReactTestRenderer} from 'react-test-renderer';

import {steadyHeight} from '../src/Layer';

import {useGatewayChat, markdownBlocks, loudness, realtimeListen, ListenEvents, answerText, Attachment, ChatMessage, ChatModel, ChatProvider, ChatQuestion, QuestionCard, questionsFrom, ChatServices, ChatStep, ChatView, elapsedLabel, messageContent, messageItems, modelMaker, modelName, parseStream, sentLabel, StepActivity, StepGroupTile, StepPanel, stepsMadeOf} from '../src';

const MODELS: ChatModel[] = [
  {id: 'role:smart', label: 'GLM · the smart role', short: 'GLM', group: 'Roles'},
  {id: 'claude:opus', label: 'Opus (latest)', short: 'Opus', group: 'Claude plan'},
  {id: 'local:off', label: 'Qwen 3.8', group: 'Local servers', unavailable: 'Needs GLM mode on Spark-4'},
];

// The trail's remembered view lives on the device: a real map, so a choice survives a
// new panel in the test the way it does in the app.
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => Promise.resolve(mockStorage.get(key) ?? null),
    setItem: (key: string, value: string) => {
      mockStorage.set(key, value);
      return Promise.resolve();
    },
  },
}));
// Every Markdown drawn is counted: typing must not draw the conversation again.
let mockMarkdownRenders = 0;
jest.mock('react-native-markdown-display', () => {
  const actual = jest.requireActual('react-native-markdown-display');
  const R = jest.requireActual('react');
  const Counted = (props: object) => {
    mockMarkdownRenders++;
    return R.createElement(actual.default, props);
  };
  return {__esModule: true, ...actual, default: Counted};
});
const MESSAGES: ChatMessage[] = [
  {id: '1', role: 'user', text: 'What is p95?'},
  {id: '2', role: 'assistant', text: 'The value **95%** of samples fall under.', caption: 'Opus'},
];

// The working border animates for as long as a turn runs: every tree is taken down, so
// no test leaves a timer behind.
const mounted: ReactTestRenderer[] = [];
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount());
});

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
  mounted.push(tree);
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

test('reading back, a button goes to your previous message, then the one before', () => {
  jest.useFakeTimers();
  const say = (id: string, role: 'user' | 'assistant') => ({kind: 'message' as const, message: {id, role, text: id}});
  const step = {kind: 'custom' as const, key: 'steps', render: () => null};
  const {tree} = mount({items: [say('q1', 'user'), say('a1', 'assistant'), say('q2', 'user'), step, say('a2', 'assistant')]});
  const feed = tree.root.findByType(FlatList);
  const to = jest.spyOn(feed.instance as FlatList, 'scrollToIndex').mockImplementation(() => {});
  const data = feed.props.data; // newest first: a2, steps, q2, a1, q1
  const show = (...at: number[]) => act(() => feed.props.onViewableItemsChanged({viewableItems: at.map(index => ({item: data[index], index}))}));
  const at = (y: number) => act(() => feed.props.onScroll({nativeEvent: {contentOffset: {y}}}));
  show(0);
  expect(has(tree, 'Previous message')).toBe(false); // at the newest
  at(900);
  act(() => byLabel(tree, 'Previous message').props.onPress());
  expect(to).toHaveBeenLastCalledWith(expect.objectContaining({index: 2, viewPosition: 1}));
  // Cut short on the way: sent again once at rest, and left alone once nothing moves.
  at(1100);
  act(() => jest.advanceTimersByTime(300));
  expect(to).toHaveBeenCalledTimes(2);
  act(() => jest.advanceTimersByTime(3000));
  expect(to).toHaveBeenCalledTimes(2);
  // A drag on the way wins.
  act(() => byLabel(tree, 'Previous message').props.onPress());
  at(1000);
  act(() => feed.props.onScrollBeginDrag());
  act(() => jest.advanceTimersByTime(3000));
  expect(to).toHaveBeenCalledTimes(3);
  show(1, 2, 3); // q2 on screen, with the end of a1 over it
  act(() => byLabel(tree, 'Previous message').props.onPress());
  expect(to).toHaveBeenLastCalledWith(expect.objectContaining({index: 4}));
  show(3, 4);
  expect(has(tree, 'Previous message')).toBe(false); // nothing further up
  jest.useRealTimers();
});

test('sending goes to the newest message and stays there as rows land, until the person drags', async () => {
  jest.useFakeTimers();
  const {tree} = mount();
  const feed = tree.root.findByType(FlatList);
  const to = jest.spyOn(feed.instance as FlatList, 'scrollToOffset').mockImplementation(() => {});
  const at = (y: number) => act(() => feed.props.onScroll({nativeEvent: {contentOffset: {y}}}));
  const moved = () => to.mock.calls.splice(0).length > 0;
  const sendOne = async () => {
    type(tree, 'hello');
    await act(async () => byLabel(tree, 'Send').props.onPress());
  };

  // Reading back: nothing pulls the list down.
  at(900);
  act(() => feed.props.onContentSizeChange(400, 5000));
  expect(moved()).toBe(false);
  expect(has(tree, 'Newest message')).toBe(true);

  await sendOne();
  expect(to.mock.calls.splice(0)).toEqual([[{offset: 0, animated: false}]]);
  // The row lands and the list glides down by itself: nothing jumps in on the way.
  for (const y of [120, 80, 40, 0]) {
    at(y);
    act(() => jest.advanceTimersByTime(64));
  }
  expect(moved()).toBe(false);
  // Once at rest it is sent to the bottom, gently: the last scroll event may be missing.
  act(() => feed.props.onContentSizeChange(400, 5120));
  act(() => jest.advanceTimersByTime(300));
  expect(to.mock.calls.splice(0)).toEqual([[{offset: 0, animated: true}]]);
  // A glide cut short is finished once the list has come to rest.
  at(90);
  expect(moved()).toBe(false);
  act(() => jest.advanceTimersByTime(300));
  expect(to.mock.calls.splice(0)).toEqual([[{offset: 0, animated: true}]]);
  expect(has(tree, 'Newest message')).toBe(false);

  // A drag wins at once.
  act(() => feed.props.onScrollBeginDrag());
  at(500);
  act(() => feed.props.onContentSizeChange(400, 5200));
  act(() => jest.advanceTimersByTime(300));
  expect(moved()).toBe(false);

  // A reply that streams for long is followed to its end.
  at(0);
  await sendOne();
  for (let i = 0; i < 6; i++) {
    act(() => jest.advanceTimersByTime(1000));
    act(() => feed.props.onContentSizeChange(400, 5300 + i * 100));
  }
  moved();
  at(90);
  act(() => jest.advanceTimersByTime(300));
  expect(moved()).toBe(true);

  // And it lets go by itself soon after the send has settled.
  await sendOne();
  at(0);
  act(() => jest.advanceTimersByTime(3100));
  moved();
  at(500);
  act(() => jest.advanceTimersByTime(300));
  expect(moved()).toBe(false);
  jest.useRealTimers();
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

test('the chip shows whether the model thinks as a brain, struck through for off, and says so aloud', () => {
  const has = (tree: any, id: string) => tree.root.findAll((n: any) => n.props.testID === id).length > 0;
  const chip = (tree: any) => tree.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Model:'))[0].props.accessibilityLabel;
  const on = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn(), modelThinking: true}).tree;
  expect(has(on, 'thinking-on')).toBe(true);
  expect(has(on, 'thinking-off')).toBe(false);
  expect(chip(on)).toMatch(/, thinking on$/);
  const off = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn(), modelThinking: false}).tree;
  expect(has(off, 'thinking-off')).toBe(true);
  expect(chip(off)).toMatch(/, thinking off$/);
  const none = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn()}).tree;
  expect(has(none, 'thinking-on') || has(none, 'thinking-off')).toBe(false);
});

test('the chip names the model and its sheet changes it', () => {
  jest.useFakeTimers();
  const onModel = jest.fn();
  const {tree} = mount({models: MODELS, model: 'claude:opus', onModel, modelNote: 'thinking low'});
  expect(texts(tree)).toContain('Opus · thinking low');
  act(() => byLabel(tree, 'Model: Opus · thinking low').props.onPress());
  expect(texts(tree)).toEqual(expect.arrayContaining(['ROLES', 'CLAUDE PLAN', 'GLM · the smart role', 'Needs GLM mode on Spark-4']));
  expect(tree.root.findAll(n => n.props.accessibilityLabel === 'Qwen 3.8' && n.props.disabled === true).length).toBeGreaterThan(0);
  act(() => byLabel(tree, 'GLM · the smart role').props.onPress());
  expect(onModel).toHaveBeenCalledWith('role:smart');
  act(() => jest.runAllTimers()); // the sheet slides away, then goes
  expect(texts(tree)).not.toContain('ROLES'); // the sheet closed
  jest.useRealTimers();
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
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.placeholder).toBe('Add a question');
  act(() => byLabel(tree, 'Remove a.jpg').props.onPress());
  await act(async () => byLabel(tree, 'Send').props.onPress()); // a file alone can be sent
  expect(onSend).toHaveBeenCalledWith({text: '', attachments: [doc]});
});

test('the attach sheet is gone the moment a picker opens, and what lands meanwhile is kept', async () => {
  let done: (a: Attachment[]) => void = () => {};
  let drop: (a: Attachment[]) => void = () => {};
  const services: ChatServices = {
    pickImages: () => new Promise(r => { done = r; }),
    pickFiles: async () => [],
    receiveContent: (_, add) => { drop = add; return () => {}; },
  };
  const {tree} = mount({}, services);
  act(() => byLabel(tree, 'Attach').props.onPress());
  expect(texts(tree)).toContain('Choose from gallery');
  act(() => byLabel(tree, 'Choose from gallery').props.onPress());
  expect(texts(tree)).not.toContain('Choose from gallery'); // no timer has run
  act(() => drop([{kind: 'image', uri: 'content://shot', name: 'shot.png'}]));
  await act(async () => done([{kind: 'image', uri: 'content://1', name: '1.jpg'}]));
  expect(has(tree, 'Remove shot.png')).toBe(true);
  expect(has(tree, 'Remove 1.jpg')).toBe(true);
  act(() => byLabel(tree, 'Remove shot.png').props.onPress());
  expect(has(tree, 'Remove shot.png')).toBe(false);
  expect(has(tree, 'Remove 1.jpg')).toBe(true);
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

test('a completion with a place completes the word the draft ends with', () => {
  const completions = (draft: string) => {
    const m = /(^|\s)@([^\s@]*)$/.exec(draft);
    return m ? [{label: 'main.dart', detail: 'app/lib', insert: '@app/lib/main.dart ', at: draft.length - m[2].length - 1}] : [];
  };
  const seen: string[] = [];
  const {tree} = mount({completions, onDraftChange: d => seen.push(d)});
  type(tree, 'look at @ma');
  act(() => byLabel(tree, 'main.dart').props.onPress());
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('look at @app/lib/main.dart ');
  expect(seen).toEqual(expect.arrayContaining(['look at @ma', 'look at @app/lib/main.dart ']));
});

test('with a chat key, a send that fails stays in the list with Retry and Delete', async () => {
  const onSend = jest.fn().mockRejectedValueOnce(new Error('Could not reach the server')).mockResolvedValue(undefined);
  const {tree} = mount({onSend, chatKey: 'k1'});
  type(tree, 'deploy it');
  await act(async () => byLabel(tree, 'Send').props.onPress());
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe(''); // not put back
  expect(texts(tree)).toEqual(expect.arrayContaining(['deploy it', 'Not sent', 'Could not reach the server']));
  // Leaving the chat and coming back does not lose it.
  const again = mount({onSend, chatKey: 'k1'}).tree;
  expect(texts(again)).toContain('Not sent');
  await act(async () => byLabel(again, 'Retry').props.onPress());
  expect(onSend).toHaveBeenLastCalledWith({text: 'deploy it', attachments: []});
  expect(texts(again)).not.toContain('Not sent');

  onSend.mockRejectedValueOnce(new Error('Still down'));
  type(again, 'second');
  await act(async () => byLabel(again, 'Send').props.onPress());
  act(() => byLabel(again, 'Delete the unsent message').props.onPress());
  expect(texts(again)).not.toContain('second');
});

test('a chat key keeps what was typed, and staged pictures can be handed in', () => {
  const first = mount({chatKey: 'k2'}).tree;
  type(first, 'half a thought');
  const back = mount({chatKey: 'k2', initialAttachments: [{kind: 'image', uri: 'http://x/a.png', name: 'a.png'}]}).tree;
  expect(back.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('half a thought');
  expect(has(back, 'Remove a.png')).toBe(true);
});

const STEPS: ChatStep[] = [
  {id: 1, kind: 'thinking', name: '', title: '', body: 'Check the config first.\nThen the logs.', output: '', done: true, error: false, at: 100},
  {id: 2, kind: 'tool', name: 'Bash', title: 'ls -la /a/very/long/path/that/goes/on/and/on/for/a/while', body: 'ls -la', output: 'total 0', done: true, error: false, at: 101},
  {id: 3, kind: 'tool', name: 'Bash', title: 'cat notes', body: 'cat notes', output: '', done: true, error: false, at: 102},
  {id: 4, kind: 'tool', name: 'Read', title: 'shot.png', body: '', output: '', done: false, error: false, at: 103},
];

test('a turn is one row: how much, what of, how long; its newest step in a box', () => {
  expect(stepsMadeOf(STEPS)).toBe('Bash ×2 · Read ×1');
  expect(elapsedLabel(42)).toBe('42s');
  expect(elapsedLabel(185)).toBe('3m 5s');
  expect(elapsedLabel(3723)).toBe('1h 2m 3s');
  const onPress = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ChatProvider>
        <StepGroupTile steps={STEPS.slice(0, 3)} running={false} endedAt={160} onPress={onPress} />
        <StepActivity step={STEPS[0]} />
        <StepActivity step={STEPS[1]} showThinking />
      </ChatProvider>,
    );
  });
  mounted.push(tree);
  const said = texts(tree).join('|');
  expect(said).toContain('3 steps');
  expect(said).toContain('1m 0s');
  expect(said).toContain('Thinking…'); // the thought's words stay hidden unless asked for
  expect(said).not.toContain('Check the config first.');
  expect(said).toContain('ls -la /a/very/long/path');
  act(() => byLabel(tree, 'Steps: 3 steps, Bash ×2').props.onPress());
  expect(onPress).toHaveBeenCalled();
});

test('the panel lists every step, and a step stays open in the caller\'s set', () => {
  const open = new Set<number>();
  const onClose = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ChatProvider>
        <StepPanel steps={STEPS} openSteps={open} onClose={onClose} scroll />
      </ChatProvider>,
    );
  });
  mounted.push(tree);
  expect(texts(tree)).toContain('4 steps');
  expect(texts(tree)).toContain('Check the config first.'); // a thought, cut to its first line
  expect(texts(tree)).not.toContain('total 0');
  act(() => byLabel(tree, 'Bash ls -la /a/very/long/path/that/goes/on/and/on/for/a/while').props.onPress());
  expect(texts(tree)).toContain('total 0');
  expect(open.has(2)).toBe(true);
  act(() => byLabel(tree, 'Bash cat notes').props.onPress());
  expect(texts(tree)).toContain('No output.');
  act(() => byLabel(tree, 'Close steps').props.onPress());
  expect(onClose).toHaveBeenCalled();
});

test('the trail view cycles compact, thoughts, everything, and is remembered', async () => {
  const viewLabel = (t: ReactTestRenderer) =>
    t.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Steps view: '))[0].props.accessibilityLabel;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <ChatProvider>
        <StepPanel steps={STEPS} scroll />
      </ChatProvider>,
    );
  });
  mounted.push(tree);
  expect(viewLabel(tree)).toBe('Steps view: Compact');
  expect(texts(tree).join('|')).not.toContain('Then the logs.'); // the thought waits, its first line showing
  expect(texts(tree).join('|')).not.toContain('total 0');

  act(() => byLabel(tree, 'Steps view: Compact').props.onPress());
  expect(viewLabel(tree)).toBe('Steps view: Thoughts');
  expect(texts(tree).join('|')).toContain('Then the logs.'); // every thought opens itself
  expect(texts(tree).join('|')).not.toContain('total 0'); // a tool waits to be opened

  act(() => byLabel(tree, 'Steps view: Thoughts').props.onPress());
  expect(viewLabel(tree)).toBe('Steps view: Everything');
  expect(texts(tree).join('|')).toContain('total 0'); // input and output too

  // A row shut by hand stays shut while the view holds it, and a new view forgives it.
  act(() => byLabel(tree, 'Bash ls -la /a/very/long/path/that/goes/on/and/on/for/a/while').props.onPress());
  expect(texts(tree).join('|')).not.toContain('total 0');
  act(() => byLabel(tree, 'Steps view: Everything').props.onPress());
  expect(viewLabel(tree)).toBe('Steps view: Compact');
  expect(texts(tree).join('|')).not.toContain('Then the logs.');

  // The choice is remembered: the next panel starts where this one left off.
  act(() => byLabel(tree, 'Steps view: Compact').props.onPress());
  expect(viewLabel(tree)).toBe('Steps view: Thoughts');
  expect(mockStorage.get('chatkit.stepView')).toBe('thoughts');
  let again!: ReactTestRenderer;
  await act(async () => {
    again = create(
      <ChatProvider>
        <StepPanel steps={STEPS} scroll />
      </ChatProvider>,
    );
  });
  mounted.push(again);
  expect(viewLabel(again)).toBe('Steps view: Thoughts');
  expect(texts(again).join('|')).toContain('Then the logs.');
});

test('the composer is marked as working while a turn runs', () => {
  expect(has(mount({busy: true, onStop: jest.fn()}).tree, 'Model working')).toBe(true);
  expect(has(mount().tree, 'Model working')).toBe(false);
});

test('thinking levels: a row in the model sheet, the level on the chip, the sheet stays open', () => {
  const onEffort = jest.fn();
  const efforts = [{id: '', label: 'Default', short: ''}, {id: 'low', label: 'Low'}, {id: 'high', label: 'High'}];
  const {tree} = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn(), efforts, effort: 'high', onEffort});
  expect(has(tree, 'Model: Opus · High')).toBe(true);
  act(() => byLabel(tree, 'Model: Opus · High').props.onPress());
  expect(texts(tree)).toContain('THINKING');
  expect(byLabel(tree, 'Thinking: High').props.accessibilityState).toEqual({selected: true});
  act(() => byLabel(tree, 'Thinking: Low').props.onPress());
  expect(onEffort).toHaveBeenCalledWith('low');
  expect(has(tree, 'Thinking: Default')).toBe(true); // still open
  // The default level needs no saying on the chip; no levels, no row.
  const plain = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn(), efforts, effort: '', onEffort}).tree;
  expect(has(plain, 'Model: Opus')).toBe(true);
  const none = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn()}).tree;
  act(() => byLabel(none, 'Model: Opus').props.onPress());
  expect(texts(none)).not.toContain('THINKING');
});

test('what is put into the text box is staged, through the app\'s listener', async () => {
  let add!: (a: Attachment[]) => void;
  const stop = jest.fn();
  const receiveContent = jest.fn((_input: unknown, cb: (a: Attachment[]) => void) => {
    add = cb;
    return stop;
  });
  const {tree, onSend} = mount({}, {receiveContent});
  expect(receiveContent).toHaveBeenCalledTimes(1);
  act(() => add([{kind: 'image', uri: 'file:///cache/shot.png', name: 'shot.png'}]));
  act(() => add([{kind: 'file', uri: 'file:///cache/a.pdf', name: 'a.pdf'}]));
  expect(has(tree, 'Remove shot.png')).toBe(true);
  expect(has(tree, 'Remove a.pdf')).toBe(true);
  await act(async () => byLabel(tree, 'Send').props.onPress());
  expect(onSend.mock.calls[0][0].attachments.map((a: Attachment) => a.name)).toEqual(['shot.png', 'a.pdf']);
  act(() => tree.unmount());
  mounted.splice(mounted.indexOf(tree), 1);
  expect(stop).toHaveBeenCalled();
  // With attaching off, nothing listens.
  const off = jest.fn(() => () => {});
  mount({canAttach: false}, {receiveContent: off});
  expect(off).not.toHaveBeenCalled();
});

test('the maker of each gateway model is read from its words, and its mark is on the chip', () => {
  // The gateway's list as it stood on 2026-12-03.
  const list: [string, string, string | undefined][] = [
    ['role:smart', 'GLM · the smart role (Sparks)', 'zai'],
    ['role:fast', 'Qwen · the fast role (chonky)', 'qwen'],
    ['claude', 'Claude plan (default)', 'anthropic'],
    ['claude:haiku', 'Haiku (latest)', 'anthropic'],
    ['local', 'Local (GLM, all Sparks)', 'zai'],
    ['local:qwen38', 'Local (Qwen 3.8 Flash)', 'qwen'],
    ['gemini:flash', 'Gemini Flash · Antigravity', 'google'],
    ['codex:sol', 'GPT Sol · Codex', 'openai'],
    ['local:mystery', 'Something new', undefined],
  ];
  for (const [id, label, maker] of list) expect([id, modelMaker({id, label})]).toEqual([id, maker]);
  // The app can say it outright, and a maker with no mark draws none.
  expect(modelMaker({id: 'x', label: 'Opus', maker: 'google'})).toBe('google');
  expect(modelMaker({id: 'x', label: 'Opus', maker: 'nobody'})).toBeUndefined();

  const {tree} = mount({models: MODELS, model: 'claude:opus', onModel: jest.fn()});
  expect(has(tree, 'anthropic')).toBe(true);
  act(() => byLabel(tree, 'Model: Opus').props.onPress());
  expect(has(tree, 'zai')).toBe(true); // the GLM row in the sheet
});


test('pictures and files go to the gateway as parts of the message', async () => {
  const read = async (a: Attachment) => `data:${a.mime ?? 'application/octet-stream'};base64,AAAA`;
  expect(await messageContent('just words', [], read)).toBe('just words');
  const parts = await messageContent('What is this?', [
    {kind: 'image', uri: 'file:///shot.png', name: 'shot.png', mime: 'image/png'},
    {kind: 'file', uri: 'content://doc/1', name: 'notes.md', mime: 'text/markdown'},
  ], read);
  expect(parts).toEqual([
    {type: 'text', text: 'What is this?'},
    {type: 'image_url', image_url: {url: 'data:image/png;base64,AAAA'}},
    {type: 'file', file: {filename: 'notes.md', file_data: 'data:text/markdown;base64,AAAA'}},
  ]);
  // Nothing typed: the words say so, so no model gets an empty turn.
  expect(((await messageContent('', [{kind: 'image', uri: 'x', name: 'x.png'}], read)) as any)[0].text).toBe('(see the attached)');
});

function card(props: Partial<React.ComponentProps<typeof QuestionCard>> & {questions: ChatQuestion[]}) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ChatProvider services={{}}>
        <QuestionCard {...props} />
      </ChatProvider>,
    );
  });
  mounted.push(tree);
  return tree;
}

const AUTH: ChatQuestion = {question: 'Which sign-in?', header: 'Auth', options: [{label: 'Google', description: 'One tap on Android'}, {label: 'Email link'}]};
const PARTS: ChatQuestion = {question: 'Which parts?', multiSelect: true, options: [{label: 'Server'}, {label: 'App'}, {label: 'Docs'}]};

test('one question with one answer is sent the moment it is tapped', () => {
  const onAnswer = jest.fn();
  const tree = card({questions: [AUTH], onAnswer});
  expect(texts(tree)).toEqual(expect.arrayContaining(['AUTH', 'Which sign-in?', 'One tap on Android']));
  expect(has(tree, 'Send answer')).toBe(false);
  act(() => byLabel(tree, 'Google').props.onPress());
  expect(onAnswer).toHaveBeenCalledWith({'Which sign-in?': 'Google'});
});

test('several questions wait for Send answers; Other takes typed words; several answers join', () => {
  const onAnswer = jest.fn();
  const tree = card({questions: [AUTH, PARTS], onAnswer});
  const send = () => byLabel(tree, 'Send answers');
  act(() => byLabel(tree, 'Email link').props.onPress());
  expect(send().props.disabled).toBe(true); // the second is unanswered
  act(() => byLabel(tree, 'Server').props.onPress());
  act(() => byLabel(tree, 'Docs').props.onPress());
  act(() => tree.root.findAll(n => n.props.accessibilityLabel === 'Other' && n.props.onPress)[1].props.onPress());
  act(() => tree.root.findByProps({accessibilityLabel: 'Your answer: Which parts?'}).props.onChangeText('  the CLI '));
  expect(send().props.disabled).toBe(false);
  act(() => send().props.onPress());
  expect(onAnswer).toHaveBeenCalledWith({'Which sign-in?': 'Email link', 'Which parts?': 'Server, Docs, the CLI'});
  // One question answered under Other needs the button, then sends the words.
  const one = jest.fn();
  const t2 = card({questions: [AUTH], onAnswer: one});
  act(() => byLabel(t2, 'Other').props.onPress());
  act(() => t2.root.findByProps({accessibilityLabel: 'Your answer: Which sign-in?'}).props.onChangeText('Passkeys'));
  act(() => byLabel(t2, 'Send answer').props.onPress());
  expect(one).toHaveBeenCalledWith({'Which sign-in?': 'Passkeys'});
});

test('an answered card shows what was chosen and changes nothing', () => {
  const tree = card({questions: [AUTH, PARTS], answered: {'Which sign-in?': 'Google', 'Which parts?': 'App, the CLI'}});
  const state = (label: string) => tree.root.findAll(n => n.props.accessibilityLabel === label && n.props.accessibilityState)[0].props.accessibilityState;
  expect(state('Google')).toEqual({selected: true, disabled: true});
  expect(state('Email link')).toEqual({selected: false, disabled: true});
  expect(state('App')).toEqual({checked: true, disabled: true});
  expect(texts(tree)).toContain('the CLI');
  expect(has(tree, 'Send answers')).toBe(false);
});

test('an answered option with a comma in its name is that option, not Other', () => {
  const ship: ChatQuestion = {question: 'Ship?', options: [{label: 'Yes, ship it'}, {label: 'Not yet'}]};
  const many: ChatQuestion = {question: 'Which?', multiSelect: true, options: [{label: 'App'}, {label: 'App, the CLI'}, {label: 'Docs'}]};
  const on = (q: ChatQuestion, given: string) => {
    const tree = card({questions: [q], answered: {[q.question]: given}});
    const marked = [...q.options.map(o => o.label), 'Other'].filter(l =>
      tree.root.findAll(n => n.props.accessibilityLabel === l && (n.props.accessibilityState?.selected || n.props.accessibilityState?.checked)).length > 0,
    );
    return {marked, texts: texts(tree)};
  };
  expect(on(ship, 'Yes, ship it').marked).toEqual(['Yes, ship it']);
  // Typed words that begin with an option's name are still typed words.
  const typed = on(ship, 'Not yet, after lunch');
  expect(typed.marked).toEqual(['Other']);
  expect(typed.texts).toContain('Not yet, after lunch');
  // Several: the longest name that fits, in the order tapped, then what was typed.
  expect(on(many, 'Docs, App, the CLI').marked).toEqual(['App, the CLI', 'Docs']);
  expect(on(many, 'App, Docs').marked).toEqual(['App', 'Docs']);
  const both = on(many, 'App, the CLI, tests, and lint');
  expect(both.marked).toEqual(['App, the CLI', 'Other']);
  expect(both.texts).toContain('tests, and lint');
});

test('the questions are read from an AskUserQuestion step, and the answers become a message', () => {
  const body = JSON.stringify({questions: [{question: 'Which sign-in?', header: 'Auth', multiSelect: false, options: [{label: 'Google', description: 'One tap'}, {label: 'Email link', description: ''}]}]});
  expect(questionsFrom({kind: 'tool', name: 'AskUserQuestion', body})).toEqual([
    {question: 'Which sign-in?', header: 'Auth', options: [{label: 'Google', description: 'One tap'}, {label: 'Email link'}]},
  ]);
  const quoted = JSON.stringify({questions: JSON.stringify(JSON.parse(body).questions)});
  expect(questionsFrom({kind: 'tool', name: 'AskUserQuestion', body: quoted})?.[0].options[0].label).toBe('Google');
  expect(questionsFrom({kind: 'tool', name: 'Bash', body})).toBeNull();
  expect(questionsFrom({kind: 'tool', name: 'AskUserQuestion', body: '{"questions": [{"quest'})).toBeNull();
  expect(answerText([AUTH, PARTS], {'Which sign-in?': 'Google', 'Which parts?': 'App'})).toBe('Which sign-in?\n→ Google\n\nWhich parts?\n→ App');
});


test('the notice opens whole on a tap, with Copy and Less', () => {
  const copy = jest.fn();
  const long = 'API Error: 502 ' + 'x'.repeat(600);
  const {tree} = mount({notice: long}, {copy});
  expect(has(tree, 'Copy the message')).toBe(false);
  act(() => byLabel(tree, 'Show the whole message').props.onPress());
  act(() => byLabel(tree, 'Copy the message').props.onPress());
  expect(copy).toHaveBeenCalledWith(long);
  act(() => byLabel(tree, 'Show less').props.onPress());
  expect(has(tree, 'Copy the message')).toBe(false);
});

test('one model list for every app: the gateway\'s, under plan headings, in plan order', async () => {
  const {modelsFromRows, useModelList} = require('../src');
  const rows = [
    {id: 'local', label: 'Local (GLM)', provider: 'local'},
    {id: 'gemini:pro', label: 'Gemini Pro · Antigravity', short: 'Gemini Pro', provider: 'antigravity'},
    {id: 'claude:opus', label: 'Opus (latest)', short: 'Opus', provider: 'claude'},
    {id: 'codex:sol', label: 'GPT Sol · Codex', short: 'Sol', provider: 'codex'},
    {id: 'role:smart', label: 'GLM · the smart role', provider: 'role'},
  ];
  const got = modelsFromRows(rows);
  expect(got.map((m: ChatModel) => [m.id, m.group])).toEqual([
    ['claude:opus', 'Claude · Anthropic plan'],
    ['codex:sol', 'Codex · ChatGPT plan'],
    ['gemini:pro', 'Gemini · Google plan'],
    ['local', 'Local servers'],
    ['role:smart', 'Roles'],
  ]);
  expect(modelsFromRows(rows, (r: {provider?: string}) => r.provider !== 'role')).toHaveLength(4);
  expect(modelsFromRows([{id: 'local:qwen38', provider: 'local', unavailable: 'Not being served: Spark-4'}])[0].unavailable).toBe('Not being served: Spark-4');

  // Two screens, one fetch.
  const fetchMock = jest.fn(async () => ({ok: true, json: async () => ({models: rows})}));
  (globalThis as any).fetch = fetchMock;
  const seen: ChatModel[][] = [];
  function Pick() {
    seen.push(useModelList('http://gw.test/'));
    return null;
  }
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <>
        <Pick />
        <Pick />
      </>,
    );
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0]).toEqual(['http://gw.test/models']);
  expect(seen[seen.length - 1].map(m => m.id)[0]).toBe('claude:opus');
  act(() => tree.unmount());
});

const hold = (tree: ReactTestRenderer, i: number) => {
  const held = tree.root.findAll(n => n.props.accessibilityHint === 'Hold for actions' && typeof n.props.onLongPress === 'function');
  act(() => held[i].props.onLongPress()); // inverted: 0 is the newest
};
const tapMenu = (tree: ReactTestRenderer, label: string) => {
  jest.useFakeTimers();
  act(() => byLabel(tree, label).props.onPress());
  act(() => jest.runAllTimers());
  jest.useRealTimers();
};

test('rewind and fork are in the menu only when the app gives their handlers', () => {
  const {tree} = mount({}, {copy: jest.fn()});
  hold(tree, 0);
  expect(texts(tree)).not.toContain('Rewind to here');
  expect(texts(tree)).not.toContain('Fork from here');

  const on = mount({onRewind: jest.fn(), onFork: jest.fn(), canBranch: m => m.id !== '2'}, {copy: jest.fn()}).tree;
  hold(on, 0); // the reply, which the app says cannot be cut at
  expect(texts(on)).not.toContain('Rewind to here');
  hold(on, 1);
  expect(texts(on)).toEqual(expect.arrayContaining(['Rewind to here', 'Fork from here']));
});

test('a rewind asks first, then puts your own message back in the box', async () => {
  const onRewind = jest.fn();
  const {tree} = mount({onRewind});
  hold(tree, 1);
  tapMenu(tree, 'Rewind to here');
  expect(texts(tree)).toContain('Rewind to this message?');
  expect(onRewind).not.toHaveBeenCalled();
  await act(async () => byLabel(tree, 'Rewind').props.onPress());
  expect(onRewind).toHaveBeenCalledWith(MESSAGES[0]);
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('What is p95?');
});

test('a fork puts back what the app returns; a failure says why; a running turn stops it', async () => {
  const onFork = jest.fn().mockResolvedValueOnce({draft: 'edited'}).mockRejectedValueOnce(new Error('no session'));
  const {tree} = mount({onFork});
  hold(tree, 0);
  tapMenu(tree, 'Fork from here');
  expect(texts(tree)).toContain('Fork this conversation?');
  await act(async () => byLabel(tree, 'Fork').props.onPress());
  expect(tree.root.findByProps({accessibilityLabel: 'Message'}).props.value).toBe('edited');
  hold(tree, 0);
  tapMenu(tree, 'Fork from here');
  await act(async () => byLabel(tree, 'Fork').props.onPress());
  expect(texts(tree).join(' ')).toContain('Could not fork this chat: no session');

  const busy = mount({onFork: jest.fn(), busy: true}).tree;
  hold(busy, 0);
  tapMenu(busy, 'Fork from here');
  expect(texts(busy)).not.toContain('Fork this conversation?');
  expect(texts(busy).join(' ')).toContain('Stop the running turn before forking.');
});

test('tapping inline code opens its menu, and Copy code copies just the code', () => {
  const copy = jest.fn();
  const {tree} = mount({items: messageItems([{id: 'c1', role: 'assistant', text: 'Run `npm run dev` to start.'}])}, {copy});
  const code = tree.root.findAll(n => n.type === Text && n.props.children === 'npm run dev' && typeof n.props.onPress === 'function')[0];
  act(() => code.props.onPress());
  act(() => byLabel(tree, 'Copy code').props.onPress());
  expect(copy).toHaveBeenCalledWith('npm run dev');
});

test('a fenced code block has a copy icon at its top right, and copying takes the code alone', () => {
  const copy = jest.fn();
  const {tree} = mount({items: messageItems([{id: 'c1', role: 'assistant', text: 'Run it:\n\n```sh\nnpm run dev\n```\nDone.'}])}, {copy});
  const icons = tree.root.findAll(n => n.props.accessibilityLabel === 'Copy the code block' && typeof n.props.onPress === 'function');
  expect(icons.length).toBeGreaterThan(0);
  act(() => icons[0].props.onPress());
  act(() => byLabel(tree, 'Copy code').props.onPress());
  expect(copy).toHaveBeenCalledWith('npm run dev');
  // Without copy and share there is no menu, so no icon either.
  const plain = mount({items: messageItems([{id: 'c1', role: 'assistant', text: '```\nx = 1\n```'}])}).tree;
  expect(plain.root.findAll(n => n.props.accessibilityLabel === 'Copy the code block')).toHaveLength(0);
});

test('typing and dictating draw the composer, not the conversation', () => {
  const {tree} = mount();
  const before = mockMarkdownRenders;
  expect(before).toBeGreaterThan(0);
  for (const s of ['h', 'he', 'hel', 'hell', 'hello']) type(tree, s);
  expect(mockMarkdownRenders).toBe(before);
});

test('a poll that hands over the same words in fresh objects redraws nothing', () => {
  const SAME = {};
  const {tree, onSend} = mount({}, SAME);
  const before = mockMarkdownRenders;
  act(() =>
    tree.update(
      <ChatProvider services={SAME}>
        <ChatView items={messageItems(MESSAGES.map(m => ({...m})))} onSend={onSend} />
      </ChatProvider>,
    ),
  );
  expect(mockMarkdownRenders).toBe(before);
  // A changed reply is drawn again.
  act(() =>
    tree.update(
      <ChatProvider services={SAME}>
        <ChatView items={messageItems([MESSAGES[0], {...MESSAGES[1], text: 'Changed'}])} onSend={onSend} />
      </ChatProvider>,
    ),
  );
  expect(mockMarkdownRenders).toBe(before + 1);
});

function fakeListen() {
  const run: {heard?: ListenEvents; stop: jest.Mock} = {stop: jest.fn()};
  const listen = jest.fn(async (heard: ListenEvents) => {
    run.heard = heard;
    return run.stop;
  });
  return {listen, run};
}

const box = (tree: ReactTestRenderer) => tree.root.findByProps({accessibilityLabel: 'Message'}).props.value;

test('the mic is in the box only when the app lends listen', () => {
  expect(has(mount().tree, 'Dictate')).toBe(false);
  expect(has(mount({}, {listen: fakeListen().listen}).tree, 'Dictate')).toBe(true);
});

const heardNow = (tree: ReactTestRenderer) => {
  const flat = (c: any): string => [c].flat(9).map(x => (x?.props ? flat(x.props.children) : x || '')).join('');
  return flat(tree.root.findAll(n => n.type === Text && n.props.accessibilityLabel === 'Heard so far')[0].props.children);
};
const press = (tree: ReactTestRenderer, label: string) => act(async () => void byLabel(tree, label).props.onPress());

test('dictation shows the words as they come, and Stop puts them in the box', async () => {
  const {listen, run} = fakeListen();
  const {tree, onSend} = mount({}, {listen});
  type(tree, 'Note:');
  await press(tree, 'Dictate');
  act(() => run.heard!.partial('buy'));
  expect(heardNow(tree)).toBe('Note: buy');
  act(() => run.heard!.final('Buy milk.'));
  act(() => run.heard!.partial('and eggs'));
  expect(heardNow(tree)).toBe('Note: Buy milk. and eggs');
  // Tentative: the box itself is untouched, and nothing but the row's buttons ends it.
  expect(box(tree)).toBe('Note:');
  expect(run.stop).not.toHaveBeenCalled();
  await press(tree, 'Stop and edit');
  expect(run.stop).toHaveBeenCalledTimes(1);
  // The last words land after the stop, and are kept.
  act(() => run.heard!.final('And eggs, please.'));
  act(() => run.heard!.ended());
  expect(box(tree)).toBe('Note: Buy milk. And eggs, please.');
  expect(has(tree, 'Heard so far')).toBe(false);
  expect(onSend).not.toHaveBeenCalled();
});

test('X throws the words away and leaves the box as it was, while recording or finishing', async () => {
  const {listen, run} = fakeListen();
  const {tree} = mount({}, {listen});
  type(tree, 'Draft');
  for (const first of [null, 'Stop and edit']) {
    await press(tree, 'Dictate');
    act(() => run.heard!.final('Never mind.'));
    if (first) await press(tree, first);
    await press(tree, 'Cancel dictation');
    act(() => run.heard!.final('Late.'));
    act(() => run.heard!.ended());
    expect(box(tree)).toBe('Draft');
    expect(has(tree, 'Dictate')).toBe(true);
  }
  expect(run.stop).toHaveBeenCalled();
});

test('Send while recording waits for the last words, then sends the box and all of them once', async () => {
  const {listen, run} = fakeListen();
  const {tree, onSend} = mount({}, {listen});
  type(tree, 'Hi.');
  await press(tree, 'Dictate');
  act(() => run.heard!.partial('second'));
  await press(tree, 'Send');
  expect(run.stop).toHaveBeenCalledTimes(1);
  expect(onSend).not.toHaveBeenCalled();
  act(() => run.heard!.final('Second thing.'));
  await act(async () => run.heard!.ended());
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onSend).toHaveBeenCalledWith({text: 'Hi. Second thing.', attachments: []});
  expect(box(tree)).toBe('');
});

test('a slow transcriber holds Send up for a moment only; a lost one leaves the words to send again', async () => {
  jest.useFakeTimers();
  const {listen, run} = fakeListen();
  const {tree, onSend} = mount({}, {listen});
  await press(tree, 'Dictate');
  act(() => run.heard!.partial('as heard'));
  await press(tree, 'Send');
  await act(async () => void jest.advanceTimersByTime(1500));
  expect(onSend).toHaveBeenCalledWith({text: 'as heard', attachments: []});
  act(() => run.heard!.final('As heard.'));
  expect(box(tree)).toBe('');

  await press(tree, 'Dictate');
  act(() => run.heard!.partial('half a'));
  await press(tree, 'Send');
  await act(async () => run.heard!.ended('Lost the transcriber'));
  await act(async () => void jest.advanceTimersByTime(5000));
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(box(tree)).toBe('half a');
  expect(texts(tree)).toContain('Lost the transcriber');
  jest.useRealTimers();
});

test('a mic that will not open says why, and the box is back', async () => {
  const refused = jest.fn().mockRejectedValue(new Error('Microphone permission denied'));
  const {tree} = mount({}, {listen: refused});
  await press(tree, 'Dictate');
  expect(texts(tree)).toContain('Microphone permission denied');
  expect(has(tree, 'Dictate')).toBe(true);
});

test('leaving the page while recording keeps the words in the draft', async () => {
  const {listen, run} = fakeListen();
  const onDraftChange = jest.fn();
  const {tree} = mount({onDraftChange}, {listen});
  await press(tree, 'Dictate');
  act(() => run.heard!.final('Kept.'));
  mounted.splice(mounted.indexOf(tree), 1);
  act(() => tree.unmount());
  expect(run.stop).toHaveBeenCalled();
  expect(onDraftChange).toHaveBeenLastCalledWith('Kept.');
});

test('the waveform follows the sound, and drawing it leaves the words alone', async () => {
  const {listen, run} = fakeListen();
  const {tree} = mount({}, {listen});
  await press(tree, 'Dictate');
  const wave = tree.root.findAll(n => typeof n.type === 'string' && n.props.importantForAccessibility === 'no-hide-descendants' && !!n.props.onLayout)[0];
  act(() => wave.props.onLayout({nativeEvent: {layout: {width: 70}}}));
  for (let i = 0; i < 12; i++) act(() => run.heard!.level!(i === 11 ? 1 : 0));
  const bars = wave.children.map((b: any) => b.props.style.height);
  expect(bars).toHaveLength(10);
  expect(bars[9]).toBeGreaterThan(bars[0] * 5);
});

test('loudness: silence is 0, a quiet room near it, a loud voice near 1', () => {
  const pcm = (amp: number) => {
    const b = (globalThis as any).Buffer.alloc(3200);
    for (let i = 0; i < 1600; i++) b.writeInt16LE(Math.round(amp * Math.sin(i / 5)), i * 2);
    return b.toString('base64');
  };
  expect(loudness(pcm(0))).toBe(0);
  expect(loudness(pcm(60))).toBeLessThan(0.1);
  expect(loudness(pcm(2500))).toBeGreaterThan(0.4);
  expect(loudness(pcm(20000))).toBe(1);
});

test('realtimeListen speaks the transcriber protocol and keeps listening past a pause', async () => {
  const sockets: any[] = [];
  class FakeSocket {
    sent: string[] = [];
    onopen?: () => void;
    onmessage?: (e: {data: string}) => void;
    onerror?: () => void;
    onclose?: () => void;
    constructor(public url: string) {
      sockets.push(this);
    }
    send(m: string) {
      this.sent.push(m);
    }
    close() {}
  }
  (globalThis as any).WebSocket = FakeSocket;
  let chunk: (b: string) => void = () => {};
  const mic = {start: jest.fn(async (c: (b: string) => void) => void (chunk = c)), stop: jest.fn()};
  const heard = {partial: jest.fn(), final: jest.fn(), ended: jest.fn()};
  jest.useFakeTimers();
  const stop = await realtimeListen({url: 'ws://asr/realtime', mic})(heard);
  const ws = sockets[0];
  chunk('AAA'); // before the socket opens: held
  expect(ws.sent).toEqual([]);
  ws.onopen();
  expect(JSON.parse(ws.sent[0]).type).toBe('session.update');
  expect(ws.sent[1]).toContain('"audio":"AAA"');
  ws.onmessage({data: JSON.stringify({type: 'conversation.item.input_audio_transcription.text', text: 'hi 你好 there'})});
  expect(heard.partial).toHaveBeenLastCalledWith('hi there');
  ws.onmessage({data: JSON.stringify({type: 'conversation.item.input_audio_transcription.completed', text: 'Hi there.'})});
  expect(heard.final).toHaveBeenCalledWith('Hi there.');
  expect(heard.ended).not.toHaveBeenCalled();
  stop();
  expect(mic.stop).toHaveBeenCalled();
  expect(ws.sent.at(-1)).toBe('{"type":"session.finish"}');
  ws.onmessage({data: JSON.stringify({type: 'session.finished'})});
  expect(heard.ended).toHaveBeenCalledWith(undefined);
  jest.useRealTimers();
});

test('X while the mic opens cancels it, and the mic is stopped once it opens', async () => {
  let open!: (stop: () => void) => void;
  const stop = jest.fn();
  let heard!: ListenEvents;
  const listen = jest.fn((h: ListenEvents) => {
    heard = h;
    return new Promise<() => void>(r => (open = r));
  });
  const {tree} = mount({}, {listen});
  await press(tree, 'Dictate');
  await press(tree, 'Cancel dictation');
  expect(has(tree, 'Dictate')).toBe(true);
  await act(async () => open(stop));
  expect(stop).toHaveBeenCalled();
  act(() => heard.final('Ignored.'));
  expect(box(tree)).toBe('');
});

test('a listen that ends by itself keeps the words it heard, and says why', async () => {
  const {listen, run} = fakeListen();
  const {tree} = mount({}, {listen});
  await press(tree, 'Dictate');
  act(() => run.heard!.partial('half a'));
  act(() => run.heard!.ended('Lost the transcriber'));
  expect(box(tree)).toBe('half a');
  expect(texts(tree)).toContain('Lost the transcriber');
});

test('a long reply is parsed in blocks: never inside a fence, a list or a continuation', () => {
  const text = ['# Title', '', 'Para one.', '', '```', 'code', '', 'more code', '```', '', '- a', '', '- b', '', '  still b', '', 'Last.'].join('\n');
  const blocks = markdownBlocks(text);
  expect(blocks.join('\n')).toBe(text);
  expect(blocks.some(b => b.includes('code\n\nmore code'))).toBe(true);
  expect(blocks.some(b => b.includes('- a\n\n- b\n\n  still b'))).toBe(true);
  expect(blocks[0]).toBe('# Title\n');
  expect(blocks.at(-1)).toBe('Last.');
});

test('streaming a long reply parses only the block still growing', () => {
  const SAME = {};
  const long = Array.from({length: 12}, (_, i) => `Paragraph ${i} `.repeat(12)).join('\n\n');
  const at = (text: string) => (
    <ChatProvider services={SAME}>
      <ChatView items={messageItems([{id: '9', role: 'assistant', text}])} onSend={() => {}} />
    </ChatProvider>
  );
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(at(long));
  });
  mounted.push(tree);
  const before = mockMarkdownRenders;
  act(() => tree.update(at(long + ' and more')));
  expect(mockMarkdownRenders - before).toBe(1);
});


test('a listen stops only its own recording, once, even when it ends late', async () => {
  const sockets: any[] = [];
  (globalThis as any).WebSocket = class {
    sent: string[] = [];
    onopen?: () => void;
    onmessage?: (e: {data: string}) => void;
    onclose?: () => void;
    constructor() {
      sockets.push(this);
    }
    send(m: string) {
      this.sent.push(m);
    }
    close() {}
  };
  const offs = [jest.fn(), jest.fn()];
  let n = 0;
  const mic = {start: jest.fn(async () => offs[n++]), stop: jest.fn()};
  const heard = () => ({partial: jest.fn(), final: jest.fn(), ended: jest.fn()});
  jest.useFakeTimers();
  const first = await realtimeListen({url: 'ws://asr', mic})(heard());
  sockets[0].onopen();
  first();
  first();
  // Tapped off twice: one finish, one stop.
  expect(sockets[0].sent.filter((m: string) => m.includes('session.finish'))).toHaveLength(1);
  expect(offs[0]).toHaveBeenCalledTimes(1);
  // A new listen starts; the old one's late end touches nothing of it.
  await realtimeListen({url: 'ws://asr', mic})(heard());
  jest.advanceTimersByTime(5000);
  sockets[0].onclose?.();
  expect(offs[0]).toHaveBeenCalledTimes(1);
  expect(offs[1]).not.toHaveBeenCalled();
  expect(mic.stop).not.toHaveBeenCalled();
  jest.useRealTimers();
});

test('the menu copies a reply as it is now, not as it was when held', () => {
  const copy = jest.fn();
  const {tree} = mount({}, {copy});
  const reply = tree.root.findAll(n => n.props.accessibilityHint === 'Hold for actions' && typeof n.props.onLongPress === 'function');
  act(() => reply[0].props.onLongPress());
  // The reply streams on while the menu is open.
  act(() =>
    tree.update(
      <ChatProvider services={{copy}}>
        <ChatView items={messageItems([MESSAGES[0], {...MESSAGES[1], text: 'The value 95% of samples fall under, and more.'}])} onSend={() => {}} />
      </ChatProvider>,
    ),
  );
  jest.useFakeTimers();
  act(() => tree.root.findAll(n => n.props.accessibilityLabel === 'Copy' && n.props.onPress)[0].props.onPress());
  act(() => jest.runAllTimers());
  jest.useRealTimers();
  expect(copy).toHaveBeenCalledWith('The value 95% of samples fall under, and more.');
});

test('a single-answer question sends once, however fast it is tapped', () => {
  const onAnswer = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ChatProvider services={{}}>
        <QuestionCard questions={[{question: 'Which?', options: [{label: 'A'}, {label: 'B'}]} as ChatQuestion]} onAnswer={onAnswer} />
      </ChatProvider>,
    );
  });
  mounted.push(tree);
  const a = tree.root.findAll(n => n.props.accessibilityLabel === 'A' && typeof n.props.onPress === 'function')[0];
  act(() => a.props.onPress());
  act(() => a.props.onPress());
  expect(onAnswer).toHaveBeenCalledTimes(1);
});

test('leaving the page mid-sentence keeps the sentence in the draft', async () => {
  const {listen, run} = fakeListen();
  const seen: string[] = [];
  const {tree} = mount({onDraftChange: d => seen.push(d)}, {listen});
  await act(async () => byLabel(tree, 'Dictate').props.onPress());
  act(() => run.heard!.final('First.'));
  act(() => run.heard!.partial('and then'));
  act(() => tree.unmount());
  expect(seen[seen.length - 1]).toBe('First. and then');
  expect(run.stop).toHaveBeenCalled();
});

test('a message sent while a reply streams waits for it, and each reply sits under its own message', async () => {
  const xhrs: any[] = [];
  (globalThis as any).XMLHttpRequest = class {
    status = 200;
    responseText = '';
    onprogress?: () => void;
    onload?: () => void;
    onerror?: () => void;
    onabort?: () => void;
    body = '';
    open() {}
    setRequestHeader() {}
    send(b: string) {
      this.body = b;
      xhrs.push(this);
    }
    abort() {
      this.onabort?.();
    }
  };
  (globalThis as any).fetch = jest.fn(() => Promise.reject(new Error('offline')));
  const chunk = (t: string) => `data: ${JSON.stringify({choices: [{delta: {content: t}}]})}\n\n`;
  let hook!: ReturnType<typeof useGatewayChat>;
  function Probe() {
    hook = useGatewayChat({baseUrl: 'http://gw', app: 'test', model: 'm'});
    return null;
  }
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Probe />);
  });
  mounted.push(tree);
  await act(async () => {
    await hook.send({text: 'A'});
    await hook.send({text: 'B'});
  });
  // B waits: only A has gone, and nothing has come back yet.
  expect(xhrs).toHaveLength(1);
  await act(async () => {
    xhrs[0].responseText = chunk('reply A') + 'data: [DONE]\n\n';
    xhrs[0].onload();
    await Promise.resolve();
  });
  await act(async () => {
    await new Promise<void>(r => setTimeout(r, 0));
  });
  expect(xhrs).toHaveLength(2);
  const asked = JSON.parse(xhrs[1].body).messages.map((m: any) => m.content);
  expect(asked).toEqual(['A', 'reply A', 'B']);
  await act(async () => {
    xhrs[1].responseText = chunk('reply B') + 'data: [DONE]\n\n';
    xhrs[1].onload();
    await new Promise<void>(r => setTimeout(r, 0));
  });
  expect(hook.messages.map(m => m.text)).toEqual(['A', 'reply A', 'B', 'reply B']);
  expect(hook.busy).toBe(false);
});

test('several voices: a name, a face and a tag over a reply, drawn again only when they change', () => {
  const said = (tag: string, key: string): ChatMessage[] => [
    {id: '1', role: 'user', text: 'Have a look', author: {name: 'Nobody'}},
    {id: '2', role: 'assistant', text: 'It is slow', author: {name: 'Max', tag, alert: tag === 'Flag', avatar: <Text>{`face-${key}`}</Text>, avatarKey: key}},
  ];
  const {tree} = mount({items: messageItems(said('Result', 'a'))});
  expect(texts(tree)).toEqual(expect.arrayContaining(['Max', 'Result', 'face-a']));
  expect(texts(tree)).not.toContain('Nobody'); // your own message needs no name
  const show = (messages: ChatMessage[]) =>
    act(() =>
      tree.update(
        <ChatProvider services={{}}>
          <ChatView items={messageItems(messages)} onSend={() => {}} />
        </ChatProvider>,
      ),
    );
  const before = mockMarkdownRenders;
  show(said('Result', 'a')); // a poll: new objects, the same words
  expect(mockMarkdownRenders).toBe(before);
  show(said('Flag', 'b'));
  expect(texts(tree)).toEqual(expect.arrayContaining(['Flag', 'face-b']));
});

test('a completion can show a face', () => {
  const {tree} = mount({completions: d => (d.endsWith('@') ? [{label: '@Max', insert: '@Max ', at: d.length - 1, avatar: <Text>face</Text>}] : [])});
  const box = tree.root.findAll(n => typeof n.props.onChangeText === 'function')[0];
  act(() => box.props.onChangeText('Hey @'));
  expect(texts(tree)).toContain('face');
  act(() => byLabel(tree, '@Max').props.onPress());
  expect(tree.root.findAll(n => n.props.value === 'Hey @Max ').length).toBeGreaterThan(0);
});

test('a web address in a question is a link, and tapping it picks nothing', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const onAnswer = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<QuestionCard questions={[{question: 'Is http://100.77.220.87:4817 right?', options: [{label: 'Yes', description: 'As on https://a.com/b.'}, {label: 'No'}]}]} onAnswer={onAnswer} />);
  });
  for (const n of tree.root.findAllByType(Text).filter(x => x.props.accessibilityRole === 'link')) act(() => n.props.onPress());
  expect(open.mock.calls.map(c => c[0])).toEqual(['http://100.77.220.87:4817', 'https://a.com/b']);
  expect(onAnswer).not.toHaveBeenCalled();
  open.mockRestore();
  act(() => tree.unmount());
});

test('a bare web address is a link, in a reply and in your own message; a file name is not', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const links = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).filter(n => n.props.accessibilityRole === 'link');
  const {tree} = mount({
    items: messageItems([
      {id: '1', role: 'user', text: 'Is https://a.com/x_(y), up? See README.md'},
      {id: '2', role: 'assistant', text: 'It is on: **http://100.77.220.87:4817** (Tailscale on). See README.md, //x.com and `https://code.com`.'},
    ]),
  }, {copy: jest.fn()});
  const found = links(tree);
  expect(found).toHaveLength(2);
  for (const n of found) act(() => n.props.onPress());
  expect(open.mock.calls.map(c => c[0]).sort()).toEqual(['http://100.77.220.87:4817', 'https://a.com/x_(y)']);
  // Held, a link is the message: its menu opens, whose copy of the reply has no live links.
  open.mockClear();
  const reply = found.find(n => !String(n.props.children).includes('a.com'))!;
  act(() => reply.props.onLongPress());
  expect(texts(tree)).toContain('Copy');
  expect(links(tree)).toHaveLength(2);
  expect(open).not.toHaveBeenCalled();
  open.mockRestore();
});

test('pulling the chat left shows when each message was sent, and letting go hides it', () => {
  jest.useFakeTimers();
  const now = Math.floor(Date.now() / 1000);
  const {tree} = mount({items: messageItems([{...MESSAGES[0], at: now}, MESSAGES[1]])});
  const time = sentLabel(now).time;
  const pull = pullable(tree);
  expect(texts(tree)).not.toContain(time);

  // Down the list, or to the right: the list's own drag.
  expect(pull.claims(-20, 60)).toBe(false);
  expect(pull.claims(40, 0)).toBe(false);

  const before = mockMarkdownRenders;
  expect(pull.claims(-40, 5)).toBe(true);
  pull.grant();
  expect(texts(tree).filter(x => x === time)).toHaveLength(1); // the one with no time says nothing
  expect(mockMarkdownRenders).toBe(before);
  pull.release();
  act(() => jest.advanceTimersByTime(3000));
  expect(texts(tree)).not.toContain(time);
  jest.useRealTimers();
});

test('a chat with no times does not move', () => {
  const {tree} = mount();
  expect(pullable(tree).claims(-60, 0)).toBe(false);
});

test('a time names its day unless it was today', () => {
  const now = new Date(2026, 0, 1, 12, 0);
  const at = (...d: [number, number, number, number, number]) => sentLabel(new Date(...d).getTime() / 1000, now);
  expect(at(2026, 0, 1, 0, 5)).toEqual({time: '12:05 AM'});
  expect(at(2025, 11, 31, 15, 42)).toEqual({day: 'Yesterday', time: '3:42 PM'});
  expect(at(2025, 11, 3, 12, 0)).toEqual({day: "Dec 3 '25", time: '12:00 PM'});
});

/** The view that takes the sideways pull, moved by hand: one finger from (200, 300). */
function pullable(tree: ReactTestRenderer) {
  const view = tree.root.findAll(n => typeof n.type === 'string' && !!n.props.onMoveShouldSetResponderCapture)[0];
  let clock = 1;
  const event = (dx: number, dy: number, from = {x: 200, y: 300}) => {
    const t = ++clock;
    const bank = [{touchActive: true, startPageX: 200, startPageY: 300, startTimeStamp: 1, currentPageX: 200 + dx, currentPageY: 300 + dy, currentTimeStamp: t, previousPageX: from.x, previousPageY: from.y, previousTimeStamp: t - 1}];
    return {nativeEvent: {touches: [{}], timestamp: t}, persist() {}, touchHistory: {touchBank: bank, numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: t}};
  };
  return {
    claims: (dx: number, dy: number) => {
      view.props.onStartShouldSetResponderCapture(event(0, 0));
      return view.props.onMoveShouldSetResponderCapture(event(dx, dy));
    },
    grant: () => act(() => void view.props.onResponderGrant(event(-40, 0))),
    release: () => act(() => void view.props.onResponderRelease(event(-40, 0))),
  };
}

test('a layer keeps its height when its window says a bar less, and follows a keyboard', () => {
  expect(steadyHeight(0, 818)).toBe(818); // the first
  expect(steadyHeight(818, 866)).toBe(866); // the window's own
  expect(steadyHeight(866, 818)).toBe(866); // back to the first: a sheet would jump
  expect(steadyHeight(866, 560)).toBe(560); // a keyboard
  expect(steadyHeight(560, 866)).toBe(866); // and gone again
});

test("a reply is drawn without the harness's note about a picture; your own message keeps it", () => {
  const note = '[Image: original 2560x960, displayed at 2000x750. Multiply coordinates by 1.28 to map to original image.]';
  const {tree} = mount({
    items: messageItems([
      {id: '1', role: 'user', text: `What is ${note}?`},
      {id: '2', role: 'assistant', text: `${note}\n\nThe clip is at 10:30.`},
    ]),
  });
  const shown = texts(tree).join('|');
  expect(shown).toContain('The clip is at 10:30.');
  expect(shown.split('Multiply coordinates')).toHaveLength(2);
  expect(shown).toContain(`What is ${note}?`);
});

test('a picture in a reply opens full screen on a tap, when the app lends a viewer', async () => {
  const items = messageItems([{id: '2', role: 'assistant', text: 'The sheet:\n\n![sheet](http://a.test/sheet.jpg)'}]);
  const openImage = jest.fn();
  const {tree} = mount({items}, {openImage});
  await flush(); // the picture asks for its size, and is drawn again with it
  act(() => byLabel(tree, 'Open the picture').props.onPress());
  expect(openImage).toHaveBeenCalledWith({uri: 'http://a.test/sheet.jpg'});
  // Without a viewer the picture is drawn as before, and is no button.
  const plain = mount({items}).tree;
  await flush();
  expect(byLabel(plain, 'Open the picture')).toBeUndefined();
  expect(plain.root.findAll(n => n.props.source?.uri === 'http://a.test/sheet.jpg').length).toBeGreaterThan(0);
});
