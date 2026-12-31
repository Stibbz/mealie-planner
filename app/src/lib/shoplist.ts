// What goes on the shopping list; `useShop` in shop.ts feeds it the app's state.
import { amountOf, evalR, type Ing, type Pantry, type Recipe } from './model';

export interface ShopItem {
  k: string;
  label: string;
  group: string; // recipe id, "vast" for staples that ran out, "los" for added by hand
  amount: string;
  ing?: Ing;
  /** How many times the recipe is still to cook; `amount` is for all of them. */
  times: number;
}
interface Input extends Pantry {
  picked: string | null;
  plan: Record<number, { recipeId: string }>;
  past: { iso: string; recipeId: string; entryId: number }[];
  dismissed: Record<string, true>;
  bought: Record<string, true>;
  added: Record<string, number>;
}

// Missing ingredients of the chosen recipe and every recipe planned from today on, next week too,
// staples marked "op", and what was added by hand. Each food appears once,
// under the first recipe that needs it. A recipe whose day has passed needs nothing any more:
// it comes back on its own in `past`, to give another day or take away.
// A recipe that is planned twice stands on it once, with the amounts for both.
// What you bought is in the house; needed again once it is used up, it is on the list again. Only what you
// added yourself has no stock to go by, so there buying it is what takes it off.
export function shopList(s: Input, byId: Map<string, Recipe>, isos: string[], iso: string, lab: (k: string) => string) {
  const today = Math.max(0, isos.indexOf(iso));
  const ids: string[] = [];
  if (s.picked && byId.has(s.picked)) ids.push(s.picked);
  // What you cooked that day or later is done, so it is not late.
  const past = s.past.filter((p) => byId.has(p.recipeId) && !((byId.get(p.recipeId)!.made ?? '') >= p.iso));
  /** The days each recipe is still to be cooked on. */
  const days: Record<string, number[]> = {};
  for (let d = today; d < isos.length; d++) {
    const id = s.plan[d]?.recipeId;
    if (id && isos[d] === iso && byId.get(id)?.made === iso) continue; // today's, cooked already
    if (!id || !byId.has(id)) continue;
    (days[id] ??= []).push(d);
    if (!ids.includes(id)) ids.push(id);
  }
  const seen = new Set<string>();
  const all: ShopItem[] = [];
  const add = (k: string, item: Omit<ShopItem, 'k' | 'times'>, times = 1) => {
    if (s.dismissed[k] || seen.has(k)) return;
    seen.add(k);
    all.push({ k, times, ...item });
  };
  for (const id of ids) {
    const n = days[id]?.length ?? 1;
    for (const i of evalR(s, byId.get(id)!).missing) add(i.k, { label: i.label, group: id, amount: amountOf(i, n), ing: i }, n);
  }
  for (const k of Object.keys(s.out)) add(k, { label: lab(k), group: 'vast', amount: '' });
  for (const [k] of Object.entries(s.added).sort((a, b) => a[1] - b[1])) add(k, { label: lab(k), group: 'los', amount: '' });
  const open = all.filter((i) => !(i.group === 'los' && s.bought[i.k]));
  const still = new Set(open.map((i) => i.k));
  return { ids, days, past, today, open, all, got: Object.keys(s.bought).filter((k) => !still.has(k)) };
}

/** Taken off the list for recipes that are not on it any more: a later recipe that needs it must show it. */
export function staleDismissed(s: Pick<Input, 'picked' | 'plan' | 'dismissed' | 'out' | 'added'>, byId: Map<string, Recipe>, isos: string[], iso: string): string[] {
  const today = Math.max(0, isos.indexOf(iso));
  const ids = [s.picked, ...Object.entries(s.plan).filter(([d]) => +d >= today).map(([, p]) => p.recipeId)];
  const used = new Set(ids.flatMap((id) => (id && byId.get(id)?.ings.map((i) => i.k)) || []));
  return Object.keys(s.dismissed).filter((k) => !used.has(k) && !s.out[k] && s.added[k] == null);
}
