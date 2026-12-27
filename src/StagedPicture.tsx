import React, {memo, useEffect, useRef} from 'react';
import {Animated, Easing, Image, Platform, Pressable} from 'react-native';
import {X} from 'lucide-react-native';

import {useKit} from './theme';
import type {Attachment} from './types';

/**
 * A picture waiting to be sent, as a thumbnail with an X. It grows in as it is staged.
 * Decoded at the size it is drawn and shown with no fade: a photo from the camera is
 * otherwise read whole for a 64 px square, then faded in over Android's 300 ms.
 */
export const StagedPicture = memo(
  function StagedPicture({picture, onRemove}: {picture: Attachment; onRemove: (a: Attachment) => void}) {
    const {theme: t} = useKit();
    const shown = useRef(new Animated.Value(0)).current;
    useEffect(() => {
      Animated.timing(shown, {toValue: 1, duration: 140, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'macos'}).start();
    }, [shown]);
    return (
      <Animated.View style={{opacity: shown, transform: [{scale: shown.interpolate({inputRange: [0, 1], outputRange: [0.85, 1]})}]}}>
        <Image source={{uri: picture.thumb ?? picture.uri}} resizeMethod="resize" fadeDuration={0} style={{width: 64, height: 64, borderRadius: 10, backgroundColor: t.surface}} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${picture.name}`}
          hitSlop={8}
          onPress={() => onRemove(picture)}
          style={{position: 'absolute', top: -4, right: -4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: t.text}}>
          <X color={t.bg} size={13} strokeWidth={3} />
        </Pressable>
      </Animated.View>
    );
  },
  // onRemove is a new function each render but always reads the newest list.
  (a, b) => a.picture === b.picture,
);
