import React from 'react';
import {Platform, Pressable, ScrollView, Text, View} from 'react-native';
import {Check, LucideIcon} from 'lucide-react-native';

import {Layer} from './Layer';
import {useKit} from './theme';

/**
 * A bottom sheet on a phone, a dialog in the middle of the window on the Mac: options,
 * pickers and short lists. A drag handle, a title, scrolling content, the bottom safe
 * area kept clear. A tap outside, or Back, closes it.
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
  return (
    <Layer visible={open} onRequestClose={onClose}>
      <View style={{flex: 1, justifyContent: mac ? 'center' : 'flex-end', alignItems: mac ? 'center' : 'stretch', backgroundColor: 'rgba(0,0,0,0.35)'}}>
        <Pressable accessibilityLabel="Close" style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0}} onPress={onClose} />
        <View
          style={[
            {backgroundColor: t.surface, maxHeight: '86%'},
            mac
              ? {width: 460, maxWidth: '92%', borderRadius: 14, borderWidth: 1, borderColor: t.line, paddingVertical: 10}
              : {borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: insets.bottom + 12},
          ]}>
          {!mac && (
            <View style={{alignItems: 'center', paddingTop: 8}}>
              <View style={{width: 36, height: 4, borderRadius: 2, backgroundColor: t.line}} />
            </View>
          )}
          {!!title && (
            <Text numberOfLines={2} style={{color: t.text, fontSize: 18, fontWeight: '600', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4}}>
              {title}
            </Text>
          )}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom: 8}}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Layer>
  );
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
  label,
  detail,
  onPress,
  selected,
  disabled,
  danger,
}: {
  icon?: LucideIcon;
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
      {Icon && <Icon color={danger ? t.error : t.muted} size={20} strokeWidth={2} />}
      <View style={{flex: 1, marginLeft: Icon ? 14 : 0}}>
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
