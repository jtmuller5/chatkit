import React, {memo, useCallback, useMemo, useRef, useState} from 'react';
import {Linking, Platform, Pressable, StyleProp, StyleSheet, Text, TextStyle, View} from 'react-native';
import MarkdownDisplay, {MarkdownIt, renderRules, type ASTNode, type RenderRules} from 'react-native-markdown-display';
import {Copy, Share2} from 'lucide-react-native';

import {Sheet, SheetRow} from './Sheet';
import {useChatTheme, useKit} from './theme';

/**
 * A reply's text, as Markdown, in the chat's colours.
 *
 * TAP INLINE CODE FOR ITS MENU (2026-12-06: "tap on any inline code line to open a
 * menu. The first option should be a way to copy the code"): Copy code, then Share when
 * the app lends it. A fenced code block has the same menu behind its whole body and a
 * copy icon at its top right (2026-12-31). [codeMenu] false leaves the code as plain text
 * (the long-press menu's copy of a message, which is under a menu already), and its links
 * do nothing there.
 *
 * A bare web address is a link too. Holding a link is [onLongPress], the message's own
 * menu: without it, letting go of a held link would open it.
 *
 * A picture in the text (`![sheet](http://…)`) opens full screen on a tap when the app
 * lends `openImage`, as a message's own pictures do (0.18.0).
 */
export const Markdown = memo(function Markdown({text, small, codeMenu = true, onLongPress}: {text: string; small?: boolean; codeMenu?: boolean; onLongPress?: () => void}) {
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
      // The extra top padding leaves room for the copy icon at its top right. The code is
      // drawn on its own Text: the Pressable around it would not pass the colour on (0.16.0).
      fence: {backgroundColor: t.surfaceHigh, color: t.text, borderWidth: 0, borderRadius: 8, padding: 10, paddingTop: 12, fontFamily: MONO, fontSize: size - 3},
      hr: {backgroundColor: t.line},
      table: {borderColor: t.line},
      tr: {borderColor: t.line},
      bullet_list: {marginBottom: 6},
      ordered_list: {marginBottom: 6},
    }),
    [t, size],
  );
  // THE CODE OF A FENCED BLOCK IS TAPPABLE, WITH A COPY ICON AT ITS TOP RIGHT (2026-12-31).
  // The block opens the same sheet as inline code. Without the sheet (no copy, no share, or
  // codeMenu false — the message's own menu is already open) it stays plain text as it was.
  // The handler reads the services through a ref: a fresh `services` object must not redraw
  // the rules, which the memoized bubbles depend on.
  const copyRef = useRef(services);
  copyRef.current = services;
  const blockCopy = useCallback(
    (node: ASTNode, _children: unknown, _parent: unknown, styles: Record<string, object>, inherited: object = {}) => {
      // The library trims one newline the parser leaves at the end.
      const text = typeof node.content === 'string' ? node.content : String(node.content);
      const code = text.endsWith('\n') ? text.slice(0, -1) : text;
      if (!menu) return <Text key={node.key} style={[inherited, styles.fence]}>{code}</Text>;
      const open = () => {
        copyRef.current.haptic?.();
        setCode(code);
      };
      return (
        <View key={node.key} style={{alignItems: 'flex-end'}}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy the code block"
            accessibilityHint="Opens a menu to copy it"
            onPress={open}
            style={[inherited, styles.fence, {alignSelf: 'stretch'}]}>
            <Text style={{color: t.text}} suppressHighlighting={false}>{code}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy the code block"
            accessibilityHint="Opens a menu to copy it"
            hitSlop={6}
            onPress={open}
            style={{position: 'absolute', top: 2, right: 2, padding: 6, borderRadius: 6}}>
            <Copy color={t.faint} size={15} strokeWidth={2} />
          </Pressable>
        </View>
      );
    },
    [menu, t.faint, t.text],
  );
  const codeRule = useMemo(
    () => ({
      ...(menu
        ? {
            code_inline: (node: ASTNode, _children: unknown, _parent: unknown, styles: Record<string, object>, inherited: object = {}) => (
              <Text
                key={node.key}
                accessibilityRole="button"
                accessibilityHint="Opens a menu to copy it"
                suppressHighlighting={false}
                onPress={() => {
                  copyRef.current.haptic?.();
                  setCode(node.content);
                }}
                style={[inherited, styles.code_inline]}>
                {node.content}
              </Text>
            ),
          }
        : {}),
      fence: blockCopy,
    }),
    [menu, blockCopy],
  );
  const linkRule = useMemo<RenderRules['link']>(
    () => (node: ASTNode, children: React.ReactNode, _parent: unknown, styles: Record<string, object>) => (
      <Text key={node.key} style={styles.link} {...(codeMenu ? linkProps(node.attributes.href, onLongPress) : null)}>
        {children}
      </Text>
    ),
    [codeMenu, onLongPress],
  );
  // A PICTURE IN THE TEXT OPENS FULL SCREEN (0.18.0): a contact sheet drawn as wide as the
  // chat is too small to read. The library draws it; this only makes it tappable, and only
  // when the app lends a viewer. Held, it is the message, like a link.
  const canOpen = codeMenu && !!services.openImage;
  const imageRule = useMemo(
    () =>
      canOpen
        ? (node: ASTNode, ...rest: unknown[]) => {
            const drawn = (renderRules.image as unknown as (...a: unknown[]) => React.ReactElement<{source: {uri: string}}> | null)(node, ...rest);
            if (!drawn) return null;
            const uri = drawn.props.source.uri;
            return (
              <Pressable key={node.key} accessibilityRole="imagebutton" accessibilityLabel="Open the picture" onPress={() => copyRef.current.openImage?.({uri})} onLongPress={onLongPress}>
                {drawn}
              </Pressable>
            );
          }
        : null,
    [canOpen, onLongPress],
  );
  const rules = useMemo<RenderRules>(() => ({link: linkRule, ...codeRule, ...(imageRule ? {image: imageRule as unknown as RenderRules['image']} : null)}), [linkRule, codeRule, imageRule]);
  const run = (fn?: (s: string) => void) => () => {
    const c = code;
    setCode(null);
    if (fn && c !== null) fn(c);
  };
  // Drawn once per text and style: opening the code menu does not parse it again.
  const drawn = useMemo(() => {
    const blocks = text.length > SPLIT_OVER ? markdownBlocks(text) : [text];
    return blocks.map((b, i) => <Block key={i} text={b} style={style} rules={rules} />);
  }, [text, style, rules]);
  return (
    <>
      {drawn}
      {menu && (
        <Sheet open={code !== null} onClose={() => setCode(null)} title={code ?? undefined}>
          {!!services.copy && <SheetRow icon={Copy} label="Copy code" onPress={run(services.copy)} />}
          {!!services.share && <SheetRow icon={Share2} label="Share" onPress={run(services.share)} />}
        </Sheet>
      )}
    </>
  );
});

/**
 * Words drawn as typed, with the web addresses in them as links: a person's own message, a
 * question. By default they look as in a message; [style] is on top of that.
 */
export const LinkedText = memo(function LinkedText({
  text,
  onLongPress,
  style,
  linkColor,
  numberOfLines,
}: {
  text: string;
  onLongPress?: () => void;
  style?: StyleProp<TextStyle>;
  /** Without it a link is only underlined. */
  linkColor?: string;
  numberOfLines?: number;
}) {
  const t = useChatTheme();
  const parts = useMemo(() => {
    const out: React.ReactNode[] = [];
    let at = 0;
    for (const m of PARSER.linkify.match(text) ?? []) {
      if (m.index > at) out.push(text.slice(at, m.index));
      out.push(
        <Text key={m.index} style={{textDecorationLine: 'underline', ...(linkColor ? {color: linkColor} : {})}} {...linkProps(m.url, onLongPress)}>
          {m.raw}
        </Text>,
      );
      at = m.lastIndex;
    }
    if (!out.length) return text;
    if (at < text.length) out.push(text.slice(at));
    return out;
  }, [text, onLongPress, linkColor]);
  return (
    <Text numberOfLines={numberOfLines} style={[{color: t.text, fontSize: 16, lineHeight: 22}, style]}>
      {parts}
    </Text>
  );
});

/**
 * A REPLY WITHOUT THE HARNESS'S NOTE ABOUT A PICTURE IT READ (0.18.0). Claude Code answers
 * an image read with `[Image: original 2560x960, displayed at 2000x750. Multiply
 * coordinates by 1.28 to map to original image.]`, meant for the model; a local model
 * copied it into its answer, where it says nothing to the reader. Only a whole line of
 * exactly that shape is taken out: the same words inside a sentence stay.
 */
const IMAGE_NOTE = /^[ \t]*\[Image: original \d+x\d+, displayed at \d+x\d+\. Multiply coordinates by \d+(?:\.\d+)? to map to original image\.\][ \t]*(?:\r?\n|$)/gm;
export const withoutImageNotes = (text: string) => (text.includes('[Image: original ') ? text.replace(IMAGE_NOTE, '') : text);

const linkProps = (url: string, onLongPress?: () => void) => ({
  accessibilityRole: 'link' as const,
  // Nothing on the phone may open it (a relative path, an unknown scheme).
  onPress: () => void Promise.resolve(Linking.openURL(url)).catch(() => {}),
  onLongPress,
});

/** One function for the life of the component, so a new handler does not redraw the text. */
export function useStable(fn: () => void) {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback(() => latest.current(), []);
}

/** One block of a reply. A block whose words did not change is not parsed again. */
const Block = memo(function Block({text, style, rules}: {text: string; style: StyleSheet.NamedStyles<any>; rules?: RenderRules}) {
  return (
    <MarkdownDisplay style={style} rules={rules} markdownit={PARSER} {...STABLE}>
      {text}
    </MarkdownDisplay>
  );
});

/**
 * A LONG REPLY IN BLOCKS (2026-12-20). The Markdown library parses the whole text on
 * every change, so a streamed reply was parsed again in full for every piece that
 * arrived. Split at blank lines into blocks, only the block still growing is parsed
 * again. Never split inside a fence, before an indented line (a list item's or a
 * paragraph's continuation), or before a list item (one list stays one list).
 */
const SPLIT_OVER = 1200;
export function markdownBlocks(text: string): string[] {
  const lines = text.split('\n');
  const out: string[] = [];
  let cur: string[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
    }
    cur.push(line);
    if (fence || line.trim() !== '') continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    const next = lines[j];
    if (next === undefined || /^\s/.test(next) || /^(\d+[.)]|[-*+])\s/.test(next)) continue;
    if (cur.some(l => l.trim() !== '')) {
      out.push(cur.join('\n'));
      cur = [];
    }
  }
  if (cur.length) out.push(cur.join('\n'));
  return out;
}

// SHARED, NOT MADE PER MESSAGE (2026-12-20). The library's defaults for these are built
// fresh on every render: a new Markdown parser, and a new list and element that make it
// rebuild every style. Given once, a message's parser and styles are made once.
//
// Bare addresses are links only with their scheme (https://…): guessing at the rest makes
// links of README.md and chat.py, whose endings are also countries.
export const PARSER = MarkdownIt({typographer: true, linkify: true});
PARSER.linkify.set({fuzzyLink: false, fuzzyEmail: false});
PARSER.linkify.add('//', null as never);
// Models like to end the bold before an address and to start it again for the colon after it:
// `**Open** http://x.test**:** now`. By the rules of Markdown the second pair is not bold but
// plain asterisks. There is nothing to see in a bold colon: only the mark itself is drawn.
type Tokens = {type: string; content: string; children: Tokens | null}[];
PARSER.core.ruler.after('inline', 'bold_marks', ((state: {tokens: Tokens}) => {
  for (const block of state.tokens)
    for (const x of block.children ?? []) if (x.type === 'text') x.content = x.content.replace(/\*\*([:;,.!?]+)\*\*/g, '$1');
}) as never);
const IMAGE_HANDLERS = ['data:image/png;base64', 'data:image/gif;base64', 'data:image/jpeg;base64', 'https://', 'http://'];
const MORE = <Text key="dotdotdot">...</Text>;
// Not in the library's typings, though it takes both.
const STABLE = {allowedImageHandlers: IMAGE_HANDLERS, topLevelMaxExceededItem: MORE} as object;

const MONO = Platform.select({ios: 'Menlo', macos: 'Menlo', default: 'monospace'});
