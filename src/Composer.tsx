import React, {type ReactNode, memo, useEffect, useRef, useState} from 'react';
import {Animated, AppState, Easing, Platform, Pressable, ScrollView, Text, TextInput, View} from 'react-native';
import {ArrowUp, Camera, FileText, Images, Mic, Paperclip, Plus, SlidersHorizontal, X} from 'lucide-react-native';

import {Sheet, SheetRow} from './Sheet';
import {StagedPicture} from './StagedPicture';
import {useKit} from './theme';
import {WorkingBorder} from './WorkingBorder';
import type {Attachment} from './types';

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
 * THE MIC IN THE BOX (2026-12-20: "a mic built into the input field that can listen as
 * you scroll"), when the app lends `listen`. A tap starts it; the sentence under way
 * shows in the box as it is heard, and each finished sentence is kept. It listens until
 * tapped again or the message is sent, whatever else happens on the page: scrolling,
 * the keyboard closing, a long-press menu. Send sends what was heard so far.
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

  const dictation = useDictation(value, onChangeText);
  const shown = dictation.shown;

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
  const empty = !shown.trim() && attachments.length === 0;
  const stop = busy && empty && !!onStop;
  const hint = dictation.phase === 'on' ? 'Listening…' : attachments.length ? 'Add a question' : busy ? 'Queue a message…' : placeholder;
  const sendNow = () => {
    const text = dictation.stop();
    onSend(text);
  };
  // Enter sends where there is a keyboard with a Shift key; on a phone it is a newline.
  const mac = Platform.OS === 'macos' ? {submitKeyEvents: [{key: 'Enter'}], onSubmitEditing: () => !empty && sendNow()} : {};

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
      <View style={{flexDirection: 'row', alignItems: 'flex-end'}}>
        <TextInput
          ref={input}
          accessibilityLabel="Message"
          value={shown}
          onChangeText={dictation.edit}
          autoFocus={autoFocus}
          multiline
          placeholder={hint}
          placeholderTextColor={dictation.phase === 'on' ? t.accent : t.faint}
          style={{flex: 1, color: t.text, fontSize: 16, lineHeight: 22, maxHeight: 176, paddingHorizontal: 4, paddingVertical: 4, textAlignVertical: 'center'}}
          {...(mac as object)}
        />
        {dictation.can && <MicButton phase={dictation.phase} onPress={dictation.toggle} />}
      </View>
      {!!dictation.error && (
        <Text numberOfLines={2} style={{color: t.error, fontSize: 12.5, paddingHorizontal: 4, paddingTop: 2}}>
          {dictation.error}
        </Text>
      )}
      <View style={{flexDirection: 'row', alignItems: 'center', marginTop: 6}}>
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
              accessibilityLabel={`Model: ${modelLabel ?? 'choose'}`}
              onPress={onPickModel}
              style={({pressed}) => ({flexShrink: 1, height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: t.line, backgroundColor: pressed ? t.line : 'transparent'})}>
              {modelLogo}
              <Text numberOfLines={1} style={{flexShrink: 1, color: t.text, fontSize: 14, fontWeight: '500'}}>
                {modelLabel || 'Model'}
              </Text>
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
          onPress={stop ? onStop : sendNow}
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

/** Two sentences joined the way they are spoken: with a space, unless one is empty. */
const join = (a: string, b: string) => (!a ? b : !b ? a : /\s$/.test(a) ? a + b : `${a} ${b}`);

type Phase = 'idle' | 'starting' | 'on' | 'finishing';
type Listen = {stop: (() => void) | null; dropped: boolean};

/**
 * The composer's dictation, one listen at a time: idle, starting (the permission and
 * the connection), on, then finishing (the transcriber sends the last sentence after
 * the mic is tapped off). [shown] is what the box holds: the draft, then the sentence
 * under way. Finished sentences go into the draft itself (through [onChange]); the one
 * under way is only shown, since each partial replaces the last.
 *
 * A listen that is DROPPED (Send, a tap while it starts, leaving the page) hears no more:
 * whatever it says later is ignored, and its microphone is stopped as soon as it opens.
 */
function useDictation(value: string, onChange: (text: string) => void) {
  const {services} = useKit();
  const listen = services.listen;
  const [phase, setShownPhase] = useState<Phase>('idle');
  // The phase now, for taps that come before the next render.
  const phaseNow = useRef<Phase>('idle');
  const setPhase = (p: Phase) => {
    phaseNow.current = p;
    setShownPhase(p);
  };
  const [partial, setPartialState] = useState('');
  const [error, setError] = useState<string | null>(null);
  const current = useRef<Listen | null>(null);
  // The draft as it is NOW: two sentences landing before a render both add to it.
  const draft = useRef(value);
  draft.current = value;
  const said = useRef('');
  const setPartial = (t: string) => {
    said.current = t;
    setPartialState(t);
  };
  // A sentence the person typed over while it was under way: its final is dropped, since
  // the box already holds the words they kept.
  const skip = useRef(false);
  const latest = useRef(onChange);
  latest.current = onChange;
  const commit = (text: string) => {
    draft.current = text;
    latest.current(text);
  };

  const drop = () => {
    const l = current.current;
    current.current = null;
    if (l) {
      l.dropped = true;
      l.stop?.();
    }
    skip.current = false;
    setPartial('');
    setPhase('idle');
  };

  // Leaving the page keeps the sentence under way in the draft, as tapping off would.
  useEffect(
    () => () => {
      if (current.current && said.current && !skip.current) commit(join(draft.current, said.current));
      drop();
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // The app going to the background ends the listen, keeping what was said: Android gives
  // a backgrounded app silence, not the microphone.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s !== 'active' && current.current?.stop && phaseNow.current === 'on') {
        current.current.stop();
        setPhase('finishing');
      }
    });
    return () => sub.remove();
  }, []);

  const start = async () => {
    if (!listen) return;
    const mine: Listen = {stop: null, dropped: false};
    current.current = mine;
    setError(null);
    setPartial('');
    skip.current = false;
    setPhase('starting');
    const here = () => current.current === mine && !mine.dropped;
    try {
      const stop = await listen({
        partial: text => {
          if (!here()) return;
          // A sentence typed over stays skipped until it ends (its final), even if the
          // transcriber has nothing under way for a moment.
          if (!skip.current) setPartial(text);
        },
        final: text => {
          if (!here()) return;
          setPartial('');
          if (skip.current || !text) {
            skip.current = false;
            return;
          }
          commit(join(draft.current, text));
        },
        ended: why => {
          if (!here()) return;
          // Words heard but never finished are kept, not lost with the listen.
          if (said.current && !skip.current) commit(join(draft.current, said.current));
          current.current = null;
          skip.current = false;
          setPartial('');
          setPhase('idle');
          if (why) setError(why);
        },
      });
      if (!here()) {
        stop();
        return;
      }
      mine.stop = stop;
      // The app went to the background while it started: it ends at once, keeping words.
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') {
        stop();
        setPhase('finishing');
        return;
      }
      setPhase('on');
    } catch (e) {
      if (!here()) return;
      current.current = null;
      setPhase('idle');
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const shown = said.current && !skip.current ? join(value, partial) : value;

  /** Sending: the listen is dropped, and the words to send are handed back, the sentence
   * under way included, when there is a listen; nothing heard after is added. */
  const stop = (): string | undefined => {
    if (!current.current && !partial) return undefined;
    const all = shown;
    drop();
    return all;
  };

  const toggle = () => {
    const l = current.current;
    if (!l) return start();
    // While it starts, a tap cancels. While it finishes (a few seconds at most) a tap
    // waits for the last sentence rather than throw it away.
    if (!l.stop) return drop();
    if (phaseNow.current === 'finishing') return;
    // Tapped off: what is under way is kept when it lands, then the listen ends.
    l.stop?.();
    setPhase('finishing');
  };

  const edit = (text: string) => {
    if (said.current && !skip.current) {
      const suffix = shown.slice(value.length);
      // Typing after the words under way: they stay shown, and what was typed before them
      // is the draft. Changing them keeps what is in the box and drops their final.
      if (text.length >= suffix.length && text.endsWith(suffix)) {
        commit(text.slice(0, text.length - suffix.length));
        return;
      }
      skip.current = true;
      setPartial('');
    }
    commit(text);
  };

  return {can: !!listen, phase, error, shown, toggle, stop, edit};
}

/** The mic inside the box. Listening, it is filled and breathes. */
function MicButton({phase, onPress}: {phase: Phase; onPress: () => void}) {
  const {theme: t} = useKit();
  const on = phase === 'on';
  const starting = phase === 'starting' || phase === 'finishing';
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!on) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {toValue: 0.55, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'macos'}),
        Animated.timing(pulse, {toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== 'macos'}),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [on, pulse]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={on ? 'Stop listening' : phase === 'starting' ? 'Cancel dictation' : phase === 'finishing' ? 'Finishing dictation' : 'Dictate'}
      accessibilityState={{checked: on, busy: starting, disabled: phase === 'finishing'}}
      hitSlop={6}
      onPress={onPress}
      style={{marginLeft: 4, marginBottom: -2}}>
      <Animated.View
        style={{width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.accent : 'transparent', opacity: on ? pulse : starting ? 0.5 : 1}}>
        <Mic color={on ? t.onAccent : t.muted} size={19} strokeWidth={2.1} />
      </Animated.View>
    </Pressable>
  );
}
