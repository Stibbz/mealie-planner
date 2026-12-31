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

/** Pages that are open on a draft: how to change what they show. */
const pages: Record<string, (fn: (x: never) => unknown) => void> = {};
export function openDraft<T>(key: string, change: (fn: (x: T) => T) => void) {
  const mine = change as (typeof pages)[string];
  pages[key] = mine;
  return () => { if (pages[key] === mine) delete pages[key]; };
}
/** An undo can come after its page was closed: it changes the page when it is open, else the draft it left. */
export function changeDraft<T>(key: string, fn: (x: T) => T, start: T) {
  if (pages[key]) return pages[key](fn as (x: never) => unknown);
  const d = draft<T>(key);
  if (!d) return;
  const next = fn(d);
  keepDraft(key, JSON.stringify(next) === JSON.stringify(start) ? undefined : next);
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
