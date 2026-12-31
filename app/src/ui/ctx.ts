import { useEffect, useState } from 'react';
import { useApp, type PastPlan } from '../state';
import { backTo, type Pages } from '../lib/nav';
import type { Tab } from '../lib/route';
import { morph } from './motion';

/** Navigation and per-screen search, in the prototype's shape. */
export function useUi() {
  const { s, set, go, desktop } = useApp();
  const tab = s.tab;
  return {
    desktop,
    tab,
    go,
    q: s.qs[tab] ?? '',
    setQ: (v: string) => set((st) => ({ qs: { ...st.qs, [st.tab]: v } })),
    waardes: s.waardes,
    setWaardes: (v: boolean) => set((st) => ({ waardes: v, pg: { ...st.pg, food: undefined } })),
    pg: s.pg,
    setPg: (p: Pages) => set((st) => ({ pg: { ...st.pg, ...p } })),
    recipe: s.open,
    /** Opens a recipe, or closes it: then you are back on the screen it was opened from. */
    openRecipe: (id: string | null, from?: Tab) => {
      const land = id ? morph(id, true) : s.open ? morph(s.open, false) : undefined;
      if (id) {
        if (from) go('suggesties');
        set({ open: id, origin: from ?? null });
      } else if (!s.origin) set({ open: null });
      else if (!backTo(s.origin)) (go(s.origin), set({ open: null }));
      land?.();
    },
    origin: s.origin,
    /** Pick a day for a recipe. It is added, or moved from `src` (a day still to come) or `move` (one that has passed). */
    plan: (id: string, src?: number, move?: PastPlan) =>
      set((st) => ({ settings: false, planFor: { id, src, move, from: st.tab === 'suggesties' && st.open === id ? st.recipes.find((r) => r.id === id)?.t : undefined } })),
    settings: () => set({ settings: true, planFor: null }),
  } as {
    desktop: boolean;
    tab: Tab;
    go: (t: Tab, q?: string, waardes?: boolean) => void;
    q: string;
    setQ: (v: string) => void;
    waardes: boolean;
    setWaardes: (v: boolean) => void;
    pg: Pages;
    setPg: (p: Pages) => void;
    recipe: string | null;
    openRecipe: (id: string | null, from?: Tab) => void;
    origin: Tab | null;
    plan: (id: string, src?: number, move?: PastPlan) => void;
    settings: () => void;
  };
}

/** The first visit of a list waits for Mealie, so the skeleton handoff shows while it loads. */
export function useReady(ready: boolean) {
  const [r, setR] = useState(ready);
  useEffect(() => {
    if (ready) setR(true);
  }, [ready]);
  return r;
}
