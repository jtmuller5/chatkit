import React from 'react';
import {useColorScheme, View} from 'react-native';

import {LayerHost} from './Layer';
import {ChatTheme, darkTheme, Insets, KitContext, lightTheme, useKitValue} from './theme';
import type {ChatServices} from './types';

const NONE: Insets = {top: 0, bottom: 0};
const NOTHING: ChatServices = {};

/**
 * Once, around the app. It gives every chat the app's colours, what the app lends (copy,
 * share, the pickers: `ChatServices`) and the safe area, and it is where the message
 * menu and the sheets are drawn on the Mac. With no theme it follows light and dark with
 * its own colours.
 */
export function ChatProvider({
  theme,
  services = NOTHING,
  insets = NONE,
  children,
}: {
  theme?: ChatTheme;
  services?: ChatServices;
  insets?: Insets;
  children: React.ReactNode;
}) {
  const dark = useColorScheme() === 'dark';
  const value = useKitValue(theme ?? (dark ? darkTheme : lightTheme), services, insets);
  return (
    <KitContext.Provider value={value}>
      <View style={{flex: 1}}>
        {children}
        <LayerHost />
      </View>
    </KitContext.Provider>
  );
}
