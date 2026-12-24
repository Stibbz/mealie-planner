// What stays when you leave a screen: its view and sorting (this visit), unfinished input (until you
// close the browser tab, also after a refresh) and the recipes you looked at last (this device).
// None of it is synced.
import { useState } from 'react';

const mem: Record<string, unknown> = {};
/** useState that survives leaving the screen. */
export function useKeep<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => (key in mem ? (mem[key] as T) : init));
  return [v, (x) => ((mem[key] = x), setV(x))];
}

const DRAFTS = 'foodplanner:drafts';
let drafts: Record<string, unknown> = {};
try {
  drafts = JSON.parse(sessionStorage.getItem(DRAFTS) ?? '{}') as typeof drafts;
} catch {
  /* no storage: this visit only */
}
export const draft = <T,>(key: string) => drafts[key] as T | undefined;
/** Remembers unfinished input; `undefined` forgets it. */
export function keepDraft(key: string, v: unknown) {
  if (v === undefined) {
    if (!(key in drafts)) return;
    delete drafts[key];
  } else drafts[key] = v;
  try {
    sessionStorage.setItem(DRAFTS, JSON.stringify(drafts));
  } catch {
    /* this visit only */
  }
}

const RECENT = 'foodplanner:recent';
let recent: string[] = [];
try {
  recent = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as string[];
} catch {
  /* none */
}
export const recents = () => recent;
export function sawRecipe(id: string) {
  if (recent[0] === id) return;
  recent = [id, ...recent.filter((x) => x !== id)].slice(0, 5);
  try {
    localStorage.setItem(RECENT, JSON.stringify(recent));
  } catch {
    /* this visit only */
  }
}

/** Logging out: the next person on this device starts clean. */
export function forgetAll() {
  Object.keys(mem).forEach((k) => delete mem[k]);
  drafts = {};
  recent = [];
  try {
    sessionStorage.removeItem(DRAFTS);
    localStorage.removeItem(RECENT);
  } catch {
    /* nothing stored */
  }
}
