import React, {useEffect, useRef, useState} from 'react';
import {AccessibilityInfo, AppState, View} from 'react-native';
import Svg, {Rect} from 'react-native-svg';

import {useKit} from './theme';

/** One trip round the outline, and how often the head is moved (25 a second: smooth
 * enough, and a lighter load on the thread that draws a streaming reply). */
const LAP_MS = 2400;
const FRAME_MS = 40;
const STROKE = 2.5;
/** The trail is a quarter of the outline, drawn as overlaid dashes that end at the same
 * head: where more of them overlap it is brighter, so the tail fades. */
const TAILS = [0.25, 0.17, 0.1, 0.04];

/**
 * A highlight that runs round the composer's outline while a turn runs (the Gus chat's
 * `working_border.dart`), without changing its layout: it is drawn over the tile, and
 * takes no touches. With "reduce motion" on, the outline is the accent colour and still.
 *
 * The head is moved by redrawing plain rects on a timer. It was an `Animated` value on the
 * SVG's `strokeDashoffset` until 2026-12-03, when a phone showed no border; the
 * timer version was then seen moving on the Android emulator (new architecture,
 * react-native-svg 15). Do not go back to the animated prop without seeing it on a device.
 */
export function WorkingBorder({active, radius = 24, children}: {active: boolean; radius?: number; children: React.ReactNode}) {
  const {theme: t} = useKit();
  const [size, setSize] = useState<{w: number; h: number} | null>(null);
  const [still, setStill] = useState(false);
  const [at, setAt] = useState(0); // 0..1 round the outline
  const began = useRef(0);

  useEffect(() => {
    let on = true;
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then(v => on && setStill(!!v))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);

  // Not drawn while the app is in the background.
  const [shown, setShown] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => setShown(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!active || still || !shown) return;
    if (!began.current) began.current = Date.now();
    const timer = setInterval(() => setAt(((Date.now() - began.current) % LAP_MS) / LAP_MS), FRAME_MS);
    return () => clearInterval(timer);
  }, [active, still, shown]);
  useEffect(() => {
    if (!active) {
      began.current = 0;
      setAt(0);
    }
  }, [active]);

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
                <Rect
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
                  strokeDashoffset={length * part - length * at}
                />
              ))
            )}
          </Svg>
        </View>
      )}
    </View>
  );
}
