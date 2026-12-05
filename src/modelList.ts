import {useEffect, useState} from 'react';

import type {ChatModel} from './types';

/**
 * THE MODEL LIST, ONE FOR EVERY APP (Joe, 2026-12-05: "move the model list to the chatkit
 * package so every app gets the update"). The models live in the LLM gateway's list
 * (`~/projects/gateway`, `GET /models`): Claude on the plan, Codex on the ChatGPT plan,
 * Gemini through Antigravity on the Google plan, the local servers and the roles. A model
 * added there shows in every app's picker; nothing here or in an app names one.
 *
 * `useModelList(gatewayUrl)` reads it once for the whole app and again every few minutes,
 * and hands back ChatModels under the headings below, in this order. An app that cannot
 * run a kind of model (a CLI it does not have) leaves it out with `include`.
 */

/** A row of the gateway's `GET /models`, as it sends it. */
export type GatewayModel = {
  id: string;
  label?: string;
  short?: string;
  provider?: string;
  group?: string;
  kind?: 'openai' | 'cli';
  tools?: boolean;
  context?: number;
  max_output?: number;
  /** Why it cannot be used now: its machine is not serving it (the gateway's serving.py). */
  unavailable?: string;
  /** Where it runs, as a person names it ("chonky · GPU 0"). */
  machine?: string;
};

/** Headings people read, by the gateway's provider, in the order the picker shows them. */
export const PROVIDER_GROUPS: [provider: string, heading: string][] = [
  ['claude', 'Claude · Anthropic plan'],
  ['codex', 'Codex · ChatGPT plan'],
  ['antigravity', 'Gemini · Google plan'],
  ['local', 'Local servers'],
  ['role', 'Roles'],
];

const REFRESH_MS = 5 * 60 * 1000;
const cache = new Map<string, {at: number; rows: GatewayModel[]; waiting?: Promise<GatewayModel[]>}>();
const listeners = new Map<string, Set<(rows: GatewayModel[]) => void>>();

async function fetchRows(base: string): Promise<GatewayModel[]> {
  const r = await fetch(`${base}/models`);
  if (!r.ok) throw new Error(`The gateway answered ${r.status}`);
  return ((await r.json()).models ?? []) as GatewayModel[];
}

/** The gateway's rows: from the shared copy when it is fresh, else fetched (once at a time). */
export function loadModelRows(gatewayUrl: string, force = false): Promise<GatewayModel[]> {
  const base = gatewayUrl.replace(/\/+$/, '');
  const hit = cache.get(base);
  if (hit && !force && Date.now() - hit.at < REFRESH_MS) return Promise.resolve(hit.rows);
  if (hit?.waiting) return hit.waiting;
  const waiting = fetchRows(base)
    .then(rows => {
      cache.set(base, {at: Date.now(), rows});
      listeners.get(base)?.forEach(l => l(rows));
      return rows;
    })
    .catch(e => {
      // Keep what was there; the next read tries again.
      cache.set(base, {at: hit?.at ?? 0, rows: hit?.rows ?? []});
      throw e;
    });
  cache.set(base, {at: hit?.at ?? 0, rows: hit?.rows ?? [], waiting});
  return waiting;
}

/** The gateway's rows as the picker's models: headings and order from PROVIDER_GROUPS. */
export function modelsFromRows(rows: GatewayModel[], include?: (row: GatewayModel) => boolean): ChatModel[] {
  const order = new Map(PROVIDER_GROUPS.map(([p], i) => [p, i]));
  const heading = new Map(PROVIDER_GROUPS);
  return rows
    .filter(r => r.id && (!include || include(r)))
    .map((r, i) => ({r, i}))
    .sort((a, b) => (order.get(a.r.provider ?? '') ?? 99) - (order.get(b.r.provider ?? '') ?? 99) || a.i - b.i)
    .map(({r}) => ({
      id: r.id,
      label: r.label || r.id,
      short: r.short || undefined,
      group: heading.get(r.provider ?? '') ?? r.group ?? undefined,
      // Greyed out with the reason in the picker, never hidden: the machine may be in
      // another mode, and the row says so.
      unavailable: r.unavailable || undefined,
    }));
}

/**
 * Every model the gateway lists, for a picker; [] until it answers (or with no gateway).
 * `include` leaves out what this app cannot run.
 */
export function useModelList(gatewayUrl: string | null | undefined, include?: (row: GatewayModel) => boolean): ChatModel[] {
  const base = (gatewayUrl ?? '').replace(/\/+$/, '');
  const [rows, setRows] = useState<GatewayModel[]>(() => cache.get(base)?.rows ?? []);
  useEffect(() => {
    if (!base) {
      setRows([]);
      return;
    }
    const set = listeners.get(base) ?? new Set();
    listeners.set(base, set);
    set.add(setRows);
    loadModelRows(base).then(setRows).catch(() => {});
    const timer = setInterval(() => loadModelRows(base).catch(() => {}), REFRESH_MS);
    return () => {
      set.delete(setRows);
      clearInterval(timer);
    };
  }, [base]);
  return modelsFromRows(rows, include);
}
