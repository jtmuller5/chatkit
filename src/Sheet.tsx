import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, PanResponder, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions} from 'react-native';
import {Check, LucideIcon} from 'lucide-react-native';

import {Layer} from './Layer';
import {useKit} from './theme';

/**
 * A bottom sheet on a phone, a dialog in the middle of the window on the Mac: options,
 * pickers and short lists. A drag handle, a title, scrolling content, the bottom safe
 * area kept clear. A tap outside, Back, or dragging the handle down closes it.
 *
 * On a phone it slides up from the bottom while the page behind darkens, and slides back
 * down when closed (it stays mounted until it is off screen). On the Mac the dialog fades.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  const {theme: t, insets} = useKit();
  const mac = Platform.OS === 'macos';
  // JS-driven on the Mac (0.9.3): there the native driver left the sheet at no opacity,
  // unseen but taking every click, and a close never finished, so it never went away.
  const native = !mac;
  const {height: screen} = useWindowDimensions();
  // 0 is closed (off screen, no dim), 1 is open. `drag` is a finger pulling it down.
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(open);
  const [height, setHeight] = useState(0);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Mounted in the render that opens it, not one later.
  if (open && !mounted) setMounted(true);

  // THE SLIDE STARTS WHEN THE SHEET IS ON SCREEN AND MEASURED (0.13.0). Started with the
  // tap, its clock ran while Android was still making the Modal's window, and it set off
  // from a screen's height down: a short sheet was nowhere for most of it, then jumped in.
  const measured = height > 0;
  useEffect(() => {
    if (!mounted) return;
    if (open) {
      if (!measured) return;
      drag.setValue(0);
      Animated.timing(progress, {toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: native}).start(({finished}) => {
        if (finished && Platform.OS === 'android') raiseKeyboard();
      });
    } else {
      Animated.timing(progress, {toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: native}).start(({finished}) => {
        if (!finished) return;
        setMounted(false);
        setHeight(0); // measured again next time, when its window is up
      });
    }
  }, [open, mounted, measured, native, progress, drag]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 80 || g.vy > 0.8) closeRef.current();
        else Animated.spring(drag, {toValue: 0, useNativeDriver: native, bounciness: 0}).start();
      },
      onPanResponderTerminate: () => Animated.spring(drag, {toValue: 0, useNativeDriver: native, bounciness: 0}).start(),
    }),
  ).current;

  if (!mounted) return null;
  // Until the sheet is measured it starts a screen's height down, safely out of sight.
  const travel = height || screen;
  const sheetMotion = mac
    ? {opacity: progress}
    : {transform: [{translateY: Animated.add(progress.interpolate({inputRange: [0, 1], outputRange: [travel, 0]}), drag)}]};
  return (
    <Layer visible onRequestClose={onClose} animation="none">
      <View style={{flex: 1, justifyContent: mac ? 'center' : 'flex-end', alignItems: mac ? 'center' : 'stretch'}}>
        <Animated.View pointerEvents="none" style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.4)', opacity: progress}} />
        <Pressable accessibilityLabel="Close" style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0}} onPress={onClose} />
        <Animated.View
          onLayout={e => setHeight(e.nativeEvent.layout.height)}
          style={[
            {backgroundColor: t.surface, maxHeight: '86%'},
            mac
              ? {width: 460, maxWidth: '92%', borderRadius: 14, borderWidth: 1, borderColor: t.line, paddingVertical: 10}
              : {borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: insets.bottom + 12},
            sheetMotion,
          ]}>
          <View {...(mac ? {} : pan.panHandlers)}>
            {!mac && (
              <View style={{alignItems: 'center', paddingTop: 8, paddingBottom: 4}}>
                <View style={{width: 36, height: 4, borderRadius: 2, backgroundColor: t.line}} />
              </View>
            )}
            {!!title && (
              <Text numberOfLines={2} style={{color: t.text, fontSize: 18, fontWeight: '600', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 4}}>
                {title}
              </Text>
            )}
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom: 8}}>
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Layer>
  );
}

/**
 * AN `autoFocus` FIELD IN A SHEET GETS NO KEYBOARD ON ANDROID: it is focused on mount,
 * before the Modal's window can show one, so the caret is there and the keyboard is not
 * (seen on the Pixel, 2026-12-04, Systems' New group). Once the sheet is in, the focused
 * field is focused again, which asks for the keyboard. React Native ignores focusing the
 * field it thinks is focused, hence the blur first and the focus on the next tick, after
 * the blur has reached it.
 */
function raiseKeyboard() {
  const field = TextInput.State.currentlyFocusedInput();
  if (!field) return;
  TextInput.State.blurTextInput(field);
  setTimeout(() => TextInput.State.focusTextInput(field), 30);
}

/** A heading inside a sheet, over a group of rows. */
export function SheetHeading({text}: {text: string}) {
  const {theme: t} = useKit();
  return (
    <Text numberOfLines={1} style={{color: t.muted, fontSize: 12.5, fontWeight: '600', letterSpacing: 0.5, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 2}}>
      {text.toUpperCase()}
    </Text>
  );
}

/** One row of a sheet: an action, or a choice when [selected] is given. */
export function SheetRow({
  icon: Icon,
  leading,
  label,
  detail,
  onPress,
  selected,
  disabled,
  danger,
}: {
  icon?: LucideIcon;
  /** Drawn where the icon goes, for a mark that is not a Lucide icon (a model's maker). */
  leading?: React.ReactNode;
  label: string;
  detail?: string;
  onPress: () => void;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  const {theme: t} = useKit();
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityState={selected === undefined ? {disabled} : {selected, disabled}}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({pressed}) => ({
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        opacity: disabled ? 0.45 : 1,
        backgroundColor: pressed ? t.surfaceHigh : 'transparent',
      })}>
      {Icon ? <Icon color={danger ? t.error : t.muted} size={20} strokeWidth={2} /> : leading}
      <View style={{flex: 1, marginLeft: Icon || leading ? 14 : 0}}>
        <Text numberOfLines={2} style={{color: danger ? t.error : t.text, fontSize: 16, fontWeight: selected ? '600' : '400'}}>
          {label}
        </Text>
        {!!detail && (
          <Text numberOfLines={2} style={{color: t.muted, fontSize: 13, marginTop: 2}}>
            {detail}
          </Text>
        )}
      </View>
      {selected && <Check color={t.accent} size={20} strokeWidth={2.25} />}
    </Pressable>
  );
}
