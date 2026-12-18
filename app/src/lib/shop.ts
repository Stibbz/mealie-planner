import { useApp } from '../state';
import { amountOf, type Ing } from './model';

export interface ShopItem {
  k: string;
  label: string;
  group: string; // recipe id, "vast" for staples that ran out, "los" for added by hand
  amount: string;
  ing?: Ing;
}

// Missing ingredients of the chosen recipe and every recipe planned this week,
// staples marked "op", and what was added by hand. Each food appears once,
// under the first recipe that needs it.
export function useShop() {
  const { s, byId, evalR, lab } = useApp();
  const ids: string[] = [];
  if (s.picked && byId.has(s.picked)) ids.push(s.picked);
  for (let d = 0; d < 7; d++) {
    const id = s.plan[d]?.recipeId;
    if (id && byId.has(id) && !ids.includes(id)) ids.push(id);
  }
  const seen = new Set<string>();
  const all: ShopItem[] = [];
  for (const id of ids) {
    for (const i of evalR(byId.get(id)!).missing) {
      if (s.dismissed[i.k] || seen.has(i.k)) continue;
      seen.add(i.k);
      all.push({ k: i.k, label: i.label, group: id, amount: amountOf(i), ing: i });
    }
  }
  for (const k of Object.keys(s.out)) {
    if (s.dismissed[k] || seen.has(k)) continue;
    seen.add(k);
    all.push({ k, label: lab(k), group: 'vast', amount: '' });
  }
  for (const [k] of Object.entries(s.added).sort((a, b) => a[1] - b[1])) {
    if (s.dismissed[k] || seen.has(k)) continue;
    seen.add(k);
    all.push({ k, label: lab(k), group: 'los', amount: '' });
  }
  const open = all.filter((i) => !s.bought[i.k]);
  return { ids, open, all };
}
