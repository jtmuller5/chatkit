import React, {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, Animated, Easing, View} from 'react-native';
import Svg, {Rect} from 'react-native-svg';

import {useKit} from './theme';

const AnimatedRect = Animated.createAnimatedComponent(Rect);
const STROKE = 2.5;
/** The trail is a quarter of the outline, drawn as overlaid dashes that end at the same
 * head: where more of them overlap it is brighter, so the tail fades. */
const TAILS = [0.25, 0.17, 0.1, 0.04];

/**
 * A highlight that runs round the composer's outline while a turn runs (the Gus chat's
 * `working_border.dart`), without changing its layout: it is drawn over the tile, and
 * takes no touches. With "reduce motion" on, the outline is the accent colour and still.
 * [radius] is the tile's corner radius.
 */
export function WorkingBorder({active, radius = 24, children}: {active: boolean; radius?: number; children: React.ReactNode}) {
  const {theme: t} = useKit();
  const [size, setSize] = useState<{w: number; h: number} | null>(null);
  const [still, setStill] = useState(false);
  const turn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let on = true;
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then(v => on && setStill(!!v))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);

  useEffect(() => {
    if (!active || still) return;
    turn.setValue(0);
    const loop = Animated.loop(Animated.timing(turn, {toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: false}));
    loop.start();
    return () => loop.stop();
  }, [active, still, turn]);

  const w = size ? size.w - STROKE : 0;
  const h = size ? size.h - STROKE : 0;
  const r = Math.max(0, Math.min(radius - STROKE / 2, w / 2, h / 2));
  const length = 2 * (w + h) - 8 * r + 2 * Math.PI * r;

  return (
    <View
      accessibilityLabel={active ? 'Model working' : undefined}
      accessibilityLiveRegion={active ? 'polite' : 'none'}
      onLayout={e => {
        const {width, height} = e.nativeEvent.layout;
        if (!size || size.w !== width || size.h !== height) setSize({w: width, h: height});
      }}>
      {children}
      {active && !!size && w > 0 && h > 0 && (
        <View pointerEvents="none" style={{position: 'absolute', left: 0, top: 0, right: 0, bottom: 0}}>
          <Svg width={size.w} height={size.h}>
            {still ? (
              <Rect x={STROKE / 2} y={STROKE / 2} width={w} height={h} rx={r} ry={r} fill="none" stroke={t.accent} strokeWidth={STROKE} />
            ) : (
              TAILS.map(part => (
                <AnimatedRect
                  key={part}
                  x={STROKE / 2}
                  y={STROKE / 2}
                  width={w}
                  height={h}
                  rx={r}
                  ry={r}
                  fill="none"
                  stroke={t.accent}
                  strokeOpacity={1 / TAILS.length}
                  strokeWidth={STROKE}
                  strokeLinecap="round"
                  strokeDasharray={[length * part, length * (1 - part)]}
                  // The dash starts a tail's length behind the head, wherever the head is.
                  strokeDashoffset={turn.interpolate({inputRange: [0, 1], outputRange: [length * part, length * part - length]})}
                />
              ))
            )}
          </Svg>
        </View>
      )}
    </View>
  );
}
