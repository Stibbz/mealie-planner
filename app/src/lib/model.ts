import type { RecipeFull, RecipeSummary } from './mealie';
import { unitGrams } from './units';

export interface Ing {
  k: string;
  label: string;
  q: number | null;
  unit: string;
  unitPlural: string;
  note: string;
  opt: boolean;
  foodId?: string;
  unitId?: string;
  cat?: string;
}

export interface Step {
  title: string;
  text: string;
}

export interface Recipe {
  id: string;
  slug: string;
  t: string;
  image: boolean;
  min: number | null;
  srv: number | null;
  tags: string[];
  ings: Ing[];
  steps: Step[];
  stamp: string;
  /** The day it was cooked last, from Mealie. */
  made?: string;
}

export interface Food {
  k: string;
  label: string;
  n: number;
  cat?: string;
}

/** Mealie keeps "last made" in UTC, often without saying so; this is the day here. */
export function madeOn(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const d = new Date(/T.*(Z|[+-]\d\d:?\d\d)$/.test(raw) || !raw.includes('T') ? raw : `${raw}Z`);
  return Number.isNaN(+d) ? undefined : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const stampOf = (r: RecipeSummary) => r.dateUpdated ?? r.updatedAt ?? r.updateAt ?? '';

// Mealie times are free text ("30 minuten", "1 uur 15 min", "PT45M", "45").
export function parseMinutes(raw?: string | null): number | null {
  if (!raw) return null;
  const s = raw.toLowerCase();
  const iso = s.match(/^pt(?:(\d+)h)?(?:(\d+)m)?/);
  if (iso && (iso[1] || iso[2])) return (+(iso[1] ?? 0)) * 60 + +(iso[2] ?? 0);
  const h = s.match(/(\d+(?:[.,]\d+)?)\s*(?:h|uur|u\b|hour|hours|hr)/);
  const m = s.match(/(\d+)\s*(?:m|min|minuten|minuut|minutes?)/);
  if (h || m) return Math.round(parseFloat((h?.[1] ?? '0').replace(',', '.')) * 60) + +(m?.[1] ?? 0);
  const n = s.match(/^\s*(\d+)\s*$/);
  return n ? +n[1] : null;
}

const OPT_RE = /\boptione(?:e|)l\b/i;

/** A food on two lines ("50 g boter", "20 g boter om in te bakken") is one ingredient with both amounts. */
function together(lines: Ing[]): Ing[] {
  const m = new Map<string, Ing[]>();
  for (const i of lines) m.set(i.k, [...(m.get(i.k) ?? []), i]);
  return [...m.values()].map((all) => {
    if (all.length === 1) return all[0];
    // Needed once is needed; what is optional on top of that does not count.
    const need = all.filter((i) => !i.opt);
    const use = need.length ? need : all;
    const counted = use.filter((i) => i.q != null);
    // In grams (or ml) when one of the lines is and all can be weighed, else in the unit that comes first.
    const base = (counted.every((i) => unitGrams(i.unit) != null) && counted.find((i) => unitGrams(i.unit) === 1)) || counted[0] || use[0];
    const per = unitGrams(base.unit);
    let q = base.q;
    const notes = new Set(use.map((i) => i.note).filter(Boolean));
    for (const i of counted) {
      if (i === base) continue;
      const g = unitGrams(i.unit);
      if (i.unit === base.unit) q! += i.q!;
      else if (g != null && per != null) q! += (i.q! * g) / per;
      else notes.add(`en ${amountOf(i)}`);
    }
    return { ...base, q: q == null ? null : Math.round(q * 1000) / 1000, note: [...notes].join(', ') };
  });
}

export function normalize(r: RecipeFull): Recipe {
  const ings: Ing[] = [];
  for (const i of r.recipeIngredient ?? []) {
    if (!i.food?.name) continue;
    const unit = i.unit;
    const useAbbr = !!(unit?.useAbbreviation && unit.abbreviation);
    const note = (i.note ?? '').trim();
    ings.push({
      k: i.food.name.trim().toLowerCase(),
      label: i.food.name.trim(),
      q: i.quantity && i.quantity > 0 ? i.quantity : null,
      unit: unit ? (useAbbr ? unit.abbreviation! : unit.name) : '',
      unitPlural: unit ? (useAbbr ? unit.abbreviation! : unit.pluralName || unit.name) : '',
      note: note.replace(OPT_RE, '').replace(/^[\s,;]+|[\s,;]+$/g, ''),
      opt: OPT_RE.test(note),
      foodId: i.food.id,
      unitId: unit?.id,
      cat: i.food.label?.name ?? undefined,
    });
  }
  const total =
    parseMinutes(r.totalTime) ??
    ((parseMinutes(r.prepTime) ?? 0) + (parseMinutes(r.performTime ?? r.cookTime) ?? 0) || null);
  const yieldN = r.recipeYield ? parseInt(r.recipeYield, 10) : NaN;
  return {
    id: r.id,
    slug: r.slug,
    t: r.name,
    image: !!r.image,
    min: total,
    srv: r.recipeServings && r.recipeServings > 0 ? r.recipeServings : Number.isFinite(yieldN) && yieldN > 0 ? yieldN : null,
    tags: (r.tags ?? []).map((t) => t.name),
    ings: together(ings),
    steps: (r.recipeInstructions ?? [])
      .filter((s) => s.text?.trim())
      .map((s) => ({ title: (s.title ?? '').trim(), text: s.text.trim() })),
    stamp: stampOf(r),
    made: madeOn(r.lastMade),
  };
}

export function foodsOf(recipes: Recipe[]): Food[] {
  const m = new Map<string, Food>();
  for (const r of recipes)
    for (const i of r.ings) {
      const f = m.get(i.k);
      if (f) f.n++;
      else m.set(i.k, { k: i.k, label: i.label, n: 1, cat: i.cat });
    }
  return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'nl'));
}

// ---------- pantry ----------

export const DAY_MS = 86_400_000;
export const DEFAULT_DAYS = 7;
export const EXTEND_DAYS = 7;
const MIN_DAYS = 1;
const MAX_DAYS = 60;
export const TIERS = [
  { label: 'Kort', days: 7 },
  { label: 'Middel', days: 14 },
  { label: 'Lang', days: 30 },
] as const;
const LEARN_RATE = 0.4;
const RETICK_DAYS = 2; // ticked again this soon after dropping out: it was still there
const GONE_DAYS = 10;

export interface Pantry {
  staples: Record<string, true>;
  have: Record<string, number>; // food key -> time it was ticked
  out: Record<string, true>; // staples that ran out
  usage: Record<string, number>;
  life: Record<string, number>; // food key -> learned days it stays in the house
  extra: Record<string, number>; // food key -> days added to the current stock with "+ week"
  gone: Record<string, number>; // food key -> time it dropped out of the pantry by itself, kept briefly
}

type Stock = Pick<Pantry, 'have' | 'out' | 'usage' | 'life' | 'extra' | 'gone'>;

export type Status = 'have' | 'altijd' | 'op' | 'none';

export function status(p: Pantry, k: string): Status {
  if (p.have[k] != null) return 'have';
  if (p.staples[k] && p.out[k]) return 'op';
  if (p.staples[k]) return 'altijd';
  return 'none';
}

export function inHuis(p: Pantry, k: string): boolean {
  if (k === 'water') return true;
  const t = status(p, k);
  return t === 'have' || t === 'altijd';
}

export function evalR(p: Pantry, r: Recipe) {
  const req = r.ings.filter((i) => !i.opt);
  const missing = req.filter((i) => !inHuis(p, i.k));
  const used = r.ings.filter((i) => p.have[i.k] != null).length;
  return { req, missing, haveN: req.length - missing.length, used };
}

export const shelfDays = (p: Pick<Pantry, 'life' | 'extra'>, k: string) => Math.max(MIN_DAYS, Math.round(p.life[k] ?? DEFAULT_DAYS)) + (p.extra[k] ?? 0);

const elapsedDays = (t: number) => (Date.now() - t) / DAY_MS;

// Moves the learned shelf life towards what was observed. Cooking only proves an
// item lasted at least that long, so it can raise the estimate but not lower it.
function learn(life: Record<string, number>, k: string, observed: number, raiseOnly: boolean): Record<string, number> {
  const old = life[k] ?? DEFAULT_DAYS;
  if (raiseOnly && observed <= old) return life;
  const next = Math.min(MAX_DAYS, Math.max(MIN_DAYS, old + LEARN_RATE * (observed - old)));
  return { ...life, [k]: Math.round(next * 10) / 10 };
}

export function toggleIng(p: Pantry, k: string): Stock {
  const have = { ...p.have };
  const out = { ...p.out };
  const usage = { ...p.usage };
  const extra = { ...p.extra };
  const gone = { ...p.gone };
  let life = p.life;
  const t = status(p, k);
  if (t === 'have') {
    // Unticking within a day is more likely a correction than a real shelf life.
    const d = elapsedDays(have[k]);
    if (d >= 1) life = learn(life, k, d, false);
    delete have[k];
    delete extra[k];
  } else if (t === 'altijd') out[k] = true;
  else if (t === 'op') delete out[k];
  else {
    const now = Date.now();
    const since = gone[k] != null ? (now - gone[k]) / DAY_MS : Infinity;
    // Ticked again right after it dropped out: it was still around, so the estimate was too short.
    if (since <= RETICK_DAYS) life = learn(life, k, shelfDays(p, k) + since, true);
    have[k] = now;
    delete extra[k];
    delete gone[k];
    usage[k] = (usage[k] ?? 0) + 1;
  }
  return { have, out, usage, life, extra, gone };
}

export const baseDays = (p: Pick<Pantry, 'life'>, k: string) => Math.max(MIN_DAYS, Math.round(p.life[k] ?? DEFAULT_DAYS));

export const withDays = (life: Record<string, number>, k: string, days: number) => ({
  ...life,
  [k]: Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(days))),
});

// "+ week": the item is still there, so the shelf life was too short.
export function extendIng(p: Pantry, k: string, days = EXTEND_DAYS): Pick<Pantry, 'life' | 'extra'> {
  if (p.have[k] == null) return { life: p.life, extra: p.extra };
  return {
    life: learn(p.life, k, elapsedDays(p.have[k]) + days, true),
    extra: { ...p.extra, [k]: (p.extra[k] ?? 0) + days },
  };
}

// One day less for the current stock only; the learned shelf life stays as it was.
export function shortenIng(p: Pantry, k: string): Pick<Pantry, 'life' | 'extra'> {
  if (p.have[k] == null || daysLeftN(p, k) <= 1) return { life: p.life, extra: p.extra };
  return { life: p.life, extra: { ...p.extra, [k]: (p.extra[k] ?? 0) - 1 } };
}

// A recipe used these up.
export function consumeIngs(p: Pantry, keys: string[]): Pick<Pantry, 'have' | 'life' | 'extra'> {
  const have = { ...p.have };
  const extra = { ...p.extra };
  let life = p.life;
  for (const k of keys) {
    if (have[k] == null) continue;
    life = learn(life, k, elapsedDays(have[k]), true);
    delete have[k];
    delete extra[k];
  }
  return { have, life, extra };
}

// Drops what the estimate says is gone by now, remembering when, so ticking it
// again soon after can correct the estimate.
export function settle(s: Pick<Pantry, 'have' | 'life' | 'extra' | 'gone'>): Pick<Pantry, 'have' | 'extra' | 'gone'> {
  const now = Date.now();
  const have: Record<string, number> = {};
  const gone: Record<string, number> = {};
  for (const [k, t] of Object.entries(s.gone)) if (s.have[k] == null && now - t < GONE_DAYS * DAY_MS) gone[k] = t;
  for (const [k, t] of Object.entries(s.have)) {
    const end = t + shelfDays(s, k) * DAY_MS;
    if (end > now) have[k] = t;
    else gone[k] = end;
  }
  return { have, extra: Object.fromEntries(Object.entries(s.extra).filter(([k]) => k in have)), gone };
}

export const daysLeftN = (p: Pantry, k: string) => Math.max(1, Math.ceil((p.have[k] + shelfDays(p, k) * DAY_MS - Date.now()) / DAY_MS));

export function daysLeft(p: Pantry, k: string): string {
  const n = daysLeftN(p, k);
  return n === 1 ? 'meestal nog 1 dag' : `meestal nog ${n} dagen`;
}

// ---------- formatting ----------

export function fmtQty(q: number | null, f = 1): string {
  if (q == null) return '';
  const v = q * f;
  const w = Math.floor(v);
  const fr = v - w;
  const W = w ? String(w) : '';
  if (Math.abs(fr) < 0.04) return String(w);
  if (Math.abs(fr - 0.5) < 0.04) return W + '½';
  if (Math.abs(fr - 0.25) < 0.04) return W + '¼';
  if (Math.abs(fr - 0.75) < 0.04) return W + '¾';
  if (Math.abs(fr - 1 / 3) < 0.04) return W + '⅓';
  if (Math.abs(fr - 2 / 3) < 0.04) return W + '⅔';
  return String(Math.round(v * 10) / 10).replace('.', ',');
}

export function amountOf(i: Ing, f = 1): string {
  if (i.q == null) return '';
  const v = i.q * f;
  return `${fmtQty(i.q, f)} ${v > 1 ? i.unitPlural : i.unit}`.trim();
}

// ---------- week ----------

export const DAYS = ['Ma', 'Di', 'Wo', 'Do', 'Vr', 'Za', 'Zo'];
export const DAYS_LONG = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export interface WeekDay {
  iso: string;
  date: string; // "30 nov"
  day: number; // "30"
}

// What can be planned: this week, Monday to Sunday, and the next. A day is its number in these 14.
export function plannerDays(now = new Date()): WeekDay[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { iso, date: `${d.getDate()} ${MONTHS[d.getMonth()]}`, day: d.getDate() };
  });
}
/** "woensdag", and for next week with its date, or it could be the one of this week. */
export const dayIn = (days: WeekDay[], i: number) => `${DAYS_LONG[i % 7]}${i > 6 ? ` ${days[i].date}` : ''}`;

export function weekRange(w: WeekDay[]): string {
  const a = w[0].date.split(' ');
  const b = w[6].date;
  return a[1] === b.split(' ')[1] ? `${a[0]} – ${b}` : `${w[0].date} – ${b}`;
}

// Mealie tags that name a meal type, in dropdown order. These are picked one at a time instead of as filter chips.
const MEAL_TYPES = ['ontbijt', 'brunch', 'lunch', 'voorgerecht', 'soep', 'salade', 'diner', 'hoofdgerecht', 'bijgerecht', 'dessert', 'nagerecht', 'tussendoortje', 'snack'];

export const DEFAULT_MEAL = 'Hoofdgerecht';

export const isMealType = (tag: string) => MEAL_TYPES.includes(tag.toLowerCase());

export const sortMealTypes = (tags: string[]) =>
  tags.filter(isMealType).sort((a, b) => MEAL_TYPES.indexOf(a.toLowerCase()) - MEAL_TYPES.indexOf(b.toLowerCase()));

// The design's meal pills and filter chips (used as far as Mealie has these tags).
export const MEALS = ['Hoofdgerecht', 'Ontbijt', 'Lunch', 'Tussendoortje'];
export const FILTERS = ['Kip', 'Gehakt', 'Vegetarisch', 'Snel', 'Eiwitrijk', 'Koolhydraatarm'];
// Picking one of these turns the others off.
export const PROT = ['kip', 'gehakt', 'vegetarisch'];
