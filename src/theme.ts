import React, {createContext, useContext} from 'react';

import type {ChatServices} from './types';

/** The colours the chat draws with. Each app passes its own. */
export type ChatTheme = {
  bg: string;
  surface: string;
  surfaceHigh: string;
  text: string;
  muted: string;
  faint: string;
  line: string;
  accent: string;
  accentSoft: string;
  onAccent: string;
  error: string;
  /** The person's own bubbles. */
  bubbleMine: string;
};

export const lightTheme: ChatTheme = {
  bg: '#f7f8f8',
  surface: '#ffffff',
  surfaceHigh: '#eef1f1',
  text: '#16191a',
  muted: '#5b6466',
  faint: '#8b9496',
  line: '#dde2e3',
  accent: '#0f8a86',
  accentSoft: '#d7efee',
  onAccent: '#ffffff',
  error: '#c4383d',
  bubbleMine: '#d7efee',
};

export const darkTheme: ChatTheme = {
  bg: '#0f1213',
  surface: '#171b1c',
  surfaceHigh: '#212728',
  text: '#e8eced',
  muted: '#a3adaf',
  faint: '#6f797b',
  line: '#2b3234',
  accent: '#3fbdb7',
  accentSoft: '#173938',
  onAccent: '#0b1a1a',
  error: '#ef6a6e',
  bubbleMine: '#173938',
};

export type Insets = {top: number; bottom: number};

type Kit = {theme: ChatTheme; services: ChatServices; insets: Insets};

export const KitContext = createContext<Kit>({theme: lightTheme, services: {}, insets: {top: 0, bottom: 0}});

export const useKit = () => useContext(KitContext);
export const useChatTheme = () => useContext(KitContext).theme;

export function useKitValue(theme: ChatTheme, services: ChatServices, insets: Insets): Kit {
  return React.useMemo(() => ({theme, services, insets}), [theme, services, insets.top, insets.bottom]); // eslint-disable-line react-hooks/exhaustive-deps
}
