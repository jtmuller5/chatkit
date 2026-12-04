import React, {useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {ActivityIndicator, FlatList, Pressable, ScrollView, Text, View} from 'react-native';
import {ArrowDown} from 'lucide-react-native';

import {Composer} from './Composer';
import {Anchor, MessageBubble} from './MessageBubble';
import {builtInActions, MessageMenu} from './MessageMenu';
import {effortName, ModelPicker, modelName} from './ModelPicker';
import {ModelLogo} from './ModelLogo';
import {Sheet} from './Sheet';
import {useKit} from './theme';
import type {Attachment, ChatEffort, ChatItem, ChatMessage, ChatModel, Completion, MessageAction} from './types';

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
  /** Words after the model's name on the chip: "thinking low". */
  modelNote?: string;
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
  /** More for the long-press menu, after Copy, Select text and Share: fork, rewind… */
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

type Unsent = {id: string; text: string; attachments: Attachment[]; error: string};
// Kept for the life of the app, not on disk: a restart drops them.
const DRAFTS = new Map<string, string>();
const UNSENT = new Map<string, Unsent[]>();
let unsentNo = 0;
const NONE: Unsent[] = [];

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
  efforts,
  effort,
  onEffort,
  onSettings,
  messageActions,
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
  // What was just sent, shown at once: the app's own copy arrives when its server answers.
  const [sent, setSent] = useState<ChatMessage | null>(null);
  // Scrolled up from the newest message: offer the way back down.
  const [away, setAway] = useState(false);
  const list = useRef<FlatList<ChatItem>>(null);

  const data = useMemo(() => {
    const all: ChatItem[] = sent ? [...items, {kind: 'message', message: sent}] : [...items];
    for (const u of unsent) all.push({kind: 'message', message: bubble(u.id, u.text, u.attachments, {sendError: u.error})});
    return all.reverse();
  }, [items, sent, unsent]);
  const offered = useMemo(() => completions?.(draft) ?? [], [completions, draft]);

  const draftSeen = useRef(onDraftChange);
  draftSeen.current = onDraftChange;
  useEffect(() => {
    if (chatKey) DRAFTS.set(chatKey, draft);
    draftSeen.current?.(draft);
  }, [chatKey, draft]);

  const send = () => {
    const text = draft.trim();
    const attachments = staged;
    if (!text && !attachments.length) return;
    setDraft('');
    // Said here too, not only by the effect: a send that closes the page (a /clear)
    // can take this chat down before it is drawn empty.
    if (chatKey) DRAFTS.set(chatKey, '');
    setStaged([]);
    return deliver(text, attachments);
  };

  const forget = (u: Unsent) => {
    if (!chatKey) return;
    UNSENT.set(chatKey, (UNSENT.get(chatKey) ?? []).filter(x => x !== u));
    redraw();
  };

  const deliver = async (text: string, attachments: Attachment[]) => {
    setFailed(null);
    setSent(bubble('sending', text, attachments, {pending: true}));
    list.current?.scrollToOffset({offset: 0, animated: true});
    try {
      await onSend({text, attachments});
      setSent(null);
    } catch (e) {
      setSent(null);
      const why = e instanceof Error ? e.message : String(e);
      if (chatKey) {
        // Nothing was sent. The message stays in the list, marked, with the reason
        // under it and a way to send it again.
        UNSENT.set(chatKey, [...(UNSENT.get(chatKey) ?? []), {id: `unsent-${++unsentNo}`, text, attachments, error: why}]);
        redraw();
        return;
      }
      // With nowhere to keep it, what was typed comes back, unless something newer was
      // typed since.
      setDraft(d => d || text);
      setStaged(s => (s.length ? s : attachments));
      setFailed(why);
    }
  };

  /** Retry sends it again as it was: the same words, the same pictures. */
  const unsentActions = (m: ChatMessage) => {
    const u = m.sendError != null ? unsent.find(x => x.id === m.id) : undefined;
    if (!u) return {};
    return {
      onRetry: () => {
        forget(u);
        list.current?.scrollToOffset({offset: 0, animated: true});
        deliver(u.text, u.attachments);
      },
      onDiscard: () => forget(u),
    };
  };

  const menu = useMemo(() => {
    if (!held) return {quick: [], actions: []};
    const base = builtInActions(held.message, services, setSelecting);
    const more = messageActions?.(held.message) ?? {};
    return {quick: [...base.quick, ...(more.quick ?? [])], actions: [...base.actions, ...(more.actions ?? [])]};
  }, [held, services, messageActions]);

  const note = modelNote || (onEffort ? effortName(efforts, effort) : '');
  const chip = (onModel || onPickModel) && models?.length ? modelName(models, model) + (note ? ` · ${note}` : '') : undefined;
  const line = failed || notice;

  return (
    <View style={{flex: 1, backgroundColor: t.bg}}>
      {items.length === 0 && !busy && !sent && !unsent.length && empty ? (
        <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24}}>{empty}</View>
      ) : (
        <FlatList
          ref={list}
          data={data}
          inverted
          // Inverted: the newest message is at offset 0.
          onScroll={e => setAway(e.nativeEvent.contentOffset.y > 320)}
          scrollEventThrottle={64}
          keyExtractor={item => (item.kind === 'message' ? `m-${item.message.id}` : item.key)}
          keyboardShouldPersistTaps="handled"
          // The feed has the composer tile's edges: the same 10 px gutter, and the rows
          // add none of their own (Joe, 2026-12-03).
          contentContainerStyle={{paddingVertical: 10, paddingHorizontal: GUTTER}}
          ListHeaderComponent={busy ? <Working label={working} /> : null}
          renderItem={({item}) =>
            item.kind === 'message' ? (
              <MessageBubble
                message={item.message}
                {...unsentActions(item.message)}
                onLongPress={
                  item.message.pending || item.message.sendError != null
                    ? undefined
                    : (message, anchor) => {
                        services.haptic?.();
                        setHeld({message, anchor});
                      }
                }
              />
            ) : (
              <>{item.render()}</>
            )
          }
        />
      )}
      <View style={{paddingHorizontal: GUTTER, paddingTop: 6, paddingBottom: insets.bottom + 8}}>
        {away && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Newest message"
            hitSlop={6}
            onPress={() => list.current?.scrollToOffset({offset: 0, animated: true})}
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
                  {!!c.icon && <c.icon color={t.muted} size={18} strokeWidth={2} style={{marginRight: 10}} />}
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
        <Composer
          value={draft}
          onChangeText={setDraft}
          attachments={staged}
          onAttachments={setStaged}
          busy={busy}
          onSend={send}
          onStop={onStop}
          modelLabel={chip}
          modelLogo={chip ? <ModelLogo model={models?.find(m => m.id === (model ?? ''))} /> : undefined}
          onPickModel={chip ? onPickModel ?? (() => setPicking(true)) : undefined}
          onSettings={onSettings}
          placeholder={placeholder}
          autoFocus={autoFocus}
          canAttach={canAttach}
        />
      </View>
      {!!onModel && !onPickModel && !!models?.length && (
        <ModelPicker open={picking} onClose={() => setPicking(false)} models={models} selected={model} onSelect={onModel} efforts={efforts} effort={effort} onEffort={onEffort} />
      )}
      <MessageMenu message={held?.message ?? null} anchor={held?.anchor ?? null} quick={menu.quick} actions={menu.actions} onClose={() => setHeld(null)} />
      <Sheet open={!!selecting} onClose={() => setSelecting(null)} title="Select text">
        <Text selectable style={{color: t.text, fontSize: 16, lineHeight: 23, paddingHorizontal: 16, paddingVertical: 8}}>
          {selecting?.text}
        </Text>
      </Sheet>
    </View>
  );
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
 * longer than the screen can be read whole and passed on (Joe, 2026-12-04).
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
