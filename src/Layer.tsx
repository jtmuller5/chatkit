import React, {useEffect, useRef, useState} from 'react';
import {Modal, Platform, useWindowDimensions, View} from 'react-native';

/**
 * SOMETHING DRAWN OVER THE WHOLE WINDOW: the message menu, a sheet. On a phone that is a
 * transparent Modal, which also takes the Back button. On the Mac, React Native's Modal
 * takes the app down when it opens (react-native-macos 0.83, new architecture), so a
 * layer hands its children to `LayerHost`, which `ChatProvider` draws above the app.
 */
const nodes = new Map<number, React.ReactNode>();
const hosts = new Set<() => void>();
let nextId = 1;
const changed = () => hosts.forEach(h => h());

function Ported({children}: {children: React.ReactNode}) {
  const id = useRef(0);
  if (!id.current) id.current = nextId++;
  // Every render hands over the newest children, as a Modal would show them.
  useEffect(() => {
    nodes.set(id.current, children);
    changed();
  });
  useEffect(
    () => () => {
      nodes.delete(id.current);
      changed();
    },
    [],
  );
  return null;
}

export function LayerHost() {
  const [, bump] = useState(0);
  useEffect(() => {
    const h = () => bump(n => n + 1);
    hosts.add(h);
    return () => {
      hosts.delete(h);
    };
  }, []);
  if (Platform.OS === 'android') return <Measure />;
  if (Platform.OS !== 'macos') return null;
  return (
    <>
      {[...nodes.entries()].map(([id, node]) => (
        <View key={id} style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0}}>
          {node}
        </View>
      ))}
    </>
  );
}

/** More than the bars of the system take, less than a keyboard does. */
const BARS = 120;

/** The height to draw a layer at, when a full one here is [full] and its window says [told]. */
export const steadyHeight = (full: number, told: number) => (told < full && full - told < BARS ? full : told);

/** The full height at each size of the window (a folded or turned phone has another). */
const full = new Map<string, number>();
const useWindowKey = () => {
  const {width, height} = useWindowDimensions();
  return `${width}x${height}`;
};
const learn = (window: string, height: number) => full.set(window, Math.max(full.get(window) ?? 0, height));

/**
 * AS HIGH AS ITS WINDOW, FROM THE START. On Android a Modal is laid out at the height of the screen
 * less its bars, and told its window's own height only when JavaScript has time: up to two seconds
 * later on a busy page. A page drawn again under it can also bring the first height back. Each time
 * what stands at the bottom, a sheet, moved by a bar's height under your finger (Party's settings
 * sheet, 2026-12-27). So the full height is known before (the app's own, from `LayerHost`, and any
 * layer's before this one), and one that is only bars smaller is not followed. A keyboard's is.
 */
function Steady({children}: {children: React.ReactNode}) {
  const window = useWindowKey();
  const [told, setTold] = useState({window, height: 0});
  const known = full.get(window) ?? 0;
  const height = told.window === window && told.height ? steadyHeight(known, told.height) : known;
  return (
    <View
      style={{flex: 1}}
      onLayout={e => {
        const h = e.nativeEvent.layout.height;
        learn(window, h);
        setTold({window, height: h});
      }}>
      <View style={height ? {position: 'absolute', left: 0, right: 0, top: 0, height} : {flex: 1}}>{children}</View>
    </View>
  );
}

/** Measures the app behind its content, so that the first layer of all has its height too. */
function Measure() {
  const window = useWindowKey();
  return (
    <View
      pointerEvents="none"
      style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0}}
      onLayout={e => learn(window, e.nativeEvent.layout.height)}
    />
  );
}

export function Layer({
  visible,
  onRequestClose,
  animation = 'fade',
  children,
}: {
  visible: boolean;
  onRequestClose: () => void;
  /** `none` when the children animate themselves, as a sheet does. */
  animation?: 'fade' | 'none';
  children: React.ReactNode;
}) {
  if (!visible) return null;
  if (Platform.OS === 'macos') return <Ported>{children}</Ported>;
  return (
    // Under the status bar, so the dim covers the whole page; NOT under the navigation
    // bar, where a sheet's last row would sit behind the buttons.
    <Modal visible transparent animationType={animation} statusBarTranslucent onRequestClose={onRequestClose}>
      <Steady>{children}</Steady>
    </Modal>
  );
}
