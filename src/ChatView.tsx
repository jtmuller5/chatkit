import React, {memo, useCallback, useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {ActivityIndicator, FlatList, NativeModules, Platform, Pressable, ScrollView, Text, View, type ViewToken} from 'react-native';
import {ArrowDown, GitFork, History} from 'lucide-react-native';

import {Composer} from './Composer';
import {Anchor, MessageBubble} from './MessageBubble';
import {builtInActions, MessageMenu} from './MessageMenu';
import {effortName, ModelPicker, modelName} from './ModelPicker';
import {ModelLogo} from './ModelLogo';
import {PREVIOUS_ROOM, previousOwn, PreviousMessage} from './PreviousMessage';
import {Sheet} from './Sheet';
import {useKit} from './theme';
import {PulledRow, PullForTimes} from './Times';
import type {Attachment, Branched, ChatAuthor, ChatEffort, ChatItem, ChatMessage, ChatModel, Completion, MessageAction} from './types';

export type ChatViewProps = {
  /** The conversation, oldest first. `messageItems(messages)` makes it from plain messages. */
  items: ChatItem[];
  /** A turn is running: Send becomes Stop, and the working line shows. */
  busy?: boolean;
  /** What the working line says, or a node of the app's own (a live step). */
  working?: string | React.ReactNode;
  /** Send what was typed and staged. Throwing puts both back, with the error shown. */
  onSend: (input: {text: string; attachments: Attachment[]}) => Promise<void> | void;
  onStop?: () => void;
  /** The models to choose from. With none, or no [onModel], there is no chip. */
  models?: ChatModel[];
  model?: string;
  onModel?: (id: string) => void;
  /** Open the app's own picker from the chip (one with more than models in it) in place
   * of the built-in sheet. */
  onPickModel?: () => void;
  /** Words after the model's name on the chip: "high effort". */
  modelNote?: string;
  /** Whether the model thinks first: a brain on the chip, struck through for off. Use it in
   *  place of a note that says so in words. */
  modelThinking?: boolean;
  /**
   * How hard the model thinks: the levels to choose from, the one in force, and what to
   * do when another is picked. They show as a row of chips in the model sheet, and the
   * level's short name follows the model on the chip ("Opus · High"). With no [onEffort]
   * there is no row.
   */
  efforts?: ChatEffort[];
  effort?: string;
  onEffort?: (id: string) => void;
  /** The settings icon beside the chip. */
  onSettings?: () => void;
  /**
   * REWIND AND FORK, each on when the app gives its handler: "Rewind to here" and "Fork
   * from here" join the long-press menu, and each asks first. A rewind continues this chat
   * from the message, dropping what came after; a fork starts a new chat with everything
   * up to it and leaves this one as it is. Rewinding to (or forking at) your own message
   * cuts before it, so it can be edited and sent again: what the handler returns goes in
   * the box, and with nothing returned a rewind puts the message's own words there.
   * Neither is offered while a turn runs. Throwing shows why above the box.
   */
  onRewind?: (message: ChatMessage) => Promise<Branched> | Branched;
  onFork?: (message: ChatMessage) => Promise<Branched> | Branched;
  /** Which messages can be rewound to or forked at (all but failed ones, by default):
   * leave out what the server cannot cut at, such as words said mid-turn. */
  canBranch?: (message: ChatMessage) => boolean;
  /** More for the long-press menu, after Copy, Select text and Share (and Rewind, Fork). */
  messageActions?: (message: ChatMessage) => {quick?: MessageAction[]; actions?: MessageAction[]};
  placeholder?: string;
  /** Words already in the box when the chat opens: a message being edited after a rewind. */
  initialDraft?: string;
  autoFocus?: boolean;
  /** No + button, whatever pickers the app lends. */
  canAttach?: boolean;
  /** Shown in the middle when there are no items yet. */
  empty?: React.ReactNode;
  /** A line above the composer that needs the person: an error. */
  notice?: string | null;
  /**
   * What to offer for what is typed so far: slash commands after a `/`, files after an
   * `@`. Called on every change; an empty list shows nothing. A tap puts the
   * completion's `insert` in the box.
   */
  completions?: (draft: string) => Completion[];
  /** Told what is in the box whenever it changes: an app that fetches its completions
   * (the files after an `@`) asks its server from here. */
  onDraftChange?: (draft: string) => void;
  /** Pictures and files already staged when the chat opens: those of a message being
   * edited after a rewind. */
  initialAttachments?: Attachment[];
  /**
   * Names this conversation (the chat's id). Given, the chat remembers two things while
   * the app runs, so leaving the page and coming back loses neither: what was typed and
   * not sent, and messages that FAILED to send. Those stay in the list marked "Not
   * sent", with Retry and Delete, in place of being put back in the box.
   */
  chatKey?: string;
};

type Unsent = {id: string; text: string; attachments: Attachment[]; error: string; at: number};
// Kept for the life of the app, not on disk: a restart drops them.
const DRAFTS = new Map<string, string>();
const UNSENT = new Map<string, Unsent[]>();
let unsentNo = 0;
const NONE: Unsent[] = [];
/** How long after a send settles the list still follows what arrives. */
const FOLLOW_MS = 3000;
/** No scroll event for this long: the list's own glide is over (they come every 64 ms). */
const REST_MS = 160;

/** The space either side of the feed and the composer: their edges line up. */
export const GUTTER = 10;

export const messageItems = (messages: ChatMessage[]): ChatItem[] => messages.map(message => ({kind: 'message', message}));

/**
 * THE CHAT: the conversation, newest at the bottom, and the composer under it. The app
 * owns the data (it polls its server, or streams from the gateway with `useGatewayChat`)
 * and hands over what to show; this draws it and reports what the person did.
 */
export function ChatView({
  items,
  busy = false,
  working,
  onSend,
  onStop,
  models,
  model,
  onModel,
  onPickModel,
  modelNote,
  modelThinking,
  efforts,
  effort,
  onEffort,
  onSettings,
  messageActions,
  onRewind,
  onFork,
  canBranch,
  placeholder,
  initialDraft = '',
  autoFocus,
  canAttach,
  empty,
  notice,
  completions,
  onDraftChange,
  initialAttachments,
  chatKey,
}: ChatViewProps) {
  const {theme: t, services, insets} = useKit();
  const [draft, setDraft] = useState(() => (chatKey && DRAFTS.get(chatKey)) || initialDraft);
  const [staged, setStaged] = useState<Attachment[]>(initialAttachments ?? []);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const unsent = (chatKey && UNSENT.get(chatKey)) || NONE;
  const [failed, setFailed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [held, setHeld] = useState<{message: ChatMessage; anchor: Anchor} | null>(null);
  const [selecting, setSelecting] = useState<ChatMessage | null>(null);
  const [asking, setAsking] = useState<{kind: 'rewind' | 'fork'; message: ChatMessage} | null>(null);
  // What was just sent, shown at once: the app's own copy arrives when its server answers.
  const [sent, setSent] = useState<ChatMessage | null>(null);
  // Scrolled up from the newest message: offer the way back down.
  const [away, setAway] = useState(false);
  const list = useRef<FlatList<ChatItem>>(null);
  // At the newest message, more or less: the reader is glued to it while the
  // conversation grows. The scroll holder above keeps a read-back still while a reply
  // streams; this is for whole new rows, which it does not cover — the answer coming
  // back as a message, the next question arriving, and the like. Without it the newest
  // row is cut off by the composer until one scrolls by hand.
  const atBottom = useRef(true);
  const seenNewest = useRef('first');
  // GLUED TO THE NEWEST MESSAGE: from a send until shortly after it settles, and for a
  // moment after any new row that lands while the reader is at the bottom.
  //
  // ONE THING MOVES THE LIST (2026-12-25: "stuttery animations when submitting"). A row
  // that lands shifts the list by its height, and the list itself then glides back to the
  // bottom (`autoscrollToTopThreshold`). This used to answer every step of that glide with
  // a jump to the bottom, so the two fought and the messages shook. Now it only watches:
  // when the list has come to rest off the bottom (a glide cut short by the next row), it
  // is sent the rest of the way. Dragging the list lets go of it.
  const following = useRef(false);
  const followEnd = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const offset = useRef(0);
  // The message a "Previous message" tap is on its way to; see `pursue`.
  const goal = useRef<{key: string; left: number; moved: boolean; failed: boolean} | null>(null);
  const pursuing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dropGoal = useCallback(() => {
    if (pursuing.current != null) clearTimeout(pursuing.current);
    pursuing.current = undefined;
    goal.current = null;
  }, []);
  const toNewest = useCallback((animated: boolean) => list.current?.scrollToOffset({offset: 0, animated}), []);
  const settle = useCallback((gliding = false) => {
    // Only a glide on its way down puts it off: a streaming reply pushes the list up
    // again and again, and would put it off for good.
    if (resting.current != null) {
      if (!gliding) return;
      clearTimeout(resting.current);
    }
    resting.current = setTimeout(() => {
      resting.current = undefined;
      // Whatever the last scroll event said: they are throttled, and the last one is lost.
      if (following.current) toNewest(true);
    }, REST_MS);
  }, [toNewest]);
  const follow = useCallback(() => {
    dropGoal();
    if (followEnd.current != null) clearTimeout(followEnd.current);
    followEnd.current = undefined;
    following.current = true;
    atBottom.current = true;
    // Read from further up: there at once, before the sent row lands.
    if (offset.current > 0) toNewest(false);
    settle();
  }, [toNewest, settle, dropGoal]);
  const unfollow = useCallback(() => {
    dropGoal();
    if (followEnd.current != null) clearTimeout(followEnd.current);
    if (resting.current != null) clearTimeout(resting.current);
    resting.current = undefined;
    following.current = false;
  }, [dropGoal]);
  // The server's copy of the message and the start of the reply come a moment later.
  const followBriefly = useCallback(() => {
    if (followEnd.current != null) clearTimeout(followEnd.current);
    followEnd.current = undefined;
    if (following.current) followEnd.current = setTimeout(unfollow, FOLLOW_MS);
  }, [unfollow]);
  useEffect(() => unfollow, [chatKey, unfollow]);
  const resized = useCallback(() => {
    if (!following.current) return;
    settle();
    // A reply still growing is followed to its end. Not on the Mac, where scrolling back
    // with a wheel is no drag, and only the time running out lets go.
    if (followEnd.current != null && Platform.OS !== 'macos') followBriefly();
  }, [settle, followBriefly]);

  // The chat rides down with a closing keyboard, in an app built with chatkit-mic.
  useEffect(() => void NativeModules.ChatkitKeyboard?.watch?.(), []);

  const data = useMemo(() => {
    const all: ChatItem[] = sent ? [...items, {kind: 'message', message: sent}] : [...items];
    for (const u of unsent) all.push({kind: 'message', message: bubble(u.id, u.text, u.attachments, {sendError: u.error, at: u.at})});
    return all.reverse();
  }, [items, sent, unsent]);
  const offered = useMemo(() => completions?.(draft) ?? [], [completions, draft]);

  useEffect(() => {
    const key = data[0] ? (data[0].kind === 'message' ? `m-${data[0].message.id}` : data[0].key) : '';
    if (key === seenNewest.current) return;
    const mounted = seenNewest.current !== 'first';
    seenNewest.current = key;
    // The list opens at the newest message by itself; from then on, a reader at the
    // bottom is kept there when the newest row changes.
    if (!mounted || !(atBottom.current || following.current)) return;
    if (!following.current) {
      following.current = true;
      followBriefly();
    }
    settle();
  }, [data, settle, followBriefly]);

  const draftSeen = useRef(onDraftChange);
  draftSeen.current = onDraftChange;
  const keyNow = useRef(chatKey);
  keyNow.current = chatKey;
  // The draft the app was last told, so it hears each one once.
  const told = useRef<string | null>(null);
  const tell = (text: string) => {
    const said = `${keyNow.current ?? ''}\u0000${text}`;
    if (told.current === said) return;
    told.current = said;
    draftSeen.current?.(text);
  };
  useEffect(() => {
    if (chatKey) DRAFTS.set(chatKey, draft);
    tell(draft);
  }, [chatKey, draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Said at once, not only by the effect: a dictated sentence kept as the page closes
  // lands after the last render.
  const typed = useCallback((text: string) => {
    setDraft(text);
    if (keyNow.current) DRAFTS.set(keyNow.current, text);
    tell(text);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (heard?: string) => {
    const text = (heard ?? draft).trim();
    const attachments = staged;
    if (!text && !attachments.length) return;
    setDraft('');
    // Said here too, not only by the effect: a send that closes the page (a /clear)
    // can take this chat down before it is drawn empty.
    if (chatKey) DRAFTS.set(chatKey, '');
    tell('');
    setStaged([]);
    return deliver(text, attachments);
  };

  const forget = (u: Unsent) => {
    if (!chatKey) return;
    UNSENT.set(chatKey, (UNSENT.get(chatKey) ?? []).filter(x => x !== u));
    redraw();
  };

  const sends = useRef(0);
  const deliver = async (text: string, attachments: Attachment[]) => {
    const mine = ++sends.current;
    const at = Date.now() / 1000;
    setFailed(null);
    setSent(bubble('sending', text, attachments, {pending: true, at}));
    follow();
    try {
      await onSend({text, attachments});
      setSent(null);
    } catch (e) {
      setSent(null);
      const why = e instanceof Error ? e.message : String(e);
      if (chatKey) {
        // Nothing was sent. The message stays in the list, marked, with the reason
        // under it and a way to send it again.
        UNSENT.set(chatKey, [...(UNSENT.get(chatKey) ?? []), {id: `unsent-${++unsentNo}`, text, attachments, error: why, at}]);
        redraw();
        return;
      }
      // With nowhere to keep it, what was typed comes back, unless something newer was
      // typed since.
      setDraft(d => d || text);
      setStaged(s => (s.length ? s : attachments));
      setFailed(why);
    } finally {
      // A newer send still on its way keeps its own hold on the list.
      if (sends.current === mine) followBriefly();
    }
  };

  /** Retry sends it again as it was: the same words, the same pictures. */
  const unsentActions = (m: ChatMessage) => {
    const u = m.sendError != null ? unsent.find(x => x.id === m.id) : undefined;
    if (!u) return {};
    return {
      onRetry: () => {
        forget(u);
        deliver(u.text, u.attachments);
      },
      onDiscard: () => forget(u),
    };
  };

  // What the feed is handed stays the same object from render to render, so typing (and
  // dictation) redraws the composer and not the conversation (2026-12-20).
  const live = useRef({unsentActions, services});
  live.current = {unsentActions, services};
  // Resolved when tapped, not when drawn: a row kept from an earlier render still retries
  // with the app's newest onSend.
  const unsentFor = useCallback((m: ChatMessage) => {
    if (m.sendError == null || !live.current.unsentActions(m).onRetry) return {};
    return {onRetry: () => live.current.unsentActions(m).onRetry?.(), onDiscard: () => live.current.unsentActions(m).onDiscard?.()};
  }, []);
  const hold = useCallback((message: ChatMessage, anchor: Anchor) => {
    live.current.services.haptic?.();
    setHeld({message, anchor});
  }, []);
  const awayNow = useRef(false);
  const scrolled = useCallback((y: number) => {
    const gliding = y < offset.current;
    offset.current = y;
    if (goal.current) {
      goal.current.moved = true;
      arrive.current();
    }
    if (following.current) {
      if (y > 0) settle(gliding);
      y = 0;
    }
    atBottom.current = y < 48;
    const far = y > 320;
    if (far !== awayNow.current) {
      awayNow.current = far;
      setAway(far);
    }
  }, [settle]);

  // THE PERSON'S PREVIOUS MESSAGE, above what is on screen. The highest row is kept in a
  // ref, and only there being one or not is state: scrolling draws nothing.
  const topRow = useRef<string | null>(null);
  const rows = useRef(data);
  rows.current = data;
  const [hasPrevious, setHasPrevious] = useState(false);
  const seen = useCallback((top: string | null) => {
    topRow.current = top;
    setHasPrevious(previousOwn(rows.current, top, keyOf) >= 0);
  }, []);
  useEffect(() => setHasPrevious(previousOwn(data, topRow.current, keyOf) >= 0), [data]);
  // GOING THERE TAKES MORE THAN ONE SCROLL: a row laid out on the way shifts the list, and
  // that cancels an animated scroll; a row far up is not laid out at all yet. So each time
  // the list comes to rest it is sent again, until a scroll moves nothing: it is there.
  const pursue = useCallback(() => {
    const g = goal.current;
    if (!g) return;
    const index = rows.current.findIndex(it => keyOf(it) === g.key);
    if (index < 0 || g.left-- <= 0) return dropGoal();
    g.moved = g.failed = false;
    arrive.current();
    list.current?.scrollToIndex({index, viewPosition: 1, viewOffset: -PREVIOUS_ROOM, animated: true});
  }, [dropGoal]);
  const arrive = useRef(() => {});
  arrive.current = () => {
    if (pursuing.current != null) clearTimeout(pursuing.current);
    pursuing.current = setTimeout(() => (goal.current?.moved || goal.current?.failed ? pursue() : dropGoal()), REST_MS);
  };
  const notYet = useCallback(({highestMeasuredFrameIndex: near}: {highestMeasuredFrameIndex: number}) => {
    if (!goal.current || near < 0) return;
    goal.current.failed = true;
    list.current?.scrollToIndex({index: near, viewPosition: 1, animated: false});
  }, []);
  const toPrevious = useCallback(() => {
    const index = previousOwn(rows.current, topRow.current, keyOf);
    if (index < 0) return;
    unfollow();
    goal.current = {key: keyOf(rows.current[index]), left: 12, moved: false, failed: false};
    pursue();
  }, [unfollow, pursue]);

  // The held message as it is now: a reply still streaming is copied whole, not as it
  // was at the press.
  const heldNow = useMemo(() => {
    if (!held) return null;
    for (const it of data) if (it.kind === 'message' && it.message.id === held.message.id) return it.message;
    return null; // gone (a rewind, another chat): the menu closes
  }, [held, data]);
  useEffect(() => setHeld(null), [chatKey]);
  const menu = useMemo(() => {
    if (!heldNow) return {quick: [], actions: []};
    const base = builtInActions(heldNow, services, setSelecting);
    const m = heldNow;
    const cut = !m.failed && (canBranch?.(m) ?? true);
    const branch: MessageAction[] = [
      ...(onRewind && cut ? [{icon: History, label: 'Rewind to here', onPress: () => ask('rewind', m)}] : []),
      ...(onFork && cut ? [{icon: GitFork, label: 'Fork from here', onPress: () => ask('fork', m)}] : []),
    ];
    const more = messageActions?.(m) ?? {};
    return {quick: [...base.quick, ...(more.quick ?? [])], actions: [...base.actions, ...branch, ...(more.actions ?? [])]};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldNow, services, messageActions, onRewind, onFork, canBranch, busy]);

  // A running turn is stopped first: cutting under it would lose what it is writing.
  const ask = (kind: 'rewind' | 'fork', message: ChatMessage) =>
    busy ? setFailed(`Stop the running turn before ${kind === 'fork' ? 'forking' : 'rewinding'}.`) : setAsking({kind, message});
  const branchTo = async () => {
    const a = asking;
    setAsking(null);
    if (!a) return;
    setFailed(null);
    try {
      const back = await (a.kind === 'fork' ? onFork : onRewind)?.(a.message);
      const words = back?.draft ?? (a.kind === 'rewind' && a.message.role === 'user' ? a.message.text : undefined);
      if (words != null) setDraft(words);
      if (back?.attachments) setStaged(back.attachments);
    } catch (e) {
      setFailed(`Could not ${a.kind} this chat: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const note = modelNote || (onEffort ? effortName(efforts, effort) : '');
  const chip = (onModel || onPickModel) && models?.length ? modelName(models, model) + (note ? ` · ${note}` : '') : undefined;
  const line = failed || notice;

  const blank = items.length === 0 && !busy && !sent && !unsent.length && !!empty;
  // With no list there is nothing to scroll back to: the jump button goes with it.
  useEffect(() => {
    if (blank) {
      awayNow.current = false;
      atBottom.current = true;
      setAway(false);
    }
  }, [blank]);

  return (
    <View style={{flex: 1, backgroundColor: t.bg, overflow: 'hidden'}}>
      {/* Moved as one by chatkit-mic's ChatkitKeyboard while the keyboard closes; what it
          pushes past the top is cut off by the view above. */}
      <View nativeID="chatkit-chat" collapsable={false} style={{flex: 1}}>
      {blank ? (
        <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24}}>{empty}</View>
      ) : (
        <Feed
          list={list}
          data={data}
          busy={busy}
          working={working}
          onHold={hold}
          unsentActions={unsentFor}
          onScroll={scrolled}
          onTopRow={seen}
          onNotYet={notYet}
          onDrag={unfollow}
          onResize={resized}
        />
      )}
      {away && hasPrevious && !blank && <PreviousMessage onPress={toPrevious} />}
      <View style={{paddingHorizontal: GUTTER, paddingTop: 6, paddingBottom: insets.bottom + 8}}>
        {away && !blank && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Newest message"
            hitSlop={6}
            onPress={() => {
              dropGoal();
              toNewest(true);
            }}
            style={{position: 'absolute', right: 14, top: -46, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, elevation: 3}}>
            <ArrowDown color={t.text} size={19} strokeWidth={2.25} />
          </Pressable>
        )}
        {offered.length > 0 && (
          <View style={{maxHeight: 232, marginBottom: 6, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, overflow: 'hidden'}}>
            <ScrollView keyboardShouldPersistTaps="handled">
              {offered.map(c => (
                <Pressable
                  key={`${c.at ?? ''}:${c.insert}`}
                  accessibilityRole="button"
                  accessibilityLabel={c.label}
                  // With a place given, only the word the draft ends with is completed.
                  onPress={() => setDraft(d => (c.at == null ? c.insert : d.slice(0, c.at) + c.insert))}
                  style={({pressed}) => ({flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 9, backgroundColor: pressed ? t.surfaceHigh : 'transparent'})}>
                  {c.avatar ? <View style={{marginRight: 10}}>{c.avatar}</View> : !!c.icon && <c.icon color={t.muted} size={18} strokeWidth={2} style={{marginRight: 10}} />}
                  <View style={{flex: 1}}>
                    <Text numberOfLines={1} style={{color: t.text, fontSize: 15, fontWeight: '600'}}>
                      {c.label}
                    </Text>
                    {!!c.detail && (
                      <Text numberOfLines={2} style={{color: t.muted, fontSize: 13, marginTop: 1}}>
                        {c.detail}
                      </Text>
                    )}
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
        {!!line && <NoticeLine text={line} />}
        <View nativeID="chatkit-composer" collapsable={false}>
        <Composer
          value={draft}
          onChangeText={typed}
          attachments={staged}
          onAttachments={setStaged}
          busy={busy}
          onSend={send}
          onStop={onStop}
          modelLabel={chip}
          modelThinking={chip ? modelThinking : undefined}
          modelLogo={chip ? <ModelLogo model={models?.find(m => m.id === (model ?? ''))} /> : undefined}
          onPickModel={chip ? onPickModel ?? (() => setPicking(true)) : undefined}
          onSettings={onSettings}
          placeholder={placeholder}
          autoFocus={autoFocus}
          canAttach={canAttach}
        />
        </View>
      </View>
      </View>
      {!!onModel && !onPickModel && !!models?.length && (
        <ModelPicker open={picking} onClose={() => setPicking(false)} models={models} selected={model} onSelect={onModel} efforts={efforts} effort={effort} onEffort={onEffort} />
      )}
      <MessageMenu message={heldNow} anchor={held?.anchor ?? null} quick={menu.quick} actions={menu.actions} onClose={() => setHeld(null)} />
      <BranchSheet asking={asking} onCancel={() => setAsking(null)} onGo={branchTo} />
      <Sheet open={!!selecting} onClose={() => setSelecting(null)} title="Select text">
        <Text selectable style={{color: t.text, fontSize: 16, lineHeight: 23, paddingHorizontal: 16, paddingVertical: 8}}>
          {selecting?.text}
        </Text>
      </Sheet>
    </View>
  );
}

type FeedProps = {
  list: React.RefObject<FlatList<ChatItem> | null>;
  data: ChatItem[];
  busy: boolean;
  working?: string | React.ReactNode;
  onHold: (message: ChatMessage, anchor: Anchor) => void;
  unsentActions: (m: ChatMessage) => {onRetry?: () => void; onDiscard?: () => void};
  onScroll: (y: number) => void;
  /** The key of the highest row on screen, whenever it changes. */
  onTopRow: (key: string | null) => void;
  /** A row scrolled to is not laid out yet; the highest that is. */
  onNotYet: (info: {highestMeasuredFrameIndex: number}) => void;
  onDrag: () => void;
  onResize: () => void;
};

const keyOf = (item: ChatItem) => (item.kind === 'message' ? `m-${item.message.id}` : item.key);

/**
 * THE CONVERSATION. Memoized, with every handler it is given kept stable, so nothing
 * typed or dictated in the composer draws it again; and each message is memoized by
 * what it shows (`MessageBubble`), so a poll that hands over fresh objects for the same
 * words redraws only what changed.
 */
const Feed = memo(function Feed({list, data, busy, working, onHold, unsentActions, onScroll, onTopRow, onNotYet, onDrag, onResize}: FeedProps) {
  const viewed = useCallback(
    ({viewableItems}: {viewableItems: ViewToken<ChatItem>[]}) => {
      let top: ViewToken<ChatItem> | null = null;
      for (const v of viewableItems) if (v.index != null && (top?.index == null || v.index > top.index)) top = v;
      onTopRow(top ? keyOf(top.item) : null);
    },
    [onTopRow],
  );
  const renderItem = useCallback(
    ({item}: {item: ChatItem}) =>
      item.kind === 'message' ? (
        <PulledRow at={item.message.at}>
          <Row message={item.message} onHold={onHold} unsentActions={unsentActions} />
        </PulledRow>
      ) : (
        <PulledRow>{item.render()}</PulledRow>
      ),
    [onHold, unsentActions],
  );
  const timed = useMemo(() => data.some(it => it.kind === 'message' && !!it.message.at), [data]);
  return (
    <PullForTimes enabled={timed}>
    <FlatList
      ref={list}
      data={data}
      inverted
      // Inverted: the newest message is at offset 0.
      onScroll={e => onScroll(e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={64}
      onScrollBeginDrag={onDrag}
      onViewableItemsChanged={viewed}
      viewabilityConfig={ANY_OF_IT}
      onScrollToIndexFailed={onNotYet}
      onContentSizeChange={onResize}
      keyExtractor={keyOf}
      keyboardShouldPersistTaps="handled"
      // READING BACK WHILE A REPLY STREAMS (2026-12-05: "when I try to scroll up
      // when it's streaming it is jumpy"). The list is inverted, so a growing newest
      // message pushed everything above it up the screen. Now the first visible message
      // that is not the newest holds its place while the newest grows, and the list only
      // follows the stream when it is already at the bottom (within 48 px).
      maintainVisibleContentPosition={{minIndexForVisible: 1, autoscrollToTopThreshold: 48}}
      // A long chat opens fast: the newest screenful first, the rest drawn in small
      // batches as it is scrolled to, and rows far off screen let go (2026-12-20).
      initialNumToRender={10}
      maxToRenderPerBatch={8}
      updateCellsBatchingPeriod={40}
      windowSize={11}
      // The feed has the composer tile's edges: the same 10 px gutter, and the rows
      // add none of their own (2026-12-03).
      contentContainerStyle={FEED_PAD}
      ListHeaderComponent={busy ? <PulledRow><Working label={working} /></PulledRow> : null}
      renderItem={renderItem}
    />
    </PullForTimes>
  );
});

/** A row counts as on screen with any of it showing. */
const ANY_OF_IT = {itemVisiblePercentThreshold: 0, minimumViewTime: 0};

const FEED_PAD = {paddingVertical: 10, paddingHorizontal: GUTTER};

/** One message in the feed: held for the menu unless it is on its way or failed to send. */
const Row = memo(function Row({message, onHold, unsentActions}: {message: ChatMessage; onHold: FeedProps['onHold']; unsentActions: FeedProps['unsentActions']}) {
  const quiet = message.pending || message.sendError != null;
  return <MessageBubble message={message} {...unsentActions(message)} onLongPress={quiet ? undefined : onHold} />;
}, (a, b) => a.onHold === b.onHold && a.unsentActions === b.unsentActions && sameMessage(a.message, b.message));

/** Two messages that draw the same: the same words, pictures, files and marks. */
export function sameMessage(a: ChatMessage, b: ChatMessage): boolean {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.role === b.role &&
    a.text === b.text &&
    a.caption === b.caption &&
    sameAuthor(a.author, b.author) &&
    !!a.failed === !!b.failed &&
    !!a.pending === !!b.pending &&
    a.sendError === b.sendError &&
    sameList(a.images, b.images, (x, y) => x.uri === y.uri && sameHeaders(x.headers, y.headers)) &&
    sameList(a.files, b.files, (x, y) => x.name === y.name)
  );
}

function sameAuthor(a?: ChatAuthor, b?: ChatAuthor) {
  if (a === b) return true;
  return a?.name === b?.name && a?.color === b?.color && a?.avatarKey === b?.avatarKey && a?.tag === b?.tag && !!a?.alert === !!b?.alert;
}

function sameHeaders(a?: Record<string, string>, b?: Record<string, string>) {
  if (a === b) return true;
  const x = Object.keys(a ?? {});
  return x.length === Object.keys(b ?? {}).length && x.every(k => a![k] === b?.[k]);
}

function sameList<T>(a: T[] | undefined, b: T[] | undefined, eq: (x: T, y: T) => boolean) {
  const x = a ?? [];
  const y = b ?? [];
  return x.length === y.length && x.every((v, i) => eq(v, y[i]));
}

/** A message as it looks before the server has it: what was typed, with what was staged. */
const bubble = (id: string, text: string, attachments: Attachment[], more: Partial<ChatMessage>): ChatMessage => ({
  id,
  role: 'user',
  text,
  images: attachments.filter(a => a.kind === 'image').map(a => ({uri: a.uri})),
  files: attachments.filter(a => a.kind === 'file').map(a => ({name: a.name})),
  ...more,
});

/** Asked before a rewind or a fork: what it does, Cancel, and the action. */
function BranchSheet({asking, onCancel, onGo}: {asking: {kind: 'rewind' | 'fork'; message: ChatMessage} | null; onCancel: () => void; onGo: () => void}) {
  const {theme: t} = useKit();
  // Kept while the sheet slides away, so its words do not go blank as it closes.
  const last = useRef(asking);
  if (asking) last.current = asking;
  const a = asking ?? last.current;
  const fork = a?.kind === 'fork';
  const mine = a?.message.role === 'user';
  const body = fork
    ? mine
      ? 'A new chat gets everything before this message, with the message ready to edit and send. This chat stays as it is.'
      : 'A new chat gets the conversation up to and including this reply, and carries on from there. This chat stays as it is.'
    : (mine ? 'Continue from before this message, with it in the box to edit and send. ' : 'Continue from this reply. ') +
      'Everything after it is dropped. Rewinding does not undo files, commands or other actions.';
  const button = (label: string, onPress: () => void, main: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: main ? t.accent : t.surfaceHigh}}>
      <Text numberOfLines={1} style={{color: main ? t.onAccent : t.text, fontSize: 15, fontWeight: '600'}}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <Sheet open={!!asking} onClose={onCancel} title={fork ? 'Fork this conversation?' : 'Rewind to this message?'}>
      <Text style={{color: t.muted, fontSize: 15, lineHeight: 21, paddingHorizontal: 16, paddingTop: 4}}>{body}</Text>
      <View style={{flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8}}>
        {button('Cancel', onCancel, false)}
        {button(fork ? 'Fork' : 'Rewind', onGo, true)}
      </View>
    </Sheet>
  );
}

/** The line under the newest message while a turn runs. */
function Working({label}: {label?: string | React.ReactNode}) {
  const {theme: t} = useKit();
  if (label && typeof label !== 'string') return <>{label}</>;
  return (
    <View style={{flexDirection: 'row', alignItems: 'center', paddingVertical: 8}}>
      <ActivityIndicator size="small" color={t.accent} />
      <Text numberOfLines={1} style={{color: t.muted, fontSize: 14, marginLeft: 10, flexShrink: 1}}>
        {label || 'Working…'}
      </Text>
    </View>
  );
}

/**
 * The line above the composer that needs the person (an error). Three lines until tapped;
 * then all of it, selectable, with Copy (when the app lends `copy`) and Less, so an error
 * longer than the screen can be read whole and passed on (2026-12-04).
 */
function NoticeLine({text}: {text: string}) {
  const {theme: t, services} = useKit();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [text]);
  return (
    <View style={{paddingHorizontal: 8, paddingBottom: 6}}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? 'The whole message' : 'Show the whole message'}
        onPress={() => !open && setOpen(true)}
        onLongPress={() => services.copy?.(text)}>
        <ScrollView style={{maxHeight: open ? 240 : undefined}} scrollEnabled={open} nestedScrollEnabled>
          <Text selectable={open} numberOfLines={open ? undefined : 3} style={{color: t.error, fontSize: 13, lineHeight: 18}}>
            {text}
          </Text>
        </ScrollView>
      </Pressable>
      {open && (
        <View style={{flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4}}>
          {!!services.copy && (
            <Pressable accessibilityRole="button" accessibilityLabel="Copy the message" hitSlop={6} onPress={() => services.copy?.(text)} style={{paddingHorizontal: 10, paddingVertical: 4}}>
              <Text style={{color: t.accent, fontSize: 13, fontWeight: '600'}}>Copy</Text>
            </Pressable>
          )}
          <Pressable accessibilityRole="button" accessibilityLabel="Show less" hitSlop={6} onPress={() => setOpen(false)} style={{paddingHorizontal: 10, paddingVertical: 4}}>
            <Text style={{color: t.accent, fontSize: 13, fontWeight: '600'}}>Less</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
