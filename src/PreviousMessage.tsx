import React, {memo} from 'react';
import {Pressable, Text, View} from 'react-native';
import {ArrowUp} from 'lucide-react-native';

import {useKit} from './theme';
import type {ChatItem} from './types';

/** Room left over the message it goes to, so the button does not cover it. */
export const PREVIOUS_ROOM = 60;

/**
 * THE WAY BACK TO WHAT YOU ASKED: over the top of the conversation while reading back.
 * Each tap goes one of the person's own messages further up.
 */
export const PreviousMessage = memo(function PreviousMessage({onPress}: {onPress: () => void}) {
  const {theme: t} = useKit();
  return (
    <View pointerEvents="box-none" style={{position: 'absolute', top: 10, left: 14, right: 14, alignItems: 'center'}}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Previous message"
        hitSlop={6}
        onPress={onPress}
        style={({pressed}) => ({maxWidth: '100%', minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 16, borderRadius: 19, backgroundColor: pressed ? t.surfaceHigh : t.surface, borderWidth: 1, borderColor: t.line, elevation: 3})}>
        <ArrowUp color={t.text} size={19} strokeWidth={2.25} />
        <Text numberOfLines={1} style={{flexShrink: 1, color: t.text, fontSize: 14, fontWeight: '600'}}>
          Previous message
        </Text>
      </Pressable>
    </View>
  );
});

/**
 * The nearest message of the person's own above everything on screen, as its place in
 * [data] (newest first), or -1. [top] is the key of the highest row on screen.
 */
export function previousOwn(data: ChatItem[], top: string | null, keyOf: (item: ChatItem) => string): number {
  const at = top == null ? -1 : data.findIndex(it => keyOf(it) === top);
  if (at < 0) return -1;
  return data.findIndex((it, i) => i > at && it.kind === 'message' && it.message.role === 'user');
}
