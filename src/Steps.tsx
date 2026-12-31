import React, {memo, useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {ActivityIndicator, Image, Pressable, ScrollView, Text, View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Brain,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileText,
  Globe,
  ListChecks,
  MessageCircleQuestion,
  LucideIcon,
  Network,
  Pencil,
  Search,
  SquareTerminal,
  Wrench,
  X,
} from 'lucide-react-native';

import {Markdown} from './Markdown';
import {Sheet} from './Sheet';
import {useKit} from './theme';
import type {ChatStep} from './types';

/**
 * THE TRAIL: what the model did on its way to the answer (the Gus chat's
 * `run_steps.dart` and `step_activity.dart`).
 *
 * A turn makes hundreds of tool calls and the answer is the thing worth reading, so a
 * turn's steps are ONE row on the page (`StepGroupTile`: how much work, what it was made
 * of, how long), with the newest step in a small box under it while the turn runs
 * (`StepActivity`). A tap opens every step (`StepPanel`, in a `StepSheet` or beside the
 * chat on a wide screen): one line per tool, its input and output on a tap; a thought
 * collapsed to its first line; what the model said in full.
 *
 * Nothing here fetches. The app hands over the steps it holds and they are redrawn as
 * it learns more.
 */

/** Roughly what each tool does, so the eye can skip a column of Reads. */
const ICONS: Record<string, LucideIcon> = {
  Bash: SquareTerminal,
  Read: FileText,
  NotebookRead: FileText,
  Write: Pencil,
  Edit: Pencil,
  NotebookEdit: Pencil,
  Grep: Search,
  Glob: Search,
  WebFetch: Globe,
  WebSearch: Globe,
  Task: Network,
  Agent: Network,
  TodoWrite: ListChecks,
  AskUserQuestion: MessageCircleQuestion,
};
export const stepIcon = (name: string): LucideIcon => ICONS[name] ?? Wrench;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * HOW MUCH OF THE TRAIL SHOWS AT ONCE, the reader's choice, cycled from the panel's
 * heading: `compact` is rows alone, `thoughts` opens every thought (a thought read in
 * place is the point of the trail; a tool's input is not), `all` opens the tools too.
 * The choice is remembered on the device, and a row opened or closed by hand stands until
 * the view changes again.
 */
export type StepView = 'compact' | 'thoughts' | 'all';

const STEP_VIEWS: StepView[] = ['compact', 'thoughts', 'all'];
const VIEW_LABEL: Record<StepView, string> = {compact: 'Compact', thoughts: 'Thoughts', all: 'Everything'};
const VIEW_KEY = 'chatkit.stepView';

/** The view as it stands, shared by every panel in the session; the device remembers it
 * between runs. */
let rememberedView: StepView = 'compact';

const isStepView = (v: string | null): v is StepView => v === 'compact' || v === 'thoughts' || v === 'all';

/** What the view holds open for a step, before the reader's own taps. */
const forcedByView = (view: StepView, step: ChatStep) =>
  view === 'all' || (view === 'thoughts' && step.kind === 'thinking');

/** "42s", "3m 5s", "1h 2m 3s". */
export function elapsedLabel(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return s < 60 ? `${s}s` : s < 3600 ? `${m}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${m % 60}m ${s % 60}s`;
}

/** What a turn was made of, most frequent first: "Bash ×6 · Edit ×3 · Read ×2". What
 * was said and thought is part of the count, not of this: work is tools. */
export function stepsMadeOf(steps: ChatStep[]): string {
  const counts = new Map<string, number>();
  for (const s of steps) {
    if (s.kind !== 'tool' || !s.name) continue;
    counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => `${name} ×${n}`)
    .join(' · ');
}

/** Wall time from the server's clock, ticking each second while the turn runs. */
function Elapsed({from, to, running}: {from: number; to?: number; running: boolean}) {
  const {theme: t} = useKit();
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (from <= 0 || (!running && to == null)) return null;
  const text = elapsedLabel((running ? Date.now() / 1000 : to!) - from);
  return (
    <Text accessibilityLabel={`Elapsed time ${text}`} style={{color: t.muted, fontSize: 12.5, marginLeft: 8}}>
      {text}
    </Text>
  );
}

/**
 * One turn's whole trail behind a single row: "12 steps · Bash ×6 · Edit ×3", how long
 * it took, and a spinner while it runs. [selected] marks the group the side panel shows.
 */
const TileRow = memo(function TileRow({
  steps,
  running,
  endedAt,
  selected,
  onPress,
}: {
  steps: ChatStep[];
  /** Left out, it runs while any of its steps is unfinished. */
  running?: boolean;
  /** When the turn's reply landed, in unix seconds. */
  endedAt?: number;
  selected?: boolean;
  onPress: () => void;
}) {
  const {theme: t} = useKit();
  const going = running ?? steps.some(s => !s.done);
  const starts = steps.map(s => s.at ?? 0).filter(a => a > 0);
  const startedAt = starts.length ? Math.min(...starts) : 0;
  const made = stepsMadeOf(steps);
  const count = going ? 'Running' : plural(steps.length, 'step');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Steps: ${count}${made ? `, ${made}` : ''}`}
      accessibilityState={{selected: !!selected}}
      onPress={onPress}
      style={({pressed}) => ({flexDirection: 'row', alignItems: 'center', paddingLeft: 2, paddingRight: 8, paddingVertical: 8, borderRadius: 8, backgroundColor: selected ? t.accentSoft : pressed ? t.surfaceHigh : 'transparent'})}>
      <SquareTerminal color={t.muted} size={16} strokeWidth={2} />
      <Text numberOfLines={1} style={{flex: 1, marginLeft: 8, color: t.muted, fontSize: 13, fontWeight: '500'}}>
        {count}
        {!!made && <Text style={{fontSize: 12.5, fontWeight: '400', color: t.faint}}>{`  ·  ${made}`}</Text>}
      </Text>
      <Elapsed from={startedAt} to={endedAt} running={going} />
      {going && <ActivityIndicator size="small" color={t.accent} style={{marginLeft: 8, transform: [{scale: 0.7}]}} />}
      <ChevronRight color={t.muted} size={18} strokeWidth={2} />
    </Pressable>
  );
}, sameTile);

/**
 * The row draws the same unless its steps or its state changed: an app that polls hands
 * over fresh arrays (and a fresh [onPress]) every few seconds, and each would redraw every
 * turn in view. The newest [onPress] is the one a tap uses.
 */
function sameTile(a: TileProps, b: TileProps) {
  if (a.running !== b.running || a.endedAt !== b.endedAt || a.selected !== b.selected) return false;
  if (a.steps.length !== b.steps.length) return false;
  for (let i = 0; i < a.steps.length; i++) {
    const x = a.steps[i];
    const y = b.steps[i];
    if (x !== y && (x.id !== y.id || x.done !== y.done || x.error !== y.error || x.kind !== y.kind || x.name !== y.name || x.at !== y.at)) return false;
  }
  return true;
}

type TileProps = {steps: ChatStep[]; running?: boolean; endedAt?: number; selected?: boolean; onPress: () => void};

/**
 * ONE ROW FOR A TURN'S STEPS: how many, what of, how long. Drawn again only when its steps
 * or its state change (`sameTile`); a tap always runs the newest [onPress].
 */
export function StepGroupTile(props: TileProps & {
  /** Left out, it runs while any of its steps is unfinished. */
  running?: boolean;
  /** When the turn's reply landed, in unix seconds. */
  endedAt?: number;
}) {
  const latest = useRef(props.onPress);
  latest.current = props.onPress;
  const press = useCallback(() => latest.current(), []);
  return <TileRow {...props} onPress={press} />;
}

/**
 * The newest step of a running turn, in one bounded box under the group's row: a tool's
 * name with what it is about, or a thought. A new step takes the old one's place, so the
 * box never grows. With [showThinking] off a thought reads "Thinking…"; [note] stands in
 * for a thought's own words (a rewrite the app made of it).
 */
export function StepActivity({step, showThinking, note}: {step: ChatStep | null; showThinking?: boolean; note?: string}) {
  const {theme: t} = useKit();
  if (!step) return null;
  const thinking = step.kind === 'thinking';
  const label = thinking ? 'Thinking' : step.name || 'Tool call';
  const body = thinking
    ? showThinking
      ? note ?? step.body.trim()
      : 'Thinking…'
    : [step.title.trim(), step.body.trim()].filter(Boolean).join('\n');
  const Icon = thinking ? Brain : SquareTerminal;
  return (
    <View style={{height: 112, marginTop: 8, marginBottom: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: step.error ? t.error : t.line, backgroundColor: t.surface}}>
      <View style={{flexDirection: 'row', alignItems: 'center'}}>
        <Icon color={t.muted} size={16} strokeWidth={2} />
        <Text numberOfLines={1} style={{flex: 1, marginLeft: 8, color: t.text, fontSize: 12.5, fontWeight: '500'}}>
          {label}
        </Text>
      </View>
      <Text numberOfLines={3} style={{color: t.muted, fontSize: 12.5, lineHeight: 17, marginTop: 6}}>
        {body || (thinking ? 'Thinking…' : 'Running…')}
      </Text>
    </View>
  );
}

/** A fixed-height scrolling box for a command and its output: an open step must not
 * push the rest of the trail off the screen. */
function Mono({text, error, maxHeight = 260}: {text: string; error?: boolean; maxHeight?: number}) {
  const {theme: t} = useKit();
  return (
    <ScrollView nestedScrollEnabled style={{maxHeight, marginTop: 6, borderRadius: 8, backgroundColor: t.surfaceHigh}} contentContainerStyle={{padding: 8}}>
      <Text selectable style={{fontFamily: 'monospace', fontSize: 11.5, lineHeight: 15.5, color: error ? t.error : t.muted}}>
        {text}
      </Text>
    </ScrollView>
  );
}

const firstLine = (s: string) => {
  const i = s.indexOf('\n');
  return i < 0 ? s : s.slice(0, i);
};

/**
 * One row of the trail. Whether it is open belongs to whoever draws the list ([open],
 * [onOpen]), so a step left open is still open when the sheet is opened again.
 */
export function StepTile({step: s, open, onOpen}: {step: ChatStep; open: boolean; onOpen: (open: boolean) => void}) {
  const {theme: t, services} = useKit();
  // What the model said on the way, in full: a sentence about what it is about to do is
  // the most useful line in the trail.
  if (s.kind === 'text') {
    return (
      <View style={{paddingLeft: 2, paddingRight: 24, paddingVertical: 8}}>
        <Markdown text={s.body || s.title} small />
      </View>
    );
  }
  const thought = s.kind === 'thinking';
  const running = !thought && !s.done;
  const colour = thought ? t.muted : s.error ? t.error : running ? t.accent : t.muted;
  const Icon = thought ? Brain : stepIcon(s.name);
  const label = thought ? 'Thought' : s.name;
  const detail = thought ? firstLine(s.body) : s.title;
  const Chevron = open ? ChevronUp : ChevronDown;
  const image = !thought && s.done && !s.error ? s.image : undefined;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} ${detail}`.trim()}
        accessibilityState={{expanded: open}}
        onPress={() => onOpen(!open)}
        style={({pressed}) => ({flexDirection: 'row', alignItems: 'center', paddingVertical: 5, paddingHorizontal: 2, borderRadius: 6, backgroundColor: pressed ? t.surfaceHigh : 'transparent'})}>
        <View style={{width: 20, alignItems: 'flex-start'}}>
          {running ? <ActivityIndicator size="small" color={colour} style={{transform: [{scale: 0.6}], marginLeft: -3}} /> : <Icon color={colour} size={15} strokeWidth={2} />}
        </View>
        <Text numberOfLines={1} style={{color: colour, fontSize: 12.5, fontWeight: '600', flexShrink: 0, maxWidth: '50%'}}>
          {label}
        </Text>
        <Text numberOfLines={1} style={{flex: 1, marginLeft: 8, fontFamily: 'monospace', fontSize: 11.5, color: t.muted}}>
          {detail}
        </Text>
        <Chevron color={t.faint} size={16} strokeWidth={2} />
      </Pressable>
      {open && (
        <View style={{paddingLeft: 20, paddingBottom: 4}}>
          {thought ? (
            <Text selectable style={{color: t.muted, fontSize: 12.5, lineHeight: 17.5}}>
              {s.body}
            </Text>
          ) : (
            <>
              {!!s.body && <Mono text={s.body} maxHeight={200} />}
              {!!s.output && <Mono text={s.output} error={s.error} />}
              {!s.output && !running && <Text style={{color: t.muted, fontSize: 11.5, marginTop: 6}}>No output.</Text>}
            </>
          )}
        </View>
      )}
      {/* THE PICTURE IS DRAWN WITHOUT OPENING THE ROW: an image read answers with a
          sentence about the image, which is not the image. */}
      {!!image && <StepImage image={image} onPress={services.openImage ? () => services.openImage!(image) : undefined} />}
    </View>
  );
}

function StepImage({image, onPress}: {image: NonNullable<ChatStep['image']>; onPress?: () => void}) {
  const {theme: t} = useKit();
  const [gone, setGone] = useState(false);
  // A file that has since moved, a machine that is off: the row above still says what
  // was read.
  if (gone) return null;
  return (
    <Pressable accessibilityLabel="Open the picture" disabled={!onPress} onPress={onPress} style={{paddingLeft: 20, paddingTop: 2, paddingBottom: 8, alignItems: 'flex-start'}}>
      <Image source={{uri: image.uri, headers: image.headers}} resizeMode="contain" onError={() => setGone(true)} style={{width: 240, height: 150, borderRadius: 8, backgroundColor: t.surfaceHigh}} />
    </Pressable>
  );
}

/**
 * One turn's steps as a list: the body of the sheet, and the panel beside a chat on a
 * wide screen. [onClose] adds a close button to its heading, for the panel. [openSteps]
 * is the caller's own set of the steps left open (by id); it outlives this list.
 */
export function StepPanel({
  steps,
  openSteps,
  onClose,
  scroll,
}: {
  steps: ChatStep[];
  openSteps?: Set<number>;
  onClose?: () => void;
  /** Scroll by itself (the side panel). In a sheet, the sheet scrolls. */
  scroll?: boolean;
}) {
  const {theme: t, insets} = useKit();
  const [own] = useState(() => new Set<number>());
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const open = openSteps ?? own;
  // Rows the reader shut while the view holds them open; a new view forgives them.
  const [shut, setShut] = useState<Set<number>>(() => new Set());
  const [view, setView] = useState<StepView>(rememberedView);
  const touched = useRef(false);
  useEffect(() => {
    // What was chosen before, on this device: one read per panel, harmless twice.
    AsyncStorage.getItem(VIEW_KEY)
      .then(v => {
        if (isStepView(v) && !touched.current) {
          rememberedView = v;
          setView(v);
        }
      })
      .catch(() => {});
  }, []);
  const choose = (v: StepView) => {
    touched.current = true;
    rememberedView = v;
    setView(v);
    setShut(new Set());
    AsyncStorage.setItem(VIEW_KEY, v).catch(() => {});
  };
  const isOpen = (s: ChatStep) => (shut.has(s.id) ? open.has(s.id) && !forcedByView(view, s) : forcedByView(view, s) || open.has(s.id));
  const running = steps.some(s => !s.done);
  const body = (
    <>
      <View style={{flexDirection: 'row', alignItems: 'center', minHeight: 36, paddingBottom: 8}}>
        <Text numberOfLines={1} style={{color: t.text, fontSize: 16, fontWeight: '600', flexShrink: 1}}>
          {plural(steps.length, 'step')}
        </Text>
        {running && <ActivityIndicator size="small" color={t.accent} style={{marginLeft: 10, transform: [{scale: 0.75}]}} />}
        <View style={{flex: 1}} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Steps view: ${VIEW_LABEL[view]}`}
          hitSlop={8}
          onPress={() => choose(STEP_VIEWS[(STEP_VIEWS.indexOf(view) + 1) % STEP_VIEWS.length])}
          style={{paddingHorizontal: 8, paddingVertical: 6}}>
          <Text style={{color: t.muted, fontSize: 12.5, fontWeight: '600'}}>{VIEW_LABEL[view]}</Text>
        </Pressable>
        {!!onClose && (
          <Pressable accessibilityRole="button" accessibilityLabel="Close steps" hitSlop={8} onPress={onClose} style={{width: 36, height: 36, alignItems: 'center', justifyContent: 'center'}}>
            <X color={t.text} size={20} strokeWidth={2} />
          </Pressable>
        )}
      </View>
      {steps.map(s => (
        <StepTile
          key={s.id}
          step={s}
          open={isOpen(s)}
          onOpen={v => {
            if (v) {
              open.add(s.id);
              if (shut.has(s.id))
                setShut(prev => {
                  const next = new Set(prev);
                  next.delete(s.id);
                  return next;
                });
            } else {
              open.delete(s.id);
              if (forcedByView(view, s))
                setShut(prev => new Set(prev).add(s.id));
            }
            redraw();
          }}
        />
      ))}
    </>
  );
  if (!scroll) return <View style={{paddingHorizontal: 16, paddingBottom: 12}}>{body}</View>;
  return (
    <ScrollView style={{flex: 1, backgroundColor: t.bg}} contentContainerStyle={{paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 + insets.bottom}}>
      {body}
    </ScrollView>
  );
}

/** A turn's steps in a bottom sheet. Hand it the group as it stands now and a sheet
 * opened on a running turn keeps filling in. */
export function StepSheet({steps, openSteps, onClose}: {steps: ChatStep[] | null; openSteps?: Set<number>; onClose: () => void}) {
  return (
    <Sheet open={!!steps} onClose={onClose}>
      {!!steps && <StepPanel steps={steps} openSteps={openSteps} />}
    </Sheet>
  );
}
