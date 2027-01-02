import React, {type ReactNode, memo, useEffect, useRef, useState} from 'react';
import {Platform, Pressable, ScrollView, Text, TextInput, View} from 'react-native';
import {ArrowUp, Brain, BrainOff, Camera, FileText, Images, Mic, Paperclip, Plus, SlidersHorizontal, X} from 'lucide-react-native';

import {Dictating} from './Dictating';
import {Sheet, SheetRow} from './Sheet';
import {StagedPicture} from './StagedPicture';
import {useKit} from './theme';
import {WorkingBorder} from './WorkingBorder';
import type {Attachment} from './types';
import {useDictation} from './useDictation';

/**
 * THE COMPOSER, as the Gus chat had it: one rounded tile holding what is staged (files as
 * chips, pictures as thumbnails), the text, and a row of the + (attach), the model chip,
 * the settings icon, and Send. A picture put into the text box itself (a screenshot from
 * the keyboard, a paste) is staged too, when the app lends `receiveContent`.
 *
 * SEND BECOMES STOP while a turn runs and there is nothing to send; typing or staging
 * something switches it back, and that message is queued behind the running turn (the
 * hint says so). The app decides what Stop and a queued send do.
 *
 * While a turn runs a highlight goes round the tile's outline (`WorkingBorder`).
 *
 * THE MIC IN THE BOX, when the app lends `listen`. A tap turns the composer into a
 * recorder, as the Claude app's is (2026-12-31): the words show in grey as they are heard,
 * over a row of X, the waveform, Stop and Send. Stop puts them into the box to be edited,
 * Send sends them with whatever the box held, and X throws them away. It listens until one
 * of those, whatever else happens on the page. See `useDictation` and `Dictating`.
 */
export const Composer = memo(function Composer({
  value,
  onChangeText,
  attachments,
  onAttachments,
  busy,
  onSend,
  onStop,
  modelLabel,
  modelLogo,
  modelThinking,
  onPickModel,
  onSettings,
  placeholder = 'Message',
  autoFocus,
  canAttach = true,
}: {
  value: string;
  onChangeText: (text: string) => void;
  attachments: Attachment[];
  onAttachments: (next: Attachment[]) => void;
  busy: boolean;
  /** Send. Given the words when dictation had some the box's value does not hold yet. */
  onSend: (text?: string) => void;
  onStop?: () => void;
  /** The model chip's words; with no [onPickModel] there is no chip. */
  modelLabel?: string;
  /** Drawn before the chip's words: the maker's mark (`ModelLogo`). */
  modelLogo?: ReactNode;
  /** Whether the model thinks first, as a brain after the chip's words (one struck through
   *  for off). Not given: no brain. */
  modelThinking?: boolean;
  onPickModel?: () => void;
  onSettings?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  canAttach?: boolean;
}) {
  const {theme: t, services} = useKit();
  const [menu, setMenu] = useState(false);
  const [sheetNo, setSheetNo] = useState(0);
  const ways = [
    services.pickImages && {icon: Images, label: 'Choose from gallery', run: services.pickImages},
    services.pickFiles && {icon: Paperclip, label: 'Choose files', run: services.pickFiles},
    services.takePhoto && {icon: Camera, label: 'Take a photo', run: services.takePhoto},
  ].filter(Boolean) as {icon: typeof Images; label: string; run: () => Promise<Attachment[]>}[];
  const attach = canAttach && ways.length > 0;

  // What is dropped into the box itself (a screenshot from the keyboard, a pasted
  // picture) is staged like anything picked. The app does the listening.
  const input = useRef<TextInput>(null);
  const latest = useRef({attachments, onAttachments});
  latest.current = {attachments, onAttachments};
  const receive = canAttach ? services.receiveContent : undefined;
  useEffect(() => {
    if (!receive || !input.current) return;
    return receive(input.current, got => {
      if (got.length) latest.current.onAttachments([...latest.current.attachments, ...got]);
    });
  }, [receive]);

  const dictation = useDictation(value, onChangeText, onSend);
  const live = dictation.phase !== 'idle';

  const add = async (run: () => Promise<Attachment[]>) => {
    try {
      const picked = await run();
      // The newest list: a screenshot may have been dropped in while the picker was open.
      if (picked.length) latest.current.onAttachments([...latest.current.attachments, ...picked]);
    } catch {
      // Cancelled, or the picker refused: nothing staged.
    }
  };
  /**
   * From the sheet, the picker opens at once and the sheet goes AT ONCE, not sliding: the
   * picker pauses the app, which stops native animations where they are, so a sliding
   * sheet stood half closed behind the picker and finished only on the way back. A new
   * key drops it without its slide.
   */
  const choose = (run: () => Promise<Attachment[]>) => {
    setMenu(false);
    setSheetNo(n => n + 1);
    add(run);
  };
  const remove = (a: Attachment) => latest.current.onAttachments(latest.current.attachments.filter(x => x !== a));

  const images = attachments.filter(a => a.kind === 'image');
  const files = attachments.filter(a => a.kind === 'file');
  const empty = !value.trim() && attachments.length === 0;
  const stop = busy && empty && !!onStop;
  const hint = attachments.length ? 'Add a question' : busy ? 'Queue a message…' : placeholder;
  // Enter sends where there is a keyboard with a Shift key; on a phone it is a newline.
  const mac = Platform.OS === 'macos' ? {submitKeyEvents: [{key: 'Enter'}], onSubmitEditing: () => !empty && onSend()} : {};

  return (
    <WorkingBorder active={busy} radius={24}>
    <View style={{backgroundColor: t.surfaceHigh, borderRadius: 24, borderWidth: 1, borderColor: t.line, paddingLeft: 12, paddingRight: 10, paddingVertical: 10}}>
      {files.length > 0 && (
        <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8}}>
          {files.map((f, i) => (
            <View key={`${f.uri}-${i}`} style={{flexDirection: 'row', alignItems: 'center', maxWidth: 230, paddingLeft: 10, paddingRight: 4, paddingVertical: 4, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface}}>
              <FileText color={t.muted} size={16} strokeWidth={2} />
              <Text numberOfLines={1} style={{color: t.text, fontSize: 13, marginLeft: 6, flexShrink: 1}}>
                {f.name}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${f.name}`} hitSlop={8} onPress={() => remove(f)} style={{padding: 4, marginLeft: 2}}>
                <X color={t.muted} size={15} strokeWidth={2.25} />
              </Pressable>
            </View>
          ))}
        </View>
      )}
      {images.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{marginBottom: 8}} contentContainerStyle={{gap: 8, paddingTop: 4, paddingRight: 4}}>
          {images.map((img, i) => (
            <StagedPicture key={`${img.uri}-${i}`} picture={img} onRemove={remove} />
          ))}
        </ScrollView>
      )}
      {live && <Dictating dictation={dictation} draft={value} canSend={attachments.length > 0} />}
      {/* Kept, not taken away, while recording: what is pasted into it is listened for from the start. */}
      <View style={{flexDirection: 'row', alignItems: 'flex-end', display: live ? 'none' : 'flex'}}>
        <TextInput
          ref={input}
          accessibilityLabel="Message"
          value={value}
          onChangeText={onChangeText}
          autoFocus={autoFocus}
          multiline
          placeholder={hint}
          placeholderTextColor={t.faint}
          style={{flex: 1, color: t.text, fontSize: 16, lineHeight: 22, maxHeight: 176, paddingHorizontal: 4, paddingVertical: 4, textAlignVertical: 'center'}}
          {...(mac as object)}
        />
        {dictation.can && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dictate"
            hitSlop={6}
            onPress={dictation.start}
            style={({pressed}) => ({width: 34, height: 34, borderRadius: 17, marginLeft: 4, marginBottom: -2, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? t.line : 'transparent'})}>
            <Mic color={t.muted} size={19} strokeWidth={2.1} />
          </Pressable>
        )}
      </View>
      {!!dictation.error && (
        <Text numberOfLines={2} style={{color: t.error, fontSize: 12.5, paddingHorizontal: 4, paddingTop: 2}}>
          {dictation.error}
        </Text>
      )}
      <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 6, display: live ? 'none' : 'flex'}}>
        {attach && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Attach"
            hitSlop={6}
            onPress={() => (ways.length === 1 ? add(ways[0].run) : setMenu(true))}
            style={({pressed}) => ({width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: t.line, alignItems: 'center', justifyContent: 'center', marginRight: 8, backgroundColor: pressed ? t.line : 'transparent'})}>
            <Plus color={t.text} size={20} strokeWidth={2} />
          </Pressable>
        )}
        <View style={{flex: 1, flexDirection: 'row', alignItems: 'center'}}>
          {!!onPickModel && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Model: ${modelLabel ?? 'choose'}${modelThinking === undefined ? '' : modelThinking ? ', thinking on' : ', thinking off'}`}
              onPress={onPickModel}
              style={({pressed}) => ({flexShrink: 1, height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: t.line, backgroundColor: pressed ? t.line : 'transparent'})}>
              {modelLogo}
              <Text numberOfLines={1} style={{flexShrink: 1, color: t.text, fontSize: 14, fontWeight: '500'}}>
                {modelLabel || 'Model'}
              </Text>
              {/* A picture, not the words "thinking low": cut short on a narrow chip they said
                  neither on nor off (Joe, 2027-01-01). */}
              {modelThinking === true && <Brain testID="thinking-on" color={t.accent} size={16} strokeWidth={2} />}
              {modelThinking === false && <BrainOff testID="thinking-off" color={t.muted} size={16} strokeWidth={2} />}
            </Pressable>
          )}
          {!!onSettings && (
            <Pressable accessibilityRole="button" accessibilityLabel="Session settings" hitSlop={6} onPress={onSettings} style={{width: 38, height: 38, alignItems: 'center', justifyContent: 'center', marginLeft: 2}}>
              <SlidersHorizontal color={t.muted} size={19} strokeWidth={2} />
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={stop ? 'Stop' : 'Send'}
          accessibilityState={{disabled: !stop && empty}}
          disabled={!stop && empty}
          onPress={stop ? onStop : () => onSend()}
          style={{width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginLeft: 8, backgroundColor: stop ? t.text : t.accent, opacity: !stop && empty ? 0.4 : 1}}>
          {stop ? <View style={{width: 13, height: 13, borderRadius: 2, backgroundColor: t.bg}} /> : <ArrowUp color={t.onAccent} size={21} strokeWidth={2.5} />}
        </Pressable>
      </View>
      <Sheet key={sheetNo} open={menu} onClose={() => setMenu(false)}>
        {ways.map(w => (
          <SheetRow key={w.label} icon={w.icon} label={w.label} onPress={() => choose(w.run)} />
        ))}
      </Sheet>
    </View>
    </WorkingBorder>
  );
});
