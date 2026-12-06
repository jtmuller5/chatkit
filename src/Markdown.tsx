import React, {useMemo, useState} from 'react';
import {Platform, Text} from 'react-native';
import MarkdownDisplay, {type ASTNode} from 'react-native-markdown-display';
import {Copy, Share2} from 'lucide-react-native';

import {Sheet, SheetRow} from './Sheet';
import {useChatTheme, useKit} from './theme';

/**
 * A reply's text, as Markdown, in the chat's colours.
 *
 * TAP INLINE CODE FOR ITS MENU (2026-12-06, Joe: "tap on any inline code line to open a
 * menu. The first option should be a way to copy the code"): Copy code, then Share when
 * the app lends it. [codeMenu] false leaves the code as plain text (the long-press menu's
 * copy of a message, which is under a menu already).
 */
export function Markdown({text, small, codeMenu = true}: {text: string; small?: boolean; codeMenu?: boolean}) {
  const t = useChatTheme();
  const {services} = useKit();
  const [code, setCode] = useState<string | null>(null);
  const menu = codeMenu && (!!services.copy || !!services.share);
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
  const rules = useMemo(
    () =>
      menu
        ? {
            code_inline: (node: ASTNode, _children: unknown, _parent: unknown, styles: Record<string, object>, inherited: object = {}) => (
              <Text
                key={node.key}
                accessibilityRole="button"
                accessibilityHint="Opens a menu to copy it"
                suppressHighlighting={false}
                onPress={() => {
                  services.haptic?.();
                  setCode(node.content);
                }}
                style={[inherited, styles.code_inline]}>
                {node.content}
              </Text>
            ),
          }
        : undefined,
    [menu, services],
  );
  const run = (fn?: (s: string) => void) => () => {
    const c = code;
    setCode(null);
    if (fn && c !== null) fn(c);
  };
  return (
    <>
      <MarkdownDisplay style={style} rules={rules}>
        {text}
      </MarkdownDisplay>
      {menu && (
        <Sheet open={code !== null} onClose={() => setCode(null)} title={code ?? undefined}>
          {!!services.copy && <SheetRow icon={Copy} label="Copy code" onPress={run(services.copy)} />}
          {!!services.share && <SheetRow icon={Share2} label="Share" onPress={run(services.share)} />}
        </Sheet>
      )}
    </>
  );
}

const MONO = Platform.select({ios: 'Menlo', macos: 'Menlo', default: 'monospace'});
