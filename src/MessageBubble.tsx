import React, {memo, useEffect, useMemo, useRef} from 'react';
import {Animated, Easing, Image, Platform, Pressable, Text, View} from 'react-native';
import {CircleAlert, FileText} from 'lucide-react-native';

import {LinkedText, Markdown, useStable, withoutImageNotes} from './Markdown';
import {useKit} from './theme';
import type {ChatMessage} from './types';

export type Anchor = {x: number; y: number; width: number; height: number};

/**
 * One message. The person's own is a bubble on the right; a reply is Markdown across
 * the page, the way a document reads, under its author's name when it has one. Holding either one opens the message menu, which
 * needs to know where the message sits ([onLongPress] is given its place on screen).
 *
 * A message that never reached the server (`sendError`) stays where it was typed,
 * outlined in the error colour and marked "Not sent", with the reason and two ways out:
 * [onRetry] sends it again as it was, [onDiscard] drops it.
 */
export const MessageBubble = memo(function MessageBubble({
  message,
  onLongPress,
  onRetry,
  onDiscard,
}: {
  message: ChatMessage;
  onLongPress?: (message: ChatMessage, anchor: Anchor) => void;
  onRetry?: () => void;
  onDiscard?: () => void;
}) {
  const {theme: t, services} = useKit();
  const box = useRef<View>(null);
  const mine = message.role === 'user';
  const unsent = message.sendError != null;
  // A reply is drawn without the harness's note about a picture it read (see withoutImageNotes).
  const reply = useMemo(() => (mine ? message.text : withoutImageNotes(message.text)), [mine, message.text]);

  // An outgoing message's pictures grow in from the composer the moment it is sent:
  // smaller, a little lower, faint, then themselves. It plays once per bubble; the
  // copy the server echoes back arrives settled. On the Mac the driver runs in
  // JavaScript, where the native one leaves nothing on screen (2026-12-03).
  const arriving = mine && !!message.pending && !!message.images?.length;
  const entrance = useRef(new Animated.Value(0)).current;
  const played = useRef(false);
  useEffect(() => {
    if (!arriving || played.current) return;
    played.current = true;
    Animated.timing(entrance, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'macos',
    }).start();
  }, [arriving, entrance]);
  const entranceStyle = arriving
    ? {
        opacity: entrance,
        transform: [
          {scale: entrance.interpolate({inputRange: [0, 1], outputRange: [0.5, 1]})},
          {translateY: entrance.interpolate({inputRange: [0, 1], outputRange: [18, 0]})},
        ],
      }
    : undefined;

  const held = useStable(() => {
    if (!onLongPress) return;
    const node = box.current;
    if (!node) return onLongPress(message, {x: 0, y: 200, width: 0, height: 60});
    node.measureInWindow((x, y, width, height) => onLongPress(message, {x, y, width, height}));
  });

  const pictures = !!message.images?.length && (
    <Animated.View style={[{flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: message.text ? 6 : 0, justifyContent: mine ? 'flex-end' : 'flex-start'}, entranceStyle]}>
      {message.images!.map((img, i) => (
        <Pressable key={`${img.uri}-${i}`} accessibilityLabel="Open the picture" onPress={() => services.openImage?.(img)} onLongPress={held}>
          <Image source={{uri: img.uri, headers: img.headers}} style={{width: 132, height: 132, borderRadius: 12, backgroundColor: t.surfaceHigh}} />
        </Pressable>
      ))}
    </Animated.View>
  );
  const files = !!message.files?.length && (
    <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: message.text ? 6 : 0, justifyContent: mine ? 'flex-end' : 'flex-start'}}>
      {message.files!.map((f, i) => (
        <View key={`${f.name}-${i}`} style={{flexDirection: 'row', alignItems: 'center', maxWidth: 220, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: t.surfaceHigh}}>
          <FileText color={t.muted} size={16} strokeWidth={2} />
          <Text numberOfLines={1} style={{color: t.text, fontSize: 13, marginLeft: 6, flexShrink: 1}}>
            {f.name}
          </Text>
        </View>
      ))}
    </View>
  );
  const caption = !!message.caption && (
    <Text numberOfLines={1} style={{color: t.faint, fontSize: 12, marginTop: 3, textAlign: mine ? 'right' : 'left'}}>
      {message.caption}
    </Text>
  );

  if (mine) {
    return (
      <View style={{alignItems: 'flex-end', paddingVertical: 4}}>
        {pictures}
        {files}
        {!!message.text && (
          <Pressable
            ref={box}
            accessibilityHint={onLongPress ? 'Hold for actions' : undefined}
            onLongPress={held}
            delayLongPress={320}
            style={{maxWidth: '86%', backgroundColor: t.bubbleMine, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 9, opacity: message.pending ? 0.6 : 1, borderWidth: unsent ? 1.5 : 0, borderColor: t.error}}>
            <LinkedText text={message.text} onLongPress={held} />
          </Pressable>
        )}
        {caption}
        {unsent && (
          <>
            <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 2}}>
              <CircleAlert color={t.error} size={14} strokeWidth={2.25} />
              <Text numberOfLines={1} style={{color: t.error, fontSize: 12.5, fontWeight: '500', marginLeft: 4, flexShrink: 1}}>
                Not sent
              </Text>
              {!!onRetry && (
                <Pressable accessibilityRole="button" accessibilityLabel="Retry" hitSlop={6} onPress={onRetry} style={{paddingHorizontal: 10, paddingVertical: 6}}>
                  <Text style={{color: t.accent, fontSize: 14, fontWeight: '600'}}>Retry</Text>
                </Pressable>
              )}
              {!!onDiscard && (
                <Pressable accessibilityRole="button" accessibilityLabel="Delete the unsent message" hitSlop={6} onPress={onDiscard} style={{paddingLeft: 6, paddingVertical: 6}}>
                  <Text style={{color: t.muted, fontSize: 14, fontWeight: '600'}}>Delete</Text>
                </Pressable>
              )}
            </View>
            {!!message.sendError && (
              <Text numberOfLines={2} style={{color: t.muted, fontSize: 12.5, textAlign: 'right', marginBottom: 6}}>
                {message.sendError}
              </Text>
            )}
          </>
        )}
      </View>
    );
  }
  const by = message.author;
  return (
    <View style={{paddingVertical: by ? 9 : 6, ...(by?.alert ? {borderLeftWidth: 3, borderColor: t.error, paddingLeft: 10} : null)}}>
      {!!by && (
        <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 4}}>
          {!!by.avatar && <View style={{marginRight: 8}}>{by.avatar}</View>}
          <Text numberOfLines={1} style={{flex: 1, color: by.color ?? t.text, fontSize: 14, fontWeight: '700'}}>
            {by.name}
          </Text>
          {!!by.tag && (
            <Text numberOfLines={1} style={{maxWidth: '40%', color: by.alert ? t.error : t.muted, fontSize: 12, fontWeight: '700', marginLeft: 8}}>
              {by.tag}
            </Text>
          )}
        </View>
      )}
      {pictures}
      {files}
      <Pressable ref={box} accessibilityHint={onLongPress ? 'Hold for actions' : undefined} onLongPress={held} delayLongPress={320}>
        {message.failed ? (
          <Text style={{color: t.error, fontSize: 15, lineHeight: 21}}>{message.text}</Text>
        ) : (
          <Markdown text={reply} onLongPress={held} />
        )}
      </Pressable>
      {caption}
    </View>
  );
});
