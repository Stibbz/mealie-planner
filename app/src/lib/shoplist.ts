// What goes on the shopping list; `useShop` in shop.ts feeds it the app's state.
import { amountOf, evalR, type Ing, type Pantry, type Recipe } from './model';

export interface ShopItem {
  k: string;
  label: string;
  group: string; // recipe id, "vast" for staples that ran out, "los" for added by hand
  amount: string;
  ing?: Ing;
}
interface Input extends Pantry {
  picked: string | null;
  plan: Record<number, { recipeId: string }>;
  past: { iso: string; recipeId: string; entryId: number }[];
  dismissed: Record<string, true>;
  bought: Record<string, true>;
  added: Record<string, number>;
}

// Missing ingredients of the chosen recipe and every recipe planned this week,
// staples marked "op", and what was added by hand. Each food appears once,
// under the first recipe that needs it. A recipe whose day has passed needs nothing any more:
// it comes back on its own in `past`, to give another day or take away.
export function shopList(s: Input, byId: Map<string, Recipe>, isos: string[], iso: string, lab: (k: string) => string) {
  const today = Math.max(0, isos.indexOf(iso));
  const ids: string[] = [];
  if (s.picked && byId.has(s.picked)) ids.push(s.picked);
  // What you cooked that day or later is done, so it is not late.
  const past = s.past.filter((p) => byId.has(p.recipeId) && !((byId.get(p.recipeId)!.made ?? '') >= p.iso));
  for (let d = today; d < 7; d++) {
    const id = s.plan[d]?.recipeId;
    if (id && isos[d] === iso && byId.get(id)?.made === iso) continue; // today's, cooked already
    if (id && byId.has(id) && !ids.includes(id)) ids.push(id);
  }
  const seen = new Set<string>();
  const all: ShopItem[] = [];
  const add = (k: string, item: Omit<ShopItem, 'k'>) => {
    if (s.dismissed[k] || seen.has(k)) return;
    seen.add(k);
    all.push({ k, ...item });
  };
  for (const id of ids) for (const i of evalR(s, byId.get(id)!).missing) add(i.k, { label: i.label, group: id, amount: amountOf(i), ing: i });
  for (const k of Object.keys(s.out)) add(k, { label: lab(k), group: 'vast', amount: '' });
  for (const [k] of Object.entries(s.added).sort((a, b) => a[1] - b[1])) add(k, { label: lab(k), group: 'los', amount: '' });
  return { ids, past, today, open: all.filter((i) => !s.bought[i.k]), all };
}
