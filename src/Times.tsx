import React, {createContext, memo, useContext, useMemo, useRef, useState} from 'react';
import {Animated, PanResponder, Platform, Text, View} from 'react-native';

import {useKit} from './theme';

/** How far the conversation slides: the width of the column of times it uncovers. */
const PULL = 76;
/** A message taller than this has its time again every so far up it. */
const AGAIN = 280;
const native = Platform.OS !== 'macos'; // the native driver leaves the Mac's views stale

const PullContext = createContext<Animated.Value | null>(null);
const ShownContext = createContext(false);

/**
 * PULL LEFT FOR THE TIMES (2026-12-27: "pull left on messages to see when they were
 * sent"). The whole conversation follows the finger, uncovers when each message was sent,
 * and goes back when let go. Only a mostly sideways drag starts it, so the list still
 * scrolls and a hold still opens the menu.
 *
 * The rows move, not the list: the list cuts off whatever is outside it. One animated
 * value moves them all, and only the times are drawn again when a pull starts.
 */
export function PullForTimes({enabled, children}: {enabled: boolean; children: React.ReactNode}) {
  const x = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(false);
  const on = useRef(enabled);
  on.current = enabled;
  const pan = useMemo(() => {
    const back = () =>
      Animated.spring(x, {toValue: 0, useNativeDriver: native, bounciness: 0, speed: 20}).start(({finished}) => {
        // Caught again on its way back: the times stay.
        if (finished) setShown(false);
      });
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => on.current && g.numberActiveTouches === 1 && g.dx < -12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderGrant: () => {
        x.stopAnimation();
        setShown(true);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.max(-PULL, Math.min(0, g.dx))),
      onPanResponderRelease: back,
      onPanResponderTerminate: back,
    });
  }, [x]);
  return (
    <PullContext.Provider value={x}>
      <ShownContext.Provider value={shown}>
        <View style={{flex: 1}} collapsable={false} {...pan.panHandlers}>
          {children}
        </View>
      </ShownContext.Provider>
    </PullContext.Provider>
  );
}

/** A row of the conversation that slides with the pull, with its time past its right edge. */
export function PulledRow({at, children}: {at?: number; children: React.ReactNode}) {
  const x = useContext(PullContext);
  const height = useRef(0); // read when a pull starts, so a growing reply redraws nothing
  if (!x) return <>{children}</>;
  return (
    <Animated.View onLayout={e => (height.current = e.nativeEvent.layout.height)} style={{transform: [{translateX: x}]}}>
      {children}
      {!!at && <SentAt at={at} height={height} />}
    </Animated.View>
  );
}

/** Drawn only during a pull, so it is right about today and costs nothing otherwise. At
 * the foot of the message, and again up a tall one, so a reply longer than the screen
 * shows its time wherever it is being read. */
const SentAt = memo(function SentAt({at, height}: {at: number; height: React.RefObject<number>}) {
  const {theme: t} = useKit();
  if (!useContext(ShownContext)) return null;
  const {day, time} = sentLabel(at);
  const line = {color: t.muted, fontSize: 12, textAlign: 'right'} as const;
  return (
    <>
      {Array.from({length: Math.max(1, Math.floor(height.current / AGAIN))}, (_, i) => (
        <View key={i} pointerEvents="none" style={{position: 'absolute', right: -PULL, bottom: 8 + i * AGAIN, width: PULL - 6}}>
          {!!day && (
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={line}>
              {day}
            </Text>
          )}
          <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={line}>
            {time}
          </Text>
        </View>
      ))}
    </>
  );
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "3:42 PM", with the day too when it was not today: "Yesterday", "Dec 3", "Dec 3 '25". */
export function sentLabel(at: number, now = new Date()): {day?: string; time: string} {
  const d = new Date(at * 1000);
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  if (d.toDateString() === now.toDateString()) return {time};
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return {day: 'Yesterday', time};
  const day = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return {day: d.getFullYear() === now.getFullYear() ? day : `${day} '${String(d.getFullYear()).slice(2)}`, time};
}
