// Browser history for everything you can open: tabs, pages, recipes and products. Every step is a
// history entry that carries its own screen, so the phone's edge swipes and the browser's buttons go
// back and forward through them. The app only changes its state; `syncNav` turns that into history.
import { buildRoute, type Tab } from './route';
import type { Entry, MealKey } from './counter';

/** Pages open inside a tab. `day` belongs to the screen but is no step of its own. */
export interface Pages {
  day?: string;
  /** The Weekplanner shows next week; like `day` no step of its own. */
  next?: boolean;
  /** You came from the day filter in Suggesties to fill in your day: the bar has a button back. */
  sug?: boolean;
  goal?: boolean;
  /** The page of one meal; adding to it and opening an item lie on top of it. */
  meal?: MealKey;
  /** Which list the add page shows; like `day` no step of its own. */
  list?: 'prod' | 'rec';
  saving?: MealKey;
  adding?: MealKey;
  composing?: string;
  /** The own recipe being changed on the compose page. */
  recipe?: string;
  editing?: { meal: MealKey; e: Entry };
  pick?: number;
  food?: number;
}
export interface Nav {
  tab: Tab;
  open: string | null;
  /** The screen a recipe was opened from, when that is not Suggesties. */
  origin: Tab | null;
  waardes: boolean;
  settings: boolean;
  planFor: { id: string; src?: number; from?: string; move?: { iso: string; recipeId: string; entryId: number } } | null;
  pg: Pages;
}

const navOf = (s: Nav): Nav => ({ tab: s.tab, open: s.tab === 'suggesties' ? s.open : null, origin: s.tab === 'suggesties' && s.open ? s.origin : null, waardes: s.waardes, settings: s.settings, planFor: s.planFor, pg: s.pg });
const keyOf = ({ pg, ...n }: Nav) => JSON.stringify([n.tab, n.open, n.waardes, n.settings, n.planFor, pg.goal, pg.meal, pg.saving, pg.adding, pg.composing, pg.recipe, pg.editing && [pg.editing.meal, pg.editing.e.id], pg.pick, pg.food]);
const pane = () => document.querySelector<HTMLElement>('.content');

const stack: Record<number, { key: string; tab: Tab }> = {};
const scrolls: Record<number, number> = {};
let at: number | null = null;
/** True while our own history.go() is under way: its popstate only confirms what is already shown. */
let going = false;
let instant = false;
/** The phone already drew this step under your finger, so the page must not slide in once more. */
export const navInstant = () => instant;

/** Call after every state change. Opening something adds a step; closing it goes back to the step it came from. */
export function syncNav(state: Nav) {
  if (going) return;
  const nav = navOf(state);
  const key = keyOf(nav);
  const path = buildRoute({ tab: nav.tab, id: nav.open });
  if (at === null) {
    at = (window.history.state as { i?: number } | null)?.i ?? 0;
    stack[at] = { key, tab: nav.tab };
    return window.history.replaceState({ i: at, nav }, '', path);
  }
  if (stack[at]?.key === key) return window.history.replaceState({ i: at, nav }, '', path);
  for (let i = at - 1; stack[i]?.tab === nav.tab && stack[at]?.tab === nav.tab; i--) {
    if (stack[i].key !== key) continue;
    going = true;
    const n = i - at;
    at = i;
    return window.history.go(n);
  }
  at++;
  stack[at] = { key, tab: nav.tab };
  for (let i = at + 1; stack[i]; i++) delete stack[i];
  window.history.pushState({ i: at, nav }, '', path);
}

/** Back to the screen you came from, if the step before this one is on that screen. */
export function backTo(tab: Tab) {
  if (at === null || stack[at - 1]?.tab !== tab) return false;
  window.history.back();
  return true;
}

/** Steps taken outside the app: edge swipes, the browser's buttons. */
export function listenNav(current: () => Nav, show: (n: Nav) => void) {
  const onPop = (e: PopStateEvent) => {
    const st = e.state as { i: number; nav: Nav } | null;
    if (going) {
      going = false;
      return syncNav(current()); // what changed meanwhile, and the latest day
    }
    if (!st?.nav) return;
    const tab = current().tab;
    at = st.i;
    stack[at] = { key: keyOf(st.nav), tab: st.nav.tab };
    instant = !!(e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition;
    window.setTimeout(() => (instant = false), 150);
    const top = scrolls[at] ?? 0;
    show(st.nav);
    // Pages within a tab restore their own scroll; another tab is drawn from scratch.
    if (tab !== st.nav.tab) requestAnimationFrame(() => requestAnimationFrame(() => pane()?.scrollTo({ top })));
  };
  const onScroll = (e: Event) => {
    if (at !== null && e.target === pane()) scrolls[at] = pane()!.scrollTop;
  };
  window.addEventListener('popstate', onPop);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => {
    window.removeEventListener('popstate', onPop);
    document.removeEventListener('scroll', onScroll, { capture: true });
  };
}
