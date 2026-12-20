import React from 'react';
import {Pressable, ScrollView, Text, useWindowDimensions, View} from 'react-native';
import {Copy, Share2, TextSelect} from 'lucide-react-native';

import {Layer} from './Layer';
import {Markdown} from './Markdown';
import type {Anchor} from './MessageBubble';
import {useKit} from './theme';
import type {ChatMessage, MessageAction} from './types';

const PILL = 52;
const ROW = 50;
const GAP = 8;
const SNIPPET_MAX = 220;

/**
 * THE LONG-PRESS MENU, the way Samsung Messages does it (2026-10-27, in Gus): the
 * page dims, the message lifts out of it where it sat, quick icons sit above it and the
 * actions are listed under it. [anchor] is where the message is on screen, so the lifted
 * copy starts there, moved only as far as the menu needs to fit. A long reply is shown
 * as a snippet: the menu is about the message, not for reading it.
 *
 * An action runs after the menu has gone, so whatever it opens is not stacked under it.
 */
export function MessageMenu({
  message,
  anchor,
  quick,
  actions,
  onClose,
}: {
  message: ChatMessage | null;
  anchor: Anchor | null;
  quick: MessageAction[];
  actions: MessageAction[];
  onClose: () => void;
}) {
  const {theme: t, insets} = useKit();
  const {width: W, height: H} = useWindowDimensions();
  if (!message || !anchor) return null;
  const mine = message.role === 'user';
  // On a short screen (a folded phone, landscape) the snippet gives way first, then the
  // actions scroll, so the whole menu always fits between the insets.
  const room = H - insets.top - insets.bottom - 16 - (quick.length ? PILL + GAP : 0) - GAP - 2;
  const fullMenu = actions.length * ROW + 16;
  const snippetMax = Math.max(44, Math.min(SNIPPET_MAX, room - fullMenu));
  const snippet = Math.min(Math.max(anchor.height, 44), snippetMax);
  const menu = Math.min(fullMenu, Math.max(ROW + 16, room - snippet));
  const total = (quick.length ? PILL + GAP : 0) + snippet + GAP + menu + 2; // + the card's border
  const highest = insets.top + 8;
  const lowest = H - insets.bottom - 8 - total;
  const top = Math.min(Math.max(anchor.y - (quick.length ? PILL + GAP : 0), highest), Math.max(lowest, highest));
  const width = Math.min(W - 24, 560);
  const run = (a: MessageAction) => {
    onClose();
    setTimeout(a.onPress, 0);
  };
  const card = {
    backgroundColor: t.surfaceHigh,
    borderWidth: 1,
    borderColor: t.line,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: {width: 0, height: 4},
    elevation: 6,
  };
  return (
    <Layer visible onRequestClose={onClose}>
      <View style={{flex: 1}}>
        <Pressable accessibilityLabel="Close" style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)'}} onPress={onClose} />
        <View pointerEvents="box-none" style={{position: 'absolute', top, left: mine ? W - 12 - width : 12, width, alignItems: mine ? 'flex-end' : 'flex-start'}}>
          {quick.length > 0 && (
            <View style={[card, {height: PILL, borderRadius: PILL / 2, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, marginBottom: GAP}]}>
              {quick.map(a => (
                <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} hitSlop={4} onPress={() => run(a)} style={({pressed}) => ({width: 46, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: pressed ? t.line : 'transparent'})}>
                  <a.icon color={t.text} size={21} strokeWidth={2} />
                </Pressable>
              ))}
            </View>
          )}
          <View
            style={{
              maxWidth: '100%',
              // A reply keeps the width it had on the page; left to shrink, its Markdown
              // wraps into a narrow column.
              alignSelf: mine ? undefined : 'stretch',
              maxHeight: snippetMax,
              overflow: 'hidden',
              backgroundColor: mine ? t.bubbleMine : t.surface,
              borderRadius: 16,
              paddingHorizontal: 14,
              paddingVertical: 10,
              elevation: 8,
            }}>
            {mine ? <Text style={{color: t.text, fontSize: 16, lineHeight: 22}}>{message.text}</Text> : <Markdown text={clip(message.text)} small codeMenu={false} />}
          </View>
          {/* The card is a View around the list: a ScrollView clips its own shadow. */}
          <View style={[card, {borderRadius: 20, marginTop: GAP, minWidth: 220, maxWidth: '100%'}]}>
            <ScrollView style={{maxHeight: menu, flexGrow: 0, borderRadius: 20, overflow: 'hidden'}} contentContainerStyle={{paddingVertical: 8}} scrollEnabled={menu < fullMenu} bounces={false}>
            {actions.map(a => (
              <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label} onPress={() => run(a)} style={({pressed}) => ({height: ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, backgroundColor: pressed ? t.line : 'transparent'})}>
                <a.icon color={a.danger ? t.error : t.text} size={21} strokeWidth={2} />
                <Text numberOfLines={1} style={{color: a.danger ? t.error : t.text, fontSize: 16, marginLeft: 16, marginRight: 12, flexShrink: 1}}>
                  {a.label}
                </Text>
              </Pressable>
            ))}
            </ScrollView>
          </View>
        </View>
      </View>
    </Layer>
  );
}

/** The start of a long reply: enough to recognise it by. */
function clip(text: string): string {
  const lines = text.split('\n');
  const short = lines.slice(0, 9).join('\n');
  return short.length > 420 ? short.slice(0, 420) + '…' : lines.length > 9 ? short + '\n…' : short;
}

/** The actions every message has, before the app's own: copy, select text, share. */
export function builtInActions(
  message: ChatMessage,
  services: {copy?: (text: string) => void; share?: (text: string) => void},
  onSelectText: (message: ChatMessage) => void,
): {quick: MessageAction[]; actions: MessageAction[]} {
  const quick: MessageAction[] = [];
  const actions: MessageAction[] = [];
  if (services.copy) {
    const copy = {icon: Copy, label: 'Copy', onPress: () => services.copy!(message.text)};
    quick.push(copy);
    actions.push(copy);
  }
  actions.push({icon: TextSelect, label: 'Select text', onPress: () => onSelectText(message)});
  if (services.share) {
    const share = {icon: Share2, label: 'Share', onPress: () => services.share!(message.text)};
    quick.push(share);
    actions.push(share);
  }
  return {quick, actions};
}
