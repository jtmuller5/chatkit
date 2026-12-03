import React, {useMemo} from 'react';
import {Platform} from 'react-native';
import MarkdownDisplay from 'react-native-markdown-display';

import {useChatTheme} from './theme';

/** A reply's text, as Markdown, in the chat's colours. */
export function Markdown({text, small}: {text: string; small?: boolean}) {
  const t = useChatTheme();
  const size = small ? 14 : 16;
  const style = useMemo(
    () => ({
      body: {color: t.text, fontSize: size, lineHeight: Math.round(size * 1.42)},
      paragraph: {marginTop: 0, marginBottom: 8},
      heading1: {fontSize: size + 6, fontWeight: '700' as const, marginTop: 6, marginBottom: 6},
      heading2: {fontSize: size + 3, fontWeight: '700' as const, marginTop: 6, marginBottom: 4},
      heading3: {fontSize: size + 1, fontWeight: '700' as const, marginTop: 4, marginBottom: 4},
      link: {color: t.accent},
      blockquote: {backgroundColor: 'transparent', borderLeftColor: t.line, borderLeftWidth: 3, paddingLeft: 10, marginLeft: 0},
      code_inline: {backgroundColor: t.surfaceHigh, color: t.text, borderWidth: 0, fontFamily: MONO, fontSize: size - 2},
      code_block: {backgroundColor: t.surfaceHigh, color: t.text, borderWidth: 0, borderRadius: 8, padding: 10, fontFamily: MONO, fontSize: size - 3},
      fence: {backgroundColor: t.surfaceHigh, color: t.text, borderWidth: 0, borderRadius: 8, padding: 10, fontFamily: MONO, fontSize: size - 3},
      hr: {backgroundColor: t.line},
      table: {borderColor: t.line},
      tr: {borderColor: t.line},
      bullet_list: {marginBottom: 6},
      ordered_list: {marginBottom: 6},
    }),
    [t, size],
  );
  return <MarkdownDisplay style={style}>{text}</MarkdownDisplay>;
}

const MONO = Platform.select({ios: 'Menlo', macos: 'Menlo', default: 'monospace'});
