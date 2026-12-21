import { useEffect, useState } from 'react';
import { useApp } from '../state';
import type { Pages } from '../lib/nav';
import type { Tab } from '../lib/route';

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
    openRecipe: (id: string | null) => set({ open: id }),
    plan: (id: string, day?: number) =>
      set((st) => ({ settings: false, planFor: { id, day, from: st.tab === 'suggesties' && st.open === id ? st.recipes.find((r) => r.id === id)?.t : undefined } })),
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
    openRecipe: (id: string | null) => void;
    plan: (id: string, day?: number) => void;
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
