import React from 'react';
import {SvgXml} from 'react-native-svg';

import {LOGOS, type Maker} from './logos';
import {useKit} from './theme';
import type {ChatModel} from './types';

/** Who made a model, read from its words; an id like `local` says nothing, but its label
 * ("Local (GLM, all Sparks)") does. The first match wins, so the order matters little:
 * no maker's word is in another's. */
const WORDS: [Maker, RegExp][] = [
  ['anthropic', /claude|opus|sonnet|haiku|fable|anthropic/i],
  ['google', /gemini|gemma|google/i],
  ['openai', /\bgpt|codex|openai|\bo[134]\b/i],
  ['qwen', /qwen|qwq/i],
  ['zai', /\bglm|zhipu|z\.ai/i],
  ['deepseek', /deepseek/i],
  ['mistral', /mistral|mixtral|codestral|magistral/i],
  ['kimi', /kimi|moonshot/i],
];

/** The maker of a model: its own [ChatModel.maker] when the app gave one, else what its
 * id and label name. Undefined for a model nothing names. */
export function modelMaker(model: Pick<ChatModel, 'id' | 'label' | 'maker'> | undefined): Maker | undefined {
  if (!model) return undefined;
  if (model.maker) return model.maker in LOGOS ? (model.maker as Maker) : undefined;
  const words = `${model.id} ${model.label}`;
  return WORDS.find(([, re]) => re.test(words))?.[0];
}

/** The mark of the company that made [model], or nothing when it is not known. */
export function ModelLogo({model, size = 16}: {model: Pick<ChatModel, 'id' | 'label' | 'maker'> | undefined; size?: number}) {
  const {theme: t} = useKit();
  const maker = modelMaker(model);
  if (!maker) return null;
  return <SvgXml xml={LOGOS[maker]} width={size} height={size} color={t.text} accessibilityLabel={maker} />;
}
