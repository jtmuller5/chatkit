import React, {useMemo, useState} from 'react';
import {ActivityIndicator, FlatList, Text, View} from 'react-native';

import {Composer} from './Composer';
import {Anchor, MessageBubble} from './MessageBubble';
import {builtInActions, MessageMenu} from './MessageMenu';
import {ModelPicker, modelName} from './ModelPicker';
import {Sheet} from './Sheet';
import {useKit} from './theme';
import type {Attachment, ChatItem, ChatMessage, ChatModel, MessageAction} from './types';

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
  /** The settings icon beside the chip. */
  onSettings?: () => void;
  /** More for the long-press menu, after Copy, Select text and Share: fork, rewind… */
  messageActions?: (message: ChatMessage) => {quick?: MessageAction[]; actions?: MessageAction[]};
  placeholder?: string;
  autoFocus?: boolean;
  /** No + button, whatever pickers the app lends. */
  canAttach?: boolean;
  /** Shown in the middle when there are no items yet. */
  empty?: React.ReactNode;
  /** A line above the composer that needs the person: an error. */
  notice?: string | null;
};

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
  onSettings,
  messageActions,
  placeholder,
  autoFocus,
  canAttach,
  empty,
  notice,
}: ChatViewProps) {
  const {theme: t, services, insets} = useKit();
  const [draft, setDraft] = useState('');
  const [staged, setStaged] = useState<Attachment[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [held, setHeld] = useState<{message: ChatMessage; anchor: Anchor} | null>(null);
  const [selecting, setSelecting] = useState<ChatMessage | null>(null);

  const data = useMemo(() => [...items].reverse(), [items]);

  const send = async () => {
    const text = draft.trim();
    const attachments = staged;
    if (!text && !attachments.length) return;
    setDraft('');
    setStaged([]);
    setFailed(null);
    try {
      await onSend({text, attachments});
    } catch (e) {
      // Nothing was sent: what was typed comes back, unless something newer was typed since.
      setDraft(d => d || text);
      setStaged(s => (s.length ? s : attachments));
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };

  const menu = useMemo(() => {
    if (!held) return {quick: [], actions: []};
    const base = builtInActions(held.message, services, setSelecting);
    const more = messageActions?.(held.message) ?? {};
    return {quick: [...base.quick, ...(more.quick ?? [])], actions: [...base.actions, ...(more.actions ?? [])]};
  }, [held, services, messageActions]);

  const chip = (onModel || onPickModel) && models?.length ? modelName(models, model) + (modelNote ? ` · ${modelNote}` : '') : undefined;
  const line = failed || notice;

  return (
    <View style={{flex: 1, backgroundColor: t.bg}}>
      {items.length === 0 && !busy && empty ? (
        <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24}}>{empty}</View>
      ) : (
        <FlatList
          data={data}
          inverted
          keyExtractor={item => (item.kind === 'message' ? `m-${item.message.id}` : item.key)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{paddingVertical: 10}}
          ListHeaderComponent={busy ? <Working label={working} /> : null}
          renderItem={({item}) =>
            item.kind === 'message' ? (
              <MessageBubble message={item.message} onLongPress={(message, anchor) => {
                services.haptic?.();
                setHeld({message, anchor});
              }} />
            ) : (
              <>{item.render()}</>
            )
          }
        />
      )}
      <View style={{paddingHorizontal: 10, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 8)}}>
        {!!line && (
          <Text numberOfLines={3} style={{color: t.error, fontSize: 13, paddingHorizontal: 8, paddingBottom: 6}}>
            {line}
          </Text>
        )}
        <Composer
          value={draft}
          onChangeText={setDraft}
          attachments={staged}
          onAttachments={setStaged}
          busy={busy}
          onSend={send}
          onStop={onStop}
          modelLabel={chip}
          onPickModel={chip ? onPickModel ?? (() => setPicking(true)) : undefined}
          onSettings={onSettings}
          placeholder={placeholder}
          autoFocus={autoFocus}
          canAttach={canAttach}
        />
      </View>
      {!!onModel && !onPickModel && !!models?.length && (
        <ModelPicker open={picking} onClose={() => setPicking(false)} models={models} selected={model} onSelect={onModel} />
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

/** The line under the newest message while a turn runs. */
function Working({label}: {label?: string | React.ReactNode}) {
  const {theme: t} = useKit();
  if (label && typeof label !== 'string') return <>{label}</>;
  return (
    <View style={{flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8}}>
      <ActivityIndicator size="small" color={t.accent} />
      <Text numberOfLines={1} style={{color: t.muted, fontSize: 14, marginLeft: 10, flexShrink: 1}}>
        {label || 'Working…'}
      </Text>
    </View>
  );
}
