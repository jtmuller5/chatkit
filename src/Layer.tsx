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

/** The height to draw a layer at, when it was [now] and its window says [told]. */
export const steadyHeight = (now: number, told: number) => (told < now && now - told < BARS ? now : told);

/**
 * AS HIGH AS ITS WINDOW IS, AND THAT ALONE. On Android a Modal starts at the height of the screen
 * less its bars, then gets its window's own. When the page under it is drawn again React Native
 * can go back to that first height for a moment, and what stands at the bottom, a sheet, jumps up
 * by the height of a bar (Party's settings sheet, 2026-12-27). So a height that is a bar's worth
 * smaller is not followed. A keyboard's is, and a turned or folded phone starts again.
 */
function Steady({children}: {children: React.ReactNode}) {
  const {width, height: screen} = useWindowDimensions();
  const window = `${width}x${screen}`;
  const [is, setIs] = useState({window, height: 0});
  const height = is.window === window ? is.height : 0;
  return (
    <View
      style={{flex: 1}}
      onLayout={e => {
        const told = e.nativeEvent.layout.height;
        setIs(was => {
          const next = was.window === window ? steadyHeight(was.height, told) : told;
          return was.window === window && was.height === next ? was : {window, height: next};
        });
      }}>
      <View style={height ? {position: 'absolute', left: 0, right: 0, top: 0, height} : {flex: 1}}>{children}</View>
    </View>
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
