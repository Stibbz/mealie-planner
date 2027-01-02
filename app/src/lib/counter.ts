// Caloriënteller: a day planned with recipes and loose products. Planning counts
// as eating. Data lives on the app's server (/api/counter), per Mealie user, so
// phone and desktop share it. This module is a small external store; screens
// read it with useCounter() and change it with the functions below.
import { useSyncExternalStore } from 'react';
import type { Recipe } from './model';
import { inTime } from './intime';
import { createOutbox, type Op } from './outbox';
import { unitGrams } from './units';
import { planStart } from './plan';
import { sameVariant } from './variantkey';

export type MealKey = 'ontbijt' | 'lunch' | 'diner' | 'snack';
export const MEAL_LIST: { k: MealKey; label: string; tags: string[] }[] = [
  { k: 'ontbijt', label: 'Ontbijt', tags: ['ontbijt', 'brunch'] },
  { k: 'lunch', label: 'Lunch', tags: ['lunch', 'soep', 'salade'] },
  { k: 'diner', label: 'Diner', tags: ['hoofdgerecht', 'diner'] },
  { k: 'snack', label: 'Tussendoortjes', tags: ['tussendoortje', 'snack', 'dessert'] },
];

export interface Entry {
  id: string;
  pos?: number;
  rid?: string; // a recipe…
  made?: number; // portions the amounts are for
  eaten?: number; // portions eaten
  amounts?: Record<string, number>; // ingredient key -> amount in recipe units
  out?: string[]; // ingredients left out of the recipe, this time only
  k?: string; // …or a loose product
  label?: string;
  grams?: number;
  variants: Record<string, string>; // ingredient key -> variant key
  fromWeek?: boolean;
}
export type DayPlan = Record<MealKey, Entry[]>;
export interface Targets {
  kcal: number;
  c: number;
  p: number;
  f: number;
}
export interface Variant {
  key: string;
  source: 'manual' | 'ah' | 'nevo' | 'yazio' | 'none';
  name: string;
  brand: string | null;
  unit: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  fav: boolean;
  approved: boolean;
  edited?: boolean;
  /** You said it belongs to the ingredient it is filed under. */
  fits?: boolean;
  gtin?: string | null;
  /** What one serving weighs (ah.nl's Portiegrootte, or what you filled in). Null: not known, 0: AH has none. */
  serving?: number | null;
  more?: { sugar: number | null; fiber: number | null; satfat: number | null; unsatfat: number | null };
  food?: string;
  /** Removed in Voedingswaardes; only meals that have it still show it. */
  gone?: boolean;
}
export interface IngInfo {
  food: { id: number; name: string } | null;
  piece: number | null;
  variants: Variant[];
  /** Removed products that a meal still has. */
  gone?: Variant[];
}
export interface M {
  kcal: number;
  p: number;
  c: number;
  f: number;
}

export interface Before { rid?: string; k?: string; label?: string; first: string }
interface CState {
  available: boolean; // the server has counter storage
  products: boolean; // the server has the nutrition database
  loaded: boolean;
  error: boolean;
  /** Changes that could not be sent yet; they wait on this device. */
  unsent: number;
  targets: Targets;
  days: Record<string, DayPlan>;
  weekRid: Record<string, string>;
  /** Earlier weeks you opened, by their Monday. */
  weeks: Record<string, 'load' | 'ok' | 'fail'>;
  /** The first day anything was filled in. */
  since: string | null;
  lastUse: Record<string, { amounts: Record<string, number>; made: number; eaten: number }>;
  lastVariant: Record<string, string>;
  lastGrams: Record<string, number>;
  /** What you had at each meal, most recent first; `first` is the first day you had it there. */
  before: Partial<Record<MealKey, Before[]>>;
  info: Record<string, IngInfo>;
  own: OwnRecipe[];
}

/** A recipe you composed in the Caloriënteller: ingredients with grams, saved for reuse. */
export interface OwnRecipe {
  id: string;
  name: string;
  made: number;
  meal: MealKey | null;
  ings: { k: string; label: string; q: number }[];
  /** Removed, or replaced by a changed version: only still there for the meals it is in. */
  gone?: boolean;
}
export const OWN_TAG = 'Eigen recept';

export const DEFAULT_TARGETS: Targets = { kcal: 2000, c: 225, p: 125, f: 67 };

let state: CState = {
  available: true,
  products: true,
  loaded: false,
  error: false,
  unsent: 0,
  targets: DEFAULT_TARGETS,
  days: {},
  weekRid: {},
  weeks: {},
  since: null,
  lastUse: {},
  lastVariant: {},
  lastGrams: {},
  before: {},
  info: {},
  own: [],
};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const set = (p: Partial<CState> | ((s: CState) => Partial<CState>)) => {
  state = { ...state, ...(typeof p === 'function' ? p(state) : p) };
  keepCopy();
  emit();
};
export const getCounter = () => state;
export function useCounter() {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  );
}

// ---------- binding to the app ----------

let token = '';
let recipes = new Map<string, Recipe>();
let onFail: (what: string) => void = () => undefined;
export function bindCounter(t: string, user: string, byId: Map<string, Recipe>, fail: (what: string) => void) {
  if (t !== token) {
    token = t;
    state = { ...state, loaded: false, error: false, targets: DEFAULT_TARGETS, days: {}, weekRid: {}, weeks: {}, since: null, lastUse: {}, lastVariant: {}, lastGrams: {}, before: {}, info: {}, own: [] };
    loadedRange = '';
    hasCopy = false;
  }
  // Called while rendering, so nothing may be announced here.
  quiet = true;
  owner = t ? user : '';
  outbox.open(owner);
  quiet = false;
  recipes = byId;
  onFail = fail;
}
export const currentToken = () => token;
/** Products changed in Voedingswaardes: read them again when next needed. */
export const forgetFood = () => set({ info: {} });
const ownCache = new Map<OwnRecipe, Recipe>();
/** An own recipe in the shape of a Mealie recipe, so every screen can use it the same way. */
export function ownAsRecipe(o: OwnRecipe): Recipe {
  let r = ownCache.get(o);
  if (!r) {
    const ml = MEAL_LIST.find((x) => x.k === o.meal);
    r = {
      id: o.id, slug: '', t: o.name, image: false, min: null, srv: o.made, tags: [...(ml ? [ml.label] : []), OWN_TAG],
      ings: o.ings.map((i) => ({ k: i.k, label: i.label, q: i.q, unit: 'g', unitPlural: 'g', note: '', opt: false })), steps: [], stamp: '',
    };
    ownCache.set(o, r);
  }
  return r;
}
export const ownRecipes = () => state.own.filter((o) => !o.gone).map(ownAsRecipe);
/** Every recipe the Caloriënteller offers: your own and Mealie's. */
export const counterRecipes = (mealie: Recipe[]) => [...ownRecipes(), ...mealie];
export const recipeOf = (id: string | undefined) => {
  if (!id) return undefined;
  const o = state.own.find((x) => x.id === id);
  return o ? ownAsRecipe(o) : recipes.get(id);
};
export const isOwn = (r: Recipe) => r.id.startsWith('own-');
export function setAvailability(available: boolean, products: boolean) {
  if (state.available !== available || state.products !== products) set({ available, products });
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  let j: unknown;
  try {
    [r, j] = await inTime(async (signal) => {
      const res = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal,
      });
      return [res, await res.json().catch(() => null)] as const;
    });
  } catch {
    throw new ApiError(0, 'unreachable');
  }
  // Something else answered (a login page, a hotspot): nothing was saved.
  if (r.ok && j === null) throw new ApiError(0, 'no answer from the app');
  if (!r.ok) throw new ApiError(r.status, (j as { error?: string } | null)?.error ?? `HTTP ${r.status}`);
  return j as T;
}

// ---------- sending ----------

let quiet = false;
let store: Storage | undefined;
try {
  store = window.localStorage;
} catch {
  /* blocked: changes wait in memory only */
}
const outbox = createOutbox({
  store: store ?? { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  send: (op) => api(op.method, op.path, op.body),
  refused: (op) => {
    onFail(op.fail);
    // Show what the server does have.
    void reloadCounter();
  },
  changed: (unsent) => {
    if (state.unsent === unsent) return;
    if (quiet) state = { ...state, unsent };
    else set({ unsent });
  },
});
/** Every change that must not get lost goes through here. */
function queue(op: Op) {
  outbox.add(op);
  send();
}
function send() {
  const before = state.unsent;
  void outbox.flush().then((ok) => {
    if (!ok && !before) onFail('Geen verbinding. Je wijziging is bewaard en wordt later verstuurd');
  });
}
/** Sends what is still waiting, and loads the days again if that failed before. False when something still waits. */
export async function resendCounter(): Promise<boolean> {
  if (!token) return true;
  const ok = await outbox.flush();
  if (ok && state.error && range) await loadCounter(range[0], range[1], true);
  if (ok && aside && state.weeks[aside] === 'fail') await loadWeek(aside, true);
  return ok;
}
/** What changed on another device since. */
export async function reloadCounter() {
  if (token && range) await loadCounter(range[0], range[1], true);
  if (token && aside) await loadWeek(aside, true);
}
/** Logging out: nothing of the Caloriënteller stays on this device, also not what could not be sent. */
export function forgetCounter() {
  outbox.clear();
  clearTimeout(copyTimer);
  hasCopy = false;
  try {
    store?.removeItem(COPY + owner);
  } catch {
    /* nothing stored */
  }
}

// ---------- the last answer, for opening without a connection ----------

const COPY = 'foodplanner:day:';
const COPIED = ['targets', 'days', 'weekRid', 'lastUse', 'lastVariant', 'lastGrams', 'before', 'info', 'own'] as const;
type Copy = Pick<CState, (typeof COPIED)[number]>;
let owner = '';
/** What is on screen came from the server (or from the copy of it), so it is worth keeping. */
let hasCopy = false;
let copyTimer: ReturnType<typeof setTimeout> | undefined;
function keepCopy() {
  if (!hasCopy || !owner) return;
  clearTimeout(copyTimer);
  const who = owner;
  copyTimer = setTimeout(() => {
    if (who !== owner || !hasCopy || !range) return;
    const [from, to] = range;
    const copy = Object.fromEntries(COPIED.map((k) => [k, state[k]])) as Copy;
    copy.days = Object.fromEntries(Object.entries(state.days).filter(([d]) => d >= from && d <= to));
    try {
      store?.setItem(COPY + who, JSON.stringify(copy));
    } catch {
      /* no room or private mode: then it only opens with a connection */
    }
  }, 400);
}
function readCopy(): Partial<Copy> {
  try {
    return (JSON.parse(store?.getItem(COPY + owner) ?? 'null') as Copy | null) ?? {};
  } catch {
    return {};
  }
}
export const hasUnsent = () => outbox.pending().length > 0;

type Loaded = Pick<CState, 'days' | 'weekRid' | 'targets'>;
/** Puts changes that are still on their way over what the server answered. */
function withPending(s: Loaded, ops: Op[]): Loaded {
  const days = { ...s.days };
  const weekRid = { ...s.weekRid };
  let { targets } = s;
  const without = (id: string) => {
    for (const [iso, d] of Object.entries(days))
      for (const m of MEAL_LIST) if (d[m.k].some((x) => x.id === id)) days[iso] = { ...days[iso], [m.k]: d[m.k].filter((x) => x.id !== id) };
  };
  for (const op of ops) {
    if (op.key.startsWith('entry:')) {
      without(op.key.slice(6));
      if (op.method === 'DELETE') continue;
      const { day, meal, remember: _, ...e } = op.body as unknown as Entry & { day: string; meal: MealKey; remember: boolean };
      const d = days[day] ?? emptyDay();
      days[day] = { ...d, [meal]: [...d[meal], e].sort((x, y) => (x.pos ?? 0) - (y.pos ?? 0)) };
    } else if (op.key.startsWith('day:')) weekRid[op.key.slice(4)] = String(op.body?.weekRid ?? '');
    else if (op.key === 'targets') targets = op.body as unknown as Targets;
  }
  return { days, weekRid, targets };
}

// ---------- days ----------

export const emptyDay = (): DayPlan => ({ ontbijt: [], lunch: [], diner: [], snack: [] });
export const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayIso = () => isoOf(new Date());
/** Monday to Sunday of the week that holds today. */
export function thisWeek(now = new Date()): Date[] {
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i));
}

/** The days the Caloriënteller loads: a week, and the day before it for "Zelfde als gisteren" on Monday. */
export function counterRange(at = new Date()): [string, string] {
  const w = thisWeek(at);
  return [isoOf(new Date(w[0].getFullYear(), w[0].getMonth(), w[0].getDate() - 1)), isoOf(w[6])];
}

let loadedRange = '';
let range: [string, string] | null = null;
/** The last earlier week that was opened, by its Monday; it goes along when the days are fetched again. */
let aside: string | null = null;
/** Asks the server for these days. The answer comes as a change to the state, for when it is still wanted. */
async function askDays(from: string, to: string): Promise<(s: CState) => Partial<CState>> {
  await outbox.flush();
  const sending = outbox.pending();
  // What is sent while the server answers may or may not be in that answer.
  const late = () => [...sending, ...outbox.pending().filter((o) => !sending.includes(o))];
  const r = await api<{
    targets: Targets | null;
    entries: (Entry & { day: string; meal: MealKey })[];
    weekRid: Record<string, string>;
    lastUse: CState['lastUse'];
    lastVariant: Record<string, string>;
    lastGrams: Record<string, number>;
    before?: CState['before'];
    recipes?: OwnRecipe[];
    since?: string | null;
  }>('GET', `/api/counter?from=${from}&to=${to}`);
  const days: Record<string, DayPlan> = {};
  // Every day in the range, or one that was emptied elsewhere would keep what it had here.
  for (const d = new Date(`${from}T12:00`); isoOf(d) <= to; d.setDate(d.getDate() + 1)) days[isoOf(d)] = emptyDay();
  for (const e of r.entries) {
    const { day, meal, ...rest } = e;
    (days[day] ??= emptyDay())[meal].push(rest);
  }
  return (s) => ({
    ...withPending({ targets: r.targets ?? DEFAULT_TARGETS, days: { ...s.days, ...days }, weekRid: { ...s.weekRid, ...r.weekRid } }, late()),
    lastUse: r.lastUse,
    lastVariant: r.lastVariant,
    lastGrams: r.lastGrams,
    before: r.before ?? {},
    own: r.recipes ?? s.own,
    since: r.since ?? null,
  });
}
export async function loadCounter(from: string, to: string, force = false) {
  if (!token) return;
  const key = `${token}|${from}|${to}`;
  if (!force && key === loadedRange) return;
  loadedRange = key;
  range = [from, to];
  const t = token;
  const at = Date.now();
  try {
    const answer = await askDays(from, to);
    if (t !== token) return;
    hasCopy = true;
    daysAt = at;
    set((s) => ({ loaded: true, error: false, available: true, ...answer(s) }));
  } catch (e) {
    if (t !== token) return;
    loadedRange = '';
    const copy = hasCopy ? {} : readCopy();
    if (copy.days) hasCopy = true;
    set((s) => ({ ...copy, info: { ...copy.info, ...s.info }, ...withPending({ ...s, ...copy }, outbox.pending()), loaded: true, error: true, available: !(e instanceof ApiError && e.status === 503) }));
  }
}
/** An earlier week. It needs a connection; only the current week is kept on the device. */
export async function loadWeek(monday: string, force = false) {
  if (!token) return;
  aside = monday;
  const had = state.weeks[monday];
  if (!force && (had === 'ok' || had === 'load')) return;
  const mark = (x: 'load' | 'ok' | 'fail') => (s: CState) => ({ weeks: { ...s.weeks, [monday]: x } });
  if (had !== 'ok') set(mark('load'));
  const t = token;
  try {
    const answer = await askDays(...counterRange(new Date(`${monday}T12:00`)));
    if (t === token) set((s) => ({ ...answer(s), ...mark('ok')(s) }));
  } catch {
    if (t === token && had !== 'ok') set(mark('fail'));
  }
}

// ---------- products per ingredient ----------

const pending = new Set<string>();
/** Fetches the products of every ingredient that is not known yet. */
export async function ensureInfo(items: { k: string; label: string }[]) {
  if (!token || !state.products) return;
  const todo = items.filter((i) => !state.info[i.k] && !pending.has(i.k));
  if (!todo.length) return;
  const uniq = [...new Map(todo.map((i) => [i.k, i])).values()];
  uniq.forEach((i) => pending.add(i.k));
  try {
    // The server answers 300 at a time.
    const parts = Array.from({ length: Math.ceil(uniq.length / 250) }, (_, i) => uniq.slice(i * 250, (i + 1) * 250));
    const r = await Promise.all(parts.map((items) => api<Record<string, IngInfo>>('POST', '/api/counter/variants', { items })));
    set((s) => ({ info: Object.assign({ ...s.info }, ...r) }));
  } catch (e) {
    if (e instanceof ApiError && e.status === 503) set({ products: false });
  } finally {
    uniq.forEach((i) => pending.delete(i.k));
  }
}
/** Products of a recipe's ingredients, for the screens that show its macros. */
export const ensureRecipe = (r: Recipe | undefined) => r && ensureInfo(r.ings.map((i) => ({ k: i.k, label: i.label })));
export const forgetInfo = (k: string) => set((s) => {
  const info = { ...s.info };
  delete info[k];
  return { info };
});

export const variants = (k: string): Variant[] => state.info[k]?.variants ?? [];
const RANK: Record<string, number> = { manual: 0, ah: 1, nevo: 2, yazio: 3, none: 4 };
const none = (k: string): Variant => ({ key: '', source: 'none', name: k, brand: null, unit: 'g', kcal: 0, p: 0, c: 0, f: 0, fav: false, approved: false });

/** Default product: last picked for this ingredient in any recipe, then your preference, then the best validated source. */
export function pickVariant(k: string, chosen?: string): Variant {
  const vs = variants(k);
  const is = (key?: string, l = vs) => l.find((v) => v.key === key) ?? (key ? l.find((v) => sameVariant(v.key, key)) : undefined);
  // A product that was removed still counts where it was picked, and nowhere else.
  const picked = is(chosen) ?? is(chosen, state.info[k]?.gone ?? []);
  if (picked) return picked;
  if (!vs.length) return none(k);
  return (
    is(state.lastVariant[k]) ??
    vs.find((v) => v.fav) ??
    [...vs].sort((a, b) => Number(b.approved) - Number(a.approved) || RANK[a.source] - RANK[b.source])[0]
  );
}
/** No product with values: it counts as 0, so every total it is in is too low. False while its products still load. */
export const noValues = (k: string, chosen?: string) => !!state.info[k] && pickVariant(k, chosen).source === 'none';
/** The ingredients of a recipe that are in this meal: all but the ones you took out. */
export const ingsOf = (e: Entry) => recipeOf(e.rid)?.ings.filter((i) => !e.out?.includes(i.k)) ?? [];
/** Every product and ingredient in these entries. */
export const itemsOf = (es: Entry[]) => es.flatMap((e) => (e.k ? [{ k: e.k, label: e.label ?? e.k }] : ingsOf(e).map((i) => ({ k: i.k, label: i.label }))));
/** The things in this entry that count as 0 for want of values. Pinches in a recipe (under 5 g) don't matter. */
export function unvalued(e: Entry): string[] {
  if (e.k) return noValues(e.k, e.variants[e.k]) ? [e.label ?? e.k] : [];
  const r = recipeOf(e.rid);
  // A recipe that is gone from Mealie counts nothing at all any more.
  if (!r) return recipes.size ? [e.rid ?? ''] : [];
  const share = (e.eaten ?? 1) / (e.made || r.srv || 1);
  return ingsOf(e).filter((i) => noValues(i.k, e.variants[i.k]) && gramsOf(i.k, i.unit, e.amounts?.[i.k] ?? i.q ?? 0, e.variants[i.k]) * share >= 5).map((i) => i.label);
}
export function pickReason(k: string): 'laatst' | 'voorkeur' | 'beste' {
  const vs = variants(k);
  if (vs.some((v) => v.key === state.lastVariant[k])) return 'laatst';
  return vs.some((v) => v.fav) ? 'voorkeur' : 'beste';
}
/** The ingredient whose products belong to this food, if one is loaded. */
export const ingOfFood = (foodId: number) => Object.keys(state.info).find((k) => state.info[k].food?.id === foodId);

const SRC: Record<string, string> = { manual: 'Etiket', ah: 'AH', nevo: 'NEVO', yazio: 'Yazio' };
export const vLabel = (v: Variant) =>
  v.source === 'none'
    ? 'Nog geen product'
    : v.brand && v.brand !== 'Eigen'
      ? v.name.toLowerCase().startsWith(v.brand.toLowerCase())
        ? v.name
        : `${v.brand} · ${v.name}`
      : v.name || SRC[v.source] || v.source;

// ---------- amounts ----------

// Grams per recipe unit (lib/units.ts). Pieces use the standard portion of the product, or what this food
// weighs apiece; anything unknown counts as 100 g, which the entry page shows.
const PIECE_DEFAULT = 100;
const PIECE = new Set(['', 'stuk', 'stuks', 'st', 'piece', 'pieces']);
export function gramsPer(k: string, unit: string, vkey?: string): number {
  const own = unitGrams(unit);
  if (own != null) return own;
  const serving = PIECE.has(unit.trim().toLowerCase().replace(/\.$/, '')) && servingFor(k, pickVariant(k, vkey));
  return serving || state.info[k]?.piece || PIECE_DEFAULT;
}
export const isWeightUnit = (unit: string) => unitGrams(unit) != null;
export const gramsOf = (k: string, unit: string, q: number, vkey?: string) => q * gramsPer(k, unit, vkey);

/** The most the server takes for one amount, in grams. */
export const MAX_G = 10000;

export const ZERO: M = { kcal: 0, p: 0, c: 0, f: 0 };
export const add = (a: M, b: M): M => ({ kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, f: a.f + b.f });
const of = (k: string, grams: number, vkey?: string): M => {
  const v = pickVariant(k, vkey);
  const x = grams / 100;
  return { kcal: v.kcal * x, p: v.p * x, c: v.c * x, f: v.f * x };
};
export function entryMacros(e: Entry): M {
  if (e.k) return of(e.k, e.grams ?? 0, e.variants[e.k]);
  const r = recipeOf(e.rid);
  if (!r) return ZERO;
  const share = (e.eaten ?? 1) / (e.made || r.srv || 1);
  return ingsOf(e).reduce((m, i) => add(m, of(i.k, gramsOf(i.k, i.unit, e.amounts?.[i.k] ?? i.q ?? 0, e.variants[i.k]) * share, e.variants[i.k])), ZERO);
}
export const mealMacros = (es: Entry[]) => es.reduce((m, e) => add(m, entryMacros(e)), ZERO);
export const dayMacros = (d: DayPlan) => MEAL_LIST.reduce((m, x) => add(m, mealMacros(d[x.k])), ZERO);
/** The products of this recipe are not all known yet. */
export const macrosLoading = (r: Recipe) => r.ings.some((i) => !state.info[i.k]);
/** One portion misses the values of something that matters (pinches under 5 g don't), so its macros are too low. */
export const macrosPartial = (r: Recipe) => r.ings.some((i) => noValues(i.k) && gramsOf(i.k, i.unit, i.q ?? 0) / (r.srv || 1) >= 5);
/** One portion of a recipe as written, with the default products. */
export function recipeMacros(r: Recipe): { m: M; known: number; total: number } {
  const srv = r.srv || 1;
  let m = ZERO;
  let known = 0;
  for (const i of r.ings) {
    const v = pickVariant(i.k);
    if (v.source !== 'none') known++;
    m = add(m, of(i.k, gramsOf(i.k, i.unit, i.q ?? 0) / srv));
  }
  return { m, known, total: r.ings.length };
}

let eid = 0;
export const newId = () => `e${Date.now().toString(36)}${(++eid).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A recipe as you made it last time, or as written. Always one portion: who eats more says so. */
export function recipeEntry(r: Recipe, fromWeek = false): Entry {
  const last = state.lastUse[r.id];
  const amounts = { ...Object.fromEntries(r.ings.map((i) => [i.k, i.q ?? 0])), ...(last?.amounts ?? {}) };
  return {
    id: newId(),
    rid: r.id,
    made: last?.made ?? r.srv ?? 1,
    eaten: 1,
    amounts,
    variants: Object.fromEntries(r.ings.map((i) => [i.k, pickVariant(i.k).key]).filter(([, v]) => v)),
    fromWeek,
  };
}
/** A loose product with the grams you used last for it, else one serving. `key`: the product, when one was picked. */
export function foodEntry(k: string, label: string, key?: string | null): Entry {
  const v = pickVariant(k, key ?? undefined).key;
  const serving = servingOf(v);
  const last = state.lastGrams[k];
  // 100 g is what was filled in while servings were missing, so it says nothing about how much you eat.
  const known = last != null && !(last === 100 && serving) && !fresh.has(v) && (!key || state.lastVariant[k] === key);
  return { id: newId(), k, label, grams: (known ? last : serving) ?? last ?? state.info[k]?.piece ?? 100, variants: v ? { [k]: v } : {} };
}

// ---------- changes ----------

const sendEntry = (day: string, meal: MealKey, e: Entry, remember: boolean) =>
  queue({ key: `entry:${e.id}`, method: 'PUT', path: '/api/counter/entry', body: { ...e, day, meal, remember }, fail: 'De Caloriënteller kon dit niet opslaan' });

/** Saves an entry. Unless told otherwise it also becomes the default for next time. */
export function putEntry(day: string, meal: MealKey, e: Entry, remember = true) {
  if (remember) Object.values(e.variants).forEach((v) => fresh.delete(v));
  set((s) => {
    const d = s.days[day] ?? emptyDay();
    const exists = d[meal].some((x) => x.id === e.id);
    const pos = e.pos ?? (exists ? 0 : Math.max(0, ...d[meal].map((x) => x.pos ?? 0)) + 1);
    const next = { ...e, pos };
    const list = exists ? d[meal].map((x) => (x.id === e.id ? next : x)) : [...d[meal], next].sort((x, y) => (x.pos ?? 0) - (y.pos ?? 0));
    // Drop the entry from another meal or day it moved out of.
    const days = { ...s.days };
    for (const [iso, dp] of Object.entries(days))
      for (const ml of MEAL_LIST)
        if ((iso !== day || ml.k !== meal) && dp[ml.k].some((x) => x.id === e.id)) days[iso] = { ...dp, [ml.k]: dp[ml.k].filter((x) => x.id !== e.id) };
    days[day] = { ...(days[day] ?? d), [meal]: list };
    if (!remember) return { days };
    // A removed product stays in this meal, but is no pick for the next one.
    const picks = Object.entries(e.variants).filter(([k, v]) => !s.info[k]?.gone?.some((x) => x.key === v));
    const lastVariant = { ...s.lastVariant, ...Object.fromEntries(picks) };
    const lastUse = e.rid ? { ...s.lastUse, [e.rid]: { amounts: { ...e.amounts }, made: e.made ?? 1, eaten: e.eaten ?? 1 } } : s.lastUse;
    const lastGrams = e.k ? { ...s.lastGrams, [e.k]: e.grams ?? 100 } : s.lastGrams;
    return { days, lastVariant, lastUse, lastGrams };
  });
  sendEntry(day, meal, { ...e, pos: e.pos ?? state.days[day]?.[meal].find((x) => x.id === e.id)?.pos }, remember);
}
export function dropEntry(day: string, meal: MealKey, id: string) {
  set((s) => {
    const d = s.days[day] ?? emptyDay();
    return { days: { ...s.days, [day]: { ...d, [meal]: d[meal].filter((x) => x.id !== id) } } };
  });
  queue({ key: `entry:${id}`, method: 'DELETE', path: `/api/counter/entry/${id}`, fail: 'De Caloriënteller kon dit niet weghalen' });
}

let targetTimer: number | undefined;
export function setTargets(t: Targets) {
  set({ targets: t });
  // Kept at once, so closing the app right after loses nothing; sent when the slider rests.
  outbox.add({ key: 'targets', method: 'PUT', path: '/api/counter/targets', body: { ...t }, fail: 'Je dagdoel kon niet worden opgeslagen' });
  window.clearTimeout(targetTimer);
  targetTimer = window.setTimeout(send, 600);
}

/** When the days and the week plan on this device were asked for. */
let daysAt = 0;
let planAt = 0;
const PLAN_BEHIND_MS = 5000;
export const planAsked = (at: number) => void (planAt = at);

/**
 * The daily planner follows the Weekplanner: the dinner planned there shows up here, never the other way
 * round. Only for the days the plan is known for, and only once the day itself is loaded.
 */
export function syncWeek(day: string, rid: string | undefined) {
  if (!state.loaded || state.error || !state.days[day] || day < planStart(isoOf(thisWeek()[0]), todayIso())) return;
  // The day is newer than the plan: another device may have changed both, so this plan says nothing until it is fetched again.
  if (daysAt - planAt > PLAN_BEHIND_MS) return;
  // A recipe this device does not know (still loading, or new in Mealie) is no reason to take the dinner out.
  if (rid && !recipes.has(rid)) return;
  const want = rid ?? '';
  if ((state.weekRid[day] ?? '') === want) return;
  const d = state.days[day] ?? emptyDay();
  const gone = d.diner.filter((e) => e.fromWeek);
  // Tidying a day that has passed out of the plan does not undo what you ate; giving the recipe another day does (`movedAway`).
  if (want || day >= todayIso()) gone.forEach((e) => dropEntry(day, 'diner', e.id));
  // The same id on every device, so two of them that notice the plan at once don't both add it.
  if (want) putEntry(day, 'diner', { ...recipeEntry(recipes.get(want)!, true), ...(owner ? { id: `week-${day}-${owner}` } : {}), pos: -1 }, false);
  set((s) => ({ weekRid: { ...s.weekRid, [day]: want } }));
  queue({ key: `day:${day}`, method: 'PUT', path: '/api/counter/day', body: { day, weekRid: want }, fail: 'De Caloriënteller kon dit niet opslaan' });
}

/** The recipe of a day that has passed got another day, so it was not eaten then. */
export function movedAway(day: string) {
  const es = state.days[day]?.diner.filter((e) => e.fromWeek);
  if (es) es.forEach((e) => dropEntry(day, 'diner', e.id));
  // A day that is not loaded: its id is known all the same.
  else if (owner) queue({ key: `entry:week-${day}-${owner}`, method: 'DELETE', path: `/api/counter/entry/week-${day}-${owner}`, fail: 'De Caloriënteller kon dit niet weghalen' });
  set((s) => ({ weekRid: { ...s.weekRid, [day]: '' } }));
  queue({ key: `day:${day}`, method: 'PUT', path: '/api/counter/day', body: { day, weekRid: '' }, fail: 'De Caloriënteller kon dit niet opslaan' });
}

/**
 * What was saved as a recipe goes out of the meal and the recipe comes in its place: loose products
 * that are in it disappear, another recipe keeps what was not taken. You ate 1 portion of it, also when
 * it makes 16 (Chad). Returns how to undo it.
 */
export function replaceByRecipe(day: string, meal: MealKey, own: OwnRecipe, picked: { k: string; v?: string }[]): () => void {
  const ks = new Set(picked.map((x) => x.k));
  const before = state.days[day]?.[meal] ?? [];
  const hit = before.filter((e) => (e.k ? ks.has(e.k) : ingsOf(e).some((i) => ks.has(i.k))));
  const e: Entry = {
    ...recipeEntry(ownAsRecipe(own)), eaten: 1, pos: hit[0]?.pos,
    variants: Object.fromEntries(picked.map((x) => [x.k, pickVariant(x.k, x.v).key]).filter(([, v]) => v)),
  };
  for (const x of hit) {
    const rest = x.k ? [] : ingsOf(x).filter((i) => !ks.has(i.k));
    if (rest.length) putEntry(day, meal, { ...x, out: [...(x.out ?? []), ...ingsOf(x).filter((i) => ks.has(i.k)).map((i) => i.k)] }, false);
    else dropEntry(day, meal, x.id);
  }
  putEntry(day, meal, e);
  return () => {
    dropEntry(day, meal, e.id);
    hit.forEach((x) => putEntry(day, meal, x, false));
  };
}

/** Saves a recipe of your own. Throws on a name that is already in use. */
export async function saveOwnRecipe(o: OwnRecipe) {
  await api('PUT', '/api/counter/recipe', o);
  set((s) => ({ own: [...s.own.filter((x) => x.id !== o.id), o] }));
}
/**
 * Changes a recipe of your own: a new version takes its place in your recipes. Meals that have the old
 * one keep it, so what you ate does not change afterwards. `variants`: the products picked for it.
 */
export async function changeOwnRecipe(oldId: string, o: OwnRecipe, variants: Record<string, string>) {
  await api('PUT', '/api/counter/recipe', { ...o, replaces: oldId, variants });
  set((s) => ({ own: [...s.own.map((x) => (x.id === oldId ? { ...x, gone: true } : x)), o], lastVariant: { ...s.lastVariant, ...variants } }));
}
/** Takes a recipe of your own out of your recipes; meals that have it keep it. Returns how to undo it. */
export function dropRecipe(id: string): () => void {
  const o = state.own.find((x) => x.id === id);
  const mark = (gone: boolean) => set((s) => ({ own: s.own.map((x) => (x.id === id ? { ...x, gone: gone || undefined } : x)) }));
  mark(true);
  const sent = api('DELETE', `/api/counter/recipe/${id}`).catch(() => (mark(false), onFail('Het recept kon niet worden verwijderd')));
  return () => {
    mark(false);
    if (o) void sent.then(() => api('PUT', '/api/counter/recipe', o)).catch(() => (mark(true), onFail('Het recept kon niet worden teruggezet')));
  };
}
export const newOwnId = () => `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Where else a product counts: planned meals (in the loaded days) that use it, other than the one
 * open now, and recipes with this ingredient that would pick it by default.
 */
export function usesOf(k: string, key: string, exceptId?: string, all: Recipe[] = counterRecipes([...recipes.values()])) {
  let meals = 0;
  for (const d of Object.values(state.days))
    for (const m of MEAL_LIST)
      for (const e of d[m.k]) {
        if (e.id === exceptId) continue;
        const has = e.k ? e.k === k : ingsOf(e).some((i) => i.k === k);
        if (has && pickVariant(k, e.variants[k]).key === key) meals++;
      }
  const n = pickVariant(k).key === key ? all.filter((r) => r.ings.some((i) => i.k === k)).length : 0;
  return { meals, recipes: n };
}

// ---------- adding products ----------

export interface NewProduct {
  k: string;
  label: string;
  kind: 'ah' | 'manual' | 'nevo' | 'off';
  title?: string;
  brand?: string | null;
  kcal?: number;
  c?: number;
  p?: number;
  f?: number;
  sugar?: number | null;
  fiber?: number | null;
  satfat?: number | null;
  unsatfat?: number | null;
  unit?: string;
  ah_id?: number;
  sales_unit_size?: string | null;
  gtin?: string | null;
  nevo?: string;
  serving_g?: number | null;
  /** It belongs where it is filed; alone this changes nothing else. */
  fits?: boolean;
}
/** Products just added with a serving: picking one counts one serving, whatever you ate of another brand. */
const fresh = new Set<string>();
const byKey = (key: string) => Object.values(state.info).flatMap((i) => i.variants).find((v) => v.key === key);
/** Grams of one serving of a product (one broodje), when it is known. */
export const servingOf = (key: string | null | undefined) => (key && byKey(key)?.serving) || null;
/** What to propose as the serving of a product: its own, else what one piece of this food weighs. */
export const servingFor = (k: string, v?: Variant) => v?.serving || state.info[k]?.piece || null;
export const freshServing = (key: string) => (fresh.has(key) ? servingOf(key) : null);
const asked = new Set<string>();
/** AH products saved before servings were kept: ask once, the server remembers the answer. */
export async function ensureServing(key: string | null | undefined): Promise<number | null> {
  if (!key || !/^\d+:ah:\d+$/.test(key) || asked.has(key) || byKey(key)?.serving != null) return null;
  asked.add(key);
  try {
    const { serving } = await api<{ serving: number }>('GET', `/api/counter/serving?key=${encodeURIComponent(key)}`);
    set((s) => ({ info: Object.fromEntries(Object.entries(s.info).map(([k, i]) => [k, i.variants.some((v) => v.key === key) ? { ...i, variants: i.variants.map((v) => (v.key === key ? { ...v, serving } : v)) } : i])) }));
    return serving || null;
  } catch {
    asked.delete(key); // AH is not reachable now; next time perhaps
    return null;
  }
}
/** More ingredients can have the same food ("Ei", "Eieren"): what changed in it goes for each of them. */
function withFood(info: CState['info'], k: string, { food, piece, variants }: IngInfo): CState['info'] {
  const same = Object.keys(info).filter((x) => x !== k && food && info[x].food?.id === food.id);
  return { ...info, ...Object.fromEntries([k, ...same].map((x) => [x, { ...info[x], food, piece, variants }])) };
}
/** Adds a product to the database for this ingredient and makes it the pick. Returns its variant key. `own`: it is no ingredient you have, so it gets its own food. */
export async function addProduct({ own, ...p }: NewProduct & { food_id?: number; own?: boolean }): Promise<string> {
  const food = state.info[p.k]?.food;
  // A product of its own stays out of a food that only looks like it ("Drinkyoghurt" under "Yoghurt").
  const food_id = p.food_id ?? (own && food?.name.trim().toLowerCase() !== p.label.trim().toLowerCase() ? undefined : food?.id);
  const r = await api<IngInfo & { key: string }>('POST', '/api/counter/product', { ...p, food_id });
  if (p.serving_g) fresh.add(r.key);
  set((s) => ({
    info: withFood(s.info, p.k, r),
    lastVariant: { ...s.lastVariant, [p.k]: r.key },
  }));
  return r.key;
}
/** Changes a product's values by hand; an AH product stays AH and shows "Aangepast". With only `serving_g` it stays unmarked. */
export async function editProduct(k: string, key: string, p: Omit<NewProduct, 'k' | 'label' | 'kind'>) {
  const r = await api<IngInfo & { key: string }>('PATCH', '/api/counter/product', { ...p, key });
  set((s) => ({ info: withFood(s.info, k, r) }));
  return r.key;
}

/**
 * Files a product under another ingredient, or as a product of its own. Loose ones in meals go along, also
 * the ones on screen here, so no older change that is still waiting puts the old one back.
 */
export async function moveProduct(key: string, to: { k: string; label: string; own?: boolean }): Promise<string> {
  const r = await api<IngInfo & { key: string }>('POST', '/api/counter/product/move', { key, ...to, food_id: to.own ? undefined : state.info[to.k]?.food?.id });
  const left = (i: IngInfo) => (i.food?.id !== r.food?.id && i.variants.some((v) => v.key === key) ? { ...i, variants: i.variants.filter((v) => v.key !== key) } : i);
  set((s) => ({
    info: withFood(Object.fromEntries(Object.entries(s.info).map(([k, i]) => [k, left(i)])), to.k, r),
    lastVariant: { ...Object.fromEntries(Object.entries(s.lastVariant).filter(([, v]) => v !== key)), [to.k]: r.key },
  }));
  // Only an AH number names one product in every food.
  const has = (e: Entry) => !!e.k && (e.variants[e.k] === key || (key.includes(':ah:') && sameVariant(e.variants[e.k] ?? '', key)));
  for (const [day, d] of Object.entries(state.days))
    for (const meal of Object.keys(d) as MealKey[])
      for (const e of d[meal]) if (has(e)) putEntry(day, meal, { ...e, k: to.k, label: to.label, variants: { [to.k]: r.key } }, false);
  return r.key;
}

/** The finer values of a product, for copying it. Ones that don't add up stay behind, or the server refuses the whole product. */
export function moreOf(v: Variant) {
  const m = v.more;
  if (!m) return {};
  const fats = (m.satfat ?? 0) + (m.unsatfat ?? 0) <= v.f + 0.05;
  return { sugar: m.sugar != null && m.sugar > v.c ? null : m.sugar, fiber: m.fiber, satfat: fats ? m.satfat : null, unsatfat: fats ? m.unsatfat : null };
}

/** Picks a product that already exists in the database (another food's variant, or a NEVO entry). */
export async function adoptVariant(k: string, label: string, v: Variant, own?: boolean): Promise<string> {
  const m = /^(\d+):/.exec(v.key);
  if (v.key.startsWith('n:')) return addProduct({ k, label, own, kind: 'nevo', nevo: v.key.slice(2) });
  if (m) {
    // Another food's product: copy it onto this ingredient's food so it shows up next to the others.
    if (state.info[k]?.food?.id === Number(m[1])) return v.key;
    return addProduct({
      k, label, kind: v.source === 'ah' ? 'ah' : isOffKey(v.key) && v.gtin ? 'off' : 'manual', title: v.name, brand: v.brand, gtin: v.gtin ?? null,
      kcal: v.kcal, c: v.c, p: v.p, f: v.f, unit: v.unit, ...moreOf(v),
      ah_id: v.source === 'ah' ? Number(v.key.split(':')[2]) : undefined, serving_g: v.serving ?? undefined,
    });
  }
  return v.key;
}

export const searchOwn = (q: string) => api<{ items: Variant[] }>('GET', `/api/counter/search?q=${encodeURIComponent(q)}`);

export interface AhHit {
  id: number;
  title: string;
  brand: string | null;
  sales_unit_size: string | null;
  /** Already in your own database. */
  own?: boolean;
  gtin?: string | null;
  serving_g?: number | null;
  has_nutrition: boolean;
  basis_unit?: 'g' | 'ml';
  kcal?: number | null;
  protein?: number | null;
  carb?: number | null;
  fat?: number | null;
  sugar?: number | null;
  fiber?: number | null;
  satfat?: number | null;
}
export const searchAh = (q: string) => api<{ items: AhHit[] }>('GET', `/api/nutrition/ah?q=${encodeURIComponent(q)}`);

/** A product from Open Food Facts, found by its barcode; values per 100 g or ml. */
export interface OffHit {
  gtin: string;
  title: string;
  named: boolean;
  brand: string | null;
  sales_unit_size: string | null;
  basis_unit: 'g' | 'ml';
  has_nutrition: boolean;
  kcal: number | null;
  carb: number | null;
  protein: number | null;
  fat: number | null;
  sugar: number | null;
  fiber: number | null;
  satfat: number | null;
}
export interface BarcodeHit {
  ean: string;
  own: Variant[];
  off: OffHit | null;
  offDown: boolean;
  /** AH products with exactly this barcode. */
  ah: AhHit[];
  /** AH products that look like it by name; you say whether it is one of them. */
  ahLike: AhHit[];
  /** Your own database (NEVO too) by name, when nobody has values for the barcode. */
  dbLike: Variant[];
  ahDown: boolean;
}
/** A scanned or typed barcode: ah.nl first (by the code, then by its name elsewhere), Open Food Facts only when AH doesn't have it. */
export const lookupBarcode = (ean: string) => api<BarcodeHit>('GET', `/api/counter/barcode?ean=${encodeURIComponent(ean)}`);
/** Barcodes are 8 to 14 digits (EAN-8, UPC-A, EAN-13, GTIN-14). */
export const isBarcode = (q: string) => /^\d{8,14}$/.test(q.trim());
/** A product saved from Open Food Facts (its ref is off-<barcode>). */
export const isOffKey = (keyOrRef: string | null | undefined) => /(^|:)off-\d/.test(keyOrRef ?? '');
