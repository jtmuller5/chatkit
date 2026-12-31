import React, {memo, useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, Text, View} from 'react-native';
import {ArrowUp, X} from 'lucide-react-native';

import {useKit} from './theme';
import type {Dictation} from './useDictation';

/**
 * THE COMPOSER WHILE IT RECORDS (2026-12-31, after the Claude app's): the words as they are
 * heard, in grey because they are not in the box yet, after what the box held; and one row
 * under them, X, the waveform, Stop and Send. The newest line stays in view.
 */
export function Dictating({dictation: d, draft, canSend}: {dictation: Dictation; draft: string; canSend: boolean}) {
  const {theme: t} = useKit();
  const scroll = useRef<ScrollView>(null);
  const finishing = d.phase === 'finishing';
  const nothing = !draft && !d.words;
  const off = !draft.trim() && !d.words.trim() && !canSend;
  const round = {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center'} as const;
  return (
    <View>
      <ScrollView
        ref={scroll}
        style={{maxHeight: 242}}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({animated: false})}>
        <Text accessibilityLabel="Heard so far" accessibilityLiveRegion="polite" style={{color: t.muted, fontSize: 16, lineHeight: 22, paddingHorizontal: 4, paddingVertical: 4}}>
          {!!draft && <Text style={{color: t.text}}>{/\s$/.test(draft) || !d.words ? draft : `${draft} `}</Text>}
          {nothing ? (d.phase === 'starting' ? 'Starting…' : finishing ? 'Finishing…' : 'Listening…') : d.words}
        </Text>
      </ScrollView>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6}}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel dictation"
          hitSlop={6}
          onPress={d.cancel}
          style={({pressed}) => ({...round, borderWidth: 1, borderColor: t.line, backgroundColor: pressed ? t.line : 'transparent'})}>
          <X color={t.text} size={20} strokeWidth={2} />
        </Pressable>
        <Waveform dictation={d} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stop and edit"
          accessibilityState={{disabled: finishing, busy: finishing}}
          disabled={finishing}
          hitSlop={4}
          onPress={d.stop}
          style={({pressed}) => ({...round, borderWidth: 1, borderColor: t.line, backgroundColor: pressed ? t.line : 'transparent', opacity: finishing ? 0.4 : 1})}>
          <View style={{width: 13, height: 13, borderRadius: 2, backgroundColor: t.text}} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{disabled: off}}
          disabled={off}
          hitSlop={4}
          onPress={d.send}
          style={{...round, backgroundColor: t.accent, opacity: off ? 0.4 : 1}}>
          <ArrowUp color={t.onAccent} size={21} strokeWidth={2.5} />
        </Pressable>
      </View>
    </View>
  );
}

const BAR = 3;
const STEP = 7;
const TALL = 26;

/** How loud it has been, newest at the right: a dot where it was quiet, a bar where not.
 * It alone draws again ten times a second. */
const Waveform = memo(function Waveform({dictation: d}: {dictation: Dictation}) {
  const {theme: t} = useKit();
  const [room, setRoom] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const {onLevel} = d;
  useEffect(() => {
    if (!room) return;
    onLevel.current = loud => setLevels(l => [...l.slice(1 - room), loud]);
    return () => {
      onLevel.current = null;
    };
  }, [room, onLevel]);
  const shown = levels.slice(-room);
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={e => setRoom(Math.max(1, Math.floor(e.nativeEvent.layout.width / STEP)))}
      style={{flex: 1, height: TALL, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', overflow: 'hidden'}}>
      {Array.from({length: room}, (_, i) => {
        const loud = shown[i - (room - shown.length)] ?? 0;
        return <View key={i} style={{width: BAR, height: Math.max(BAR, loud * TALL), borderRadius: BAR / 2, backgroundColor: loud > 0.15 ? t.text : t.faint}} />;
      })}
    </View>
  );
});
