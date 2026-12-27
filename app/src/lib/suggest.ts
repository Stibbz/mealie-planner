// What to eat next, ranked for one meal. Once something is in the day, what fits best in the calories and
// macros that are left comes first (Chad). With nothing filled in yet there is little to fit, so what is in the
// house and what has protein comes first, shifting to what fits as the meals ahead run out. Only meals from this one on count as ahead: a skipped breakfast
// stays skipped, and what it would have had goes to the rest of the day.
// No imports that run, so the prototype and the tests can use this file as it is.

export type SMeal = 'ontbijt' | 'lunch' | 'diner' | 'snack';
export interface SM { kcal: number; c: number; p: number; f: number }
/** `stock`: which part of what you need is in the house. `fits`: meant for this meal, or eaten at it before. */
export interface Candidate<T> { item: T; m: SM; stock: number; fits: boolean }
export interface Room {
  /** What is left of the day, and the part of it that this meal can take. */
  left: SM;
  budget: SM;
  /** 0 with the whole day ahead, 1 when this is the last meal. */
  tight: number;
  /** Another meal has something in it, so there is a day to fit into. */
  begun: boolean;
}

const ORDER: SMeal[] = ['ontbijt', 'lunch', 'diner'];
const WEIGHT: Record<SMeal, number> = { ontbijt: 0.25, lunch: 0.3, diner: 0.35, snack: 0.1 };
/** From this hour on, an empty meal of today is one you skipped. */
const OVER: Record<string, number> = { ontbijt: 11, lunch: 15, diner: 21 };
const MACROS = ['kcal', 'c', 'p', 'f'] as const;
const map = (f: (k: (typeof MACROS)[number]) => number): SM => ({ kcal: f('kcal'), c: f('c'), p: f('p'), f: f('f') });

/** `day`: what each meal holds now. `hour`: the time when the day is today, else null. */
export function roomFor(meal: SMeal, day: Record<SMeal, SM>, target: SM, hour: number | null): Room {
  const left = map((k) => target[k] - day.ontbijt[k] - day.lunch[k] - day.diner[k] - day.snack[k]);
  const from = meal === 'snack' ? 0 : ORDER.indexOf(meal) + 1;
  const ahead = ORDER.slice(from).filter((x) => day[x].kcal === 0 && (hour == null || hour < OVER[x]));
  const later = ahead.reduce((n, x) => n + WEIGHT[x], 0);
  const share = WEIGHT[meal] / (WEIGHT[meal] + later);
  // What this meal already holds is part of its share.
  const budget = map((k) => Math.max(0, Math.min(left[k], (left[k] + day[meal][k]) * share - day[meal][k])));
  const begun = (Object.keys(day) as SMeal[]).some((x) => x !== meal && day[x].kcal > 0);
  return { left, budget, begun, tight: Math.min(1, Math.max(0, (share - 0.3) / 0.7)) };
}

export function score<T>(x: Candidate<T>, r: Room): number {
  const { m } = x;
  // Protein: a third of the energy or more is as good as it gets, but a bite is no meal.
  const size = Math.min(1, 0.4 + m.kcal / Math.max(1, r.budget.kcal));
  const protein = Math.min(1, (m.p * 4) / Math.max(1, m.kcal) / 0.35) * size;
  // Fit: how far each value is from what this meal can take; too much counts double.
  const off = MACROS.reduce((n, k) => {
    const d = (m[k] - r.budget[k]) / Math.max(r.budget[k], k === 'kcal' ? 80 : 8);
    return n + Math.min(1.5, d > 0 ? d * 2 : -d) * (k === 'kcal' ? 0.4 : 0.2);
  }, 0);
  const over = Math.max(0, m.kcal - Math.max(0, r.left.kcal)) / Math.max(150, r.left.kcal);
  // Stock only decides between things that fit about as well.
  if (r.begun) return 1 - off / 1.5 + 0.1 * x.stock - Math.min(1, over);
  const fit = Math.max(0, 1 - off);
  return 0.45 * x.stock + 0.55 * ((1 - r.tight) * protein + r.tight * fit) + (x.fits ? 0.15 : 0) - Math.min(1, over);
}

/** All of them, best first. What has no values can't be compared and goes last. */
export function rank<T>(list: Candidate<T>[], r: Room): Candidate<T>[] {
  return list
    .map((x) => ({ x, s: x.m.kcal > 0 ? score(x, r) : -Infinity }))
    .sort((a, b) => (a.s === b.s ? 0 : b.s - a.s))
    .map(({ x }) => x);
}

/** The best few, or none when the day is full. */
export function suggest<T>(list: Candidate<T>[], r: Room, n = 4): Candidate<T>[] {
  if (r.left.kcal < 50) return [];
  return rank(list.filter((x) => x.m.kcal > 0 && x.m.kcal <= r.left.kcal * 1.1), r).slice(0, n);
}

/** How much of your day must be filled in before "what still fits" says anything: half of the calories. */
export const DAY_FILLED = 0.5;
export interface Fit { portion: 1 | 0.75; /** What a whole portion would put you over, most over first. */ over: { k: keyof SM; n: number }[] }
/** Does a recipe still fit in what is left of the day, whole or as 0.75 portion? Null: not even that. */
export function dayFit(m: SM, left: SM): Fit | null {
  const over = (x: number) => MACROS.map((k) => ({ k, n: Math.round(m[k] * x) - Math.round(left[k]) })).filter((o) => o.n > 0);
  const whole = over(1);
  if (!whole.length) return { portion: 1, over: [] };
  if (over(0.75).length) return null;
  return { portion: 0.75, over: whole.sort((a, b) => b.n / Math.max(1, left[b.k]) - a.n / Math.max(1, left[a.k])) };
}
