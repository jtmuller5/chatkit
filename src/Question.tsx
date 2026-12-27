import React, {useRef, useState} from 'react';
import {Pressable, Text, TextInput, View} from 'react-native';
import {Check} from 'lucide-react-native';

import {LinkedText} from './Markdown';
import {useKit} from './theme';
import type {ChatQuestion, ChatStep, QuestionAnswers} from './types';

/**
 * A QUESTION FROM THE MODEL, answered with a tap: the shape of Claude Code's
 * `AskUserQuestion` (one to four questions, two to four options each, some taking several
 * answers), drawn in the conversation where the model asked.
 *
 * One question with one answer is sent the moment it is tapped. Anything more (several
 * questions, several answers, words typed under Other) waits for "Send answers", which is
 * on once every question has an answer. [answered] draws what was chosen, read-only.
 *
 * The answers come back keyed by question, several answers joined with ", ", as
 * `AskUserQuestion` itself returns them. `answerText` turns them into a message.
 */
export function QuestionCard({
  questions,
  onAnswer,
  answered,
}: {
  questions: ChatQuestion[];
  onAnswer?: (answers: QuestionAnswers) => void;
  /** Already answered: shown, and nothing can be changed. */
  answered?: QuestionAnswers;
}) {
  const {theme: t} = useKit();
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [otherOn, setOtherOn] = useState<Record<string, boolean>>({});
  const locked = !!answered || !onAnswer;

  // What each question's answer is now: what was picked, then what was typed under Other.
  const answerOf = (q: ChatQuestion): string => {
    const typed = otherOn[q.question] ? (other[q.question] ?? '').trim() : '';
    return [...(picked[q.question] ?? []), ...(typed ? [typed] : [])].join(', ');
  };
  const quick = questions.length === 1 && !questions[0].multiSelect;
  const ready = questions.every(q => answerOf(q));
  // A second tap while the answer is on its way sends nothing; if it never lands (the
  // app shows why), the card takes taps again after a moment.
  const sending = useRef(0);
  // New questions take the first tap.
  const asked = useRef(questions);
  if (asked.current !== questions) {
    asked.current = questions;
    sending.current = 0;
  }
  const once = (answers: QuestionAnswers) => {
    if (Date.now() - sending.current < 3000) return;
    sending.current = Date.now();
    onAnswer?.(answers);
  };
  const send = () => once(Object.fromEntries(questions.map(q => [q.question, answerOf(q)])));

  const pick = (q: ChatQuestion, label: string) => {
    if (locked) return;
    if (quick) return once({[q.question]: label});
    const now = picked[q.question] ?? [];
    const next = q.multiSelect ? (now.includes(label) ? now.filter(x => x !== label) : [...now, label]) : [label];
    setPicked({...picked, [q.question]: next});
    if (!q.multiSelect) setOtherOn({...otherOn, [q.question]: false});
  };
  const toggleOther = (q: ChatQuestion) => {
    if (locked) return;
    const on = !otherOn[q.question];
    setOtherOn({...otherOn, [q.question]: on});
    if (on && !q.multiSelect) setPicked({...picked, [q.question]: []});
  };

  return (
    <View style={{marginVertical: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, gap: 14}}>
      {questions.map(q => {
        // An answer given before: the options it names are marked, the rest is Other's words.
        const given = answered?.[q.question];
        const {chosen, typed: givenOther} = readAnswer(q, given ?? '');
        const isOn = (label: string) => (answered ? chosen.includes(label) : (picked[q.question] ?? []).includes(label));
        const otherShown = answered ? !!givenOther : !!otherOn[q.question];
        return (
          <View key={q.question} accessibilityRole={q.multiSelect ? undefined : 'radiogroup'}>
            {!!q.header && (
              <Text numberOfLines={1} style={{color: t.accent, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, marginBottom: 4}}>
                {q.header.toUpperCase()}
              </Text>
            )}
            <LinkedText text={q.question} linkColor={t.accent} style={{fontWeight: '600', marginBottom: 6}} />
            {q.multiSelect && !locked && <Text style={{color: t.muted, fontSize: 13, marginBottom: 4}}>Choose any that apply</Text>}
            {q.options.map(o => (
              <Choice key={o.label} label={o.label} description={o.description} on={isOn(o.label)} square={!!q.multiSelect} disabled={locked} onPress={() => pick(q, o.label)} />
            ))}
            {(!locked || otherShown) && (
              <Choice label="Other" description={locked ? undefined : 'Type your own answer'} on={otherShown} square={!!q.multiSelect} disabled={locked} onPress={() => toggleOther(q)} />
            )}
            {otherShown &&
              (locked ? (
                <Text style={{color: t.text, fontSize: 15, marginLeft: 34, marginTop: 2}}>{givenOther}</Text>
              ) : (
                <TextInput
                  accessibilityLabel={`Your answer: ${q.question}`}
                  value={other[q.question] ?? ''}
                  onChangeText={v => setOther({...other, [q.question]: v})}
                  autoFocus
                  multiline
                  placeholder="Your answer"
                  placeholderTextColor={t.faint}
                  {...(quick ? {submitBehavior: 'submit' as const, returnKeyType: 'send' as const, onSubmitEditing: () => ready && send()} : {})}
                  style={{color: t.text, fontSize: 15, marginLeft: 34, marginTop: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceHigh, maxHeight: 120}}
                />
              ))}
          </View>
        );
      })}
      {!locked && !(quick && !otherOn[questions[0]?.question]) && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={questions.length > 1 ? 'Send answers' : 'Send answer'}
          accessibilityState={{disabled: !ready}}
          disabled={!ready}
          onPress={send}
          style={{alignSelf: 'flex-end', height: 40, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 20, backgroundColor: t.accent, opacity: ready ? 1 : 0.4}}>
          <Text numberOfLines={1} style={{color: t.onAccent, fontSize: 15, fontWeight: '600'}}>
            {questions.length > 1 ? 'Send answers' : 'Send answer'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * An answer as the card sent it, read back: the options it names, and the rest, which was
 * typed under Other. Matched against the options rather than split at the commas: a label
 * can hold one ("Yes, ship it" came back as Other, 2026-12-13). What was picked comes before
 * what was typed, so the first words that are no option start the typed ones.
 */
export function readAnswer(q: ChatQuestion, given: string): {chosen: string[]; typed: string} {
  const labels = q.options.map(o => o.label);
  if (!q.multiSelect) return labels.includes(given) ? {chosen: [given], typed: ''} : {chosen: [], typed: given};
  // Longest first, so "App, the CLI" is not taken for "App".
  const byLength = [...labels].sort((a, b) => b.length - a.length);
  const chosen: string[] = [];
  let rest = given;
  while (rest) {
    const label = byLength.find(l => !chosen.includes(l) && (rest === l || rest.startsWith(`${l}, `)));
    if (!label) break;
    chosen.push(label);
    rest = rest.slice(label.length + 2);
  }
  return {chosen, typed: rest};
}

/** One option: a round mark for one answer, a square one for several, and its words. */
function Choice({label, description, on, square, disabled, onPress}: {label: string; description?: string; on: boolean; square: boolean; disabled: boolean; onPress: () => void}) {
  const {theme: t} = useKit();
  return (
    <Pressable
      accessibilityRole={square ? 'checkbox' : 'radio'}
      accessibilityState={square ? {checked: on, disabled} : {selected: on, disabled}}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({pressed}) => ({flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8, paddingHorizontal: 4, borderRadius: 10, backgroundColor: pressed ? t.surfaceHigh : 'transparent', opacity: disabled && !on ? 0.5 : 1})}>
      <View style={{width: 22, height: 22, marginTop: 1, borderRadius: square ? 6 : 11, borderWidth: 2, borderColor: on ? t.accent : t.faint, backgroundColor: on ? t.accent : 'transparent', alignItems: 'center', justifyContent: 'center'}}>
        {on && <Check color={t.onAccent} size={14} strokeWidth={3} />}
      </View>
      <View style={{flex: 1, marginLeft: 12}}>
        <Text numberOfLines={2} style={{color: t.text, fontSize: 15, fontWeight: on ? '600' : '500'}}>
          {label}
        </Text>
        {!!description && (
          <LinkedText text={description} linkColor={t.accent} numberOfLines={3} style={{color: t.muted, fontSize: 13, marginTop: 2, lineHeight: 18}} />
        )}
      </View>
    </Pressable>
  );
}

/** The questions in a step that is an `AskUserQuestion` call, or null for any other step
 * (or one whose input is not whole yet). */
export function questionsFrom(step: Pick<ChatStep, 'kind' | 'name' | 'body'>): ChatQuestion[] | null {
  if (step.kind !== 'tool' || step.name !== 'AskUserQuestion') return null;
  let input: any;
  try {
    input = JSON.parse(step.body);
  } catch {
    return null;
  }
  // The model sometimes sends the list as a JSON string inside the input (seen 2026-12-03).
  let qs: unknown = input?.questions;
  if (typeof qs === 'string') {
    try {
      qs = JSON.parse(qs);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(qs)) return null;
  const out: ChatQuestion[] = [];
  for (const q of qs) {
    if (typeof q?.question !== 'string' || !Array.isArray(q.options)) continue;
    const options = q.options
      .filter((o: any) => typeof o?.label === 'string')
      .map((o: any) => ({label: o.label, ...(typeof o.description === 'string' && o.description ? {description: o.description} : {})}));
    out.push({question: q.question, ...(typeof q.header === 'string' && q.header ? {header: q.header} : {}), options, ...(q.multiSelect ? {multiSelect: true} : {})});
  }
  return out.length ? out : null;
}

/** The answers as a message to send back: each question with its answer under it, so a
 * model whose question never reached it as a tool result still knows what was answered. */
export function answerText(questions: ChatQuestion[], answers: QuestionAnswers): string {
  return questions.map(q => `${q.question}\n→ ${answers[q.question] ?? ''}`).join('\n\n');
}
