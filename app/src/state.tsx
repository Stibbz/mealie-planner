import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as api from './lib/mealie';
import { apiBase, MealieError, normalizeServer } from './lib/mealie';
import { currentWeek, DEFAULT_MEAL, evalR, foodsOf, isMealType, sortMealTypes, type Food, type Pantry, type Recipe, type WeekDay } from './lib/model';
import { buildRoute, parseRoute } from './lib/route';
import { diff, incoming, isEmpty, outgoing, pick, rebase } from './lib/shared';
import { loadRecipes, loadSaved, save, saveRecipes, type Saved } from './lib/storage';
import { syncRecipes } from './lib/sync';

export type Tab = 'voorraad' | 'kiezen' | 'recepten' | 'boodschappen';
export type Plan = Record<number, { recipeId: string; entryId?: number }>;

interface Undo {
  pantry?: Partial<Pantry> & { picked?: string | null; bought?: Record<string, true>; dismissed?: Record<string, true> };
  plan?: Plan;
}

export interface State extends Saved {
  screen: 'connect' | 'staples' | 'app' | 'macros';
  tab: Tab;
  recipes: Recipe[];
  favs: string[];
  loading: boolean;
  offline: boolean;
  plan: Plan;
  // Plan as Mealie has it while a move is half-done in the day sheet; applyPlan diffs against it.
  planBase: Plan | null;
  open: string | null;
  // Recipe shown in the Recepten tab. Lives in the URL, so every browser tab can show its own; `picked` is the synced choice.
  view: string | null;
  prompt: string | null;
  sheetMode: 'choose' | 'day' | 'move';
  conflict: { day: number; other: string } | null;
  moving: string | null;
  fset: boolean;
  kact: Record<string, true>;
  meal: string | null;
  q: string;
  rq: string;
  sq: string;
  vsort: string;
  ssort: string;
  rsort: string;
  serv: number | null;
  steps: Record<number, true>;
  toast: string | null;
  undo: Undo | null;
  swipe: string | null;
  wview: 'plan' | 'shop';
  auth: 'login' | 'token';
  connecting: boolean;
  connectError: string;
  onb: Record<string, true>;
}

type Patch = Partial<State> | ((s: State) => Partial<State>);

const SYNC_DELAY_MS = 500;
const SYNC_EVERY_MS = 30_000;
const DESKTOP = '(min-width: 1024px)';

function useMedia(query: string) {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const read = () => setOn(mq.matches);
    read();
    mq.addEventListener('change', read);
    return () => mq.removeEventListener('change', read);
  }, [query]);
  return on;
}

function initial(): State {
  const sv = loadSaved();
  const server = sv.server ?? '';
  const cache = server ? loadRecipes(server) : null;
  const route = parseRoute(window.location.pathname);
  const token = sv.token ?? '';
  return {
    ...pick(sv),
    server,
    token,
    groupSlug: sv.groupSlug ?? 'home',
    syncBase: sv.syncBase ?? null,
    owner: sv.owner ?? null,
    screen: token ? (sv.onboarded ? 'app' : 'staples') : 'connect',
    tab: route.tab,
    recipes: cache?.recipes ?? [],
    favs: cache?.favs ?? [],
    loading: !!token && !cache,
    offline: false,
    plan: {},
    planBase: null,
    open: route.tab === 'kiezen' ? route.id : null,
    view: route.tab === 'recepten' ? route.id : null,
    prompt: null,
    sheetMode: 'choose',
    conflict: null,
    moving: null,
    fset: false,
    kact: {},
    meal: DEFAULT_MEAL,
    q: '',
    rq: '',
    sq: '',
    vsort: 'gebruik',
    ssort: 'match',
    rsort: 'standaard',
    serv: null,
    steps: {},
    toast: null,
    undo: null,
    swipe: null,
    wview: route.shop ? 'shop' : 'plan',
    auth: 'login',
    connecting: false,
    connectError: '',
    onb: {},
  };
}

function useAppState() {
  const [s, setS] = useState<State>(initial);
  const ref = useRef(s);
  ref.current = s;
  const [config, setConfig] = useState({ mealieUrl: '', loaded: false });
  const desktop = useMedia(DESKTOP);
  const toastTimer = useRef<number>();
  const week = useMemo<WeekDay[]>(() => currentWeek(), []);

  const set = useCallback((p: Patch) => {
    setS((prev) => {
      const next = { ...prev, ...(typeof p === 'function' ? p(prev) : p) };
      ref.current = next;
      return next;
    });
  }, []);

  const navKey = useRef<string | null>(null);
  useEffect(() => {
    if (s.screen !== 'app') return;
    const key = `${s.tab}|${s.view}|${s.wview}`;
    const first = navKey.current === null;
    const same = navKey.current === key;
    navKey.current = key;
    const path = buildRoute({
      tab: s.tab,
      id: s.tab === 'kiezen' ? s.open : s.tab === 'recepten' ? s.view : null,
      shop: s.wview === 'shop',
    });
    if (path === window.location.pathname) return;
    if (first || same) window.history.replaceState(null, '', path);
    else window.history.pushState(null, '', path);
  }, [s.screen, s.tab, s.view, s.wview, s.open]);

  useEffect(() => {
    const onPop = () => {
      const r = parseRoute(window.location.pathname);
      set({
        tab: r.tab,
        ...(r.tab === 'kiezen' ? { open: r.id } : {}),
        ...(r.tab === 'recepten' ? { view: r.id } : {}),
        ...(r.tab === 'boodschappen' ? { wview: r.shop ? ('shop' as const) : ('plan' as const) } : {}),
        prompt: null,
        fset: false,
        swipe: null,
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [set]);

  useEffect(() => {
    set({ serv: null, steps: {} });
  }, [s.view, set]);

  useEffect(() => {
    save({
      server: s.server,
      token: s.token,
      groupSlug: s.groupSlug,
      syncBase: s.syncBase,
      owner: s.owner,
      onboarded: s.onboarded,
      staples: s.staples,
      have: s.have,
      out: s.out,
      usage: s.usage,
      life: s.life,
      extra: s.extra,
      gone: s.gone,
      picked: s.picked,
      shownF: s.shownF,
      bought: s.bought,
      dismissed: s.dismissed,
    });
  }, [s.server, s.token, s.groupSlug, s.syncBase, s.owner, s.onboarded, s.staples, s.have, s.out, s.usage, s.life, s.extra, s.gone, s.picked, s.shownF, s.bought, s.dismissed]);

  const conn = useCallback((): api.Conn => {
    const st = ref.current;
    return { base: apiBase(st.server, config.mealieUrl), token: st.token };
  }, [config.mealieUrl]);

  const say = useCallback(
    (text: string, undo?: Undo) => {
      set({ toast: text, undo: undo ?? null });
      window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => set({ toast: null, undo: null }), 4500);
    },
    [set],
  );

  const onError = useCallback(
    (e: unknown, what: string) => {
      if (e instanceof MealieError && e.status === 401) {
        set({ token: '', screen: 'connect', connecting: false, connectError: 'Je sessie bij Mealie is verlopen. Log opnieuw in.' });
        return;
      }
      if (e instanceof MealieError && e.status === 0) set({ offline: true });
      say(what);
    },
    [set, say],
  );

  const loadPlan = useCallback(async () => {
    const entries = await api.getMealplans(conn(), week[0].iso, week[6].iso);
    const plan: Plan = {};
    const rank = (t: string) => (t === 'dinner' ? 0 : 1);
    entries
      .filter((e) => e.recipeId)
      .sort((a, b) => rank(a.entryType) - rank(b.entryType))
      .forEach((e) => {
        const d = week.findIndex((w) => w.iso === e.date);
        if (d >= 0 && !plan[d]) plan[d] = { recipeId: e.recipeId!, entryId: e.id };
      });
    set({ plan });
  }, [conn, week, set]);

  // Only the configured Mealie server can vouch for who a token belongs to.
  const canSync = useCallback(() => {
    const st = ref.current;
    return !!st.token && !!config.mealieUrl && apiBase(st.server, config.mealieUrl) === '/mealie';
  }, [config.mealieUrl]);

  const exchange = useCallback(async () => {
    if (!canSync()) return;
    const { token } = ref.current;
    const sent = pick(ref.current);
    try {
      let remote = await api.getState(token);
      const st = ref.current;
      const patch = outgoing({ local: sent, base: st.syncBase, owner: st.owner }, remote);
      if (!isEmpty(patch)) remote = await api.patchState(token, patch);
      if (ref.current.token !== token) return;
      set((prev) => {
        const { next, base } = incoming(pick(prev), sent, remote);
        const pantry = prev.undo?.pantry;
        return {
          ...next,
          undo: pantry ? { ...prev.undo, pantry: rebase(pantry, diff(pick(prev), next)) } : prev.undo,
          syncBase: base,
          owner: { userId: remote.userId, householdId: remote.householdId },
          screen: prev.screen === 'staples' && next.onboarded ? 'app' : prev.screen,
        };
      });
    } catch (e) {
      if (e instanceof MealieError && e.status === 401) onError(e, '');
    }
  }, [canSync, set, onError]);

  const syncing = useRef<Promise<void> | null>(null);
  const sync = useCallback(() => {
    syncing.current ??= exchange().finally(() => {
      syncing.current = null;
    });
    return syncing.current;
  }, [exchange]);

  const dirty = useMemo(
    () => !s.syncBase || !isEmpty(diff(pick(s.syncBase), pick(s))),
    [s.syncBase, s.staples, s.have, s.out, s.usage, s.life, s.extra, s.gone, s.bought, s.dismissed, s.picked, s.onboarded, s.shownF],
  );

  useEffect(() => {
    if (!dirty || !s.token) return;
    const t = window.setTimeout(() => void sync(), SYNC_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [dirty, s.token, s.syncBase, s.staples, s.have, s.out, s.usage, s.life, s.extra, s.gone, s.bought, s.dismissed, s.picked, s.onboarded, s.shownF, sync]);

  useEffect(() => {
    const visible = () => document.visibilityState === 'visible';
    const poll = () => {
      if (visible()) void sync();
    };
    const wake = () => {
      if (!visible()) return;
      void sync();
      const st = ref.current;
      if (st.token && !st.planBase) void loadPlan().catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, SYNC_EVERY_MS);
    window.addEventListener('online', wake);
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', wake);
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [sync, loadPlan]);

  const refresh = useCallback(async () => {
    const st = ref.current;
    if (!st.token) return;
    set({ loading: st.recipes.length === 0, offline: false });
    try {
      const { recipes, favs } = await syncRecipes(conn(), st.recipes);
      saveRecipes({ server: st.server, recipes, favs });
      set({ recipes, favs, loading: false, offline: false });
      await loadPlan();
    } catch (e) {
      set({ loading: false });
      if (e instanceof MealieError && e.status === 401) onError(e, '');
      else set({ offline: true });
    }
  }, [conn, set, loadPlan, onError]);

  useEffect(() => {
    let alive = true;
    fetch('/config.json')
      .then((r) => (r.ok ? r.json() : { mealieUrl: '' }))
      .catch(() => ({ mealieUrl: '' }))
      .then((c: { mealieUrl: string }) => {
        if (!alive) return;
        setConfig({ mealieUrl: normalizeServer(c.mealieUrl ?? ''), loaded: true });
        if (!ref.current.server && c.mealieUrl) set({ server: normalizeServer(c.mealieUrl) });
      });
    return () => {
      alive = false;
    };
  }, [set]);

  const booted = useRef(false);
  useEffect(() => {
    if (booted.current || !config.loaded) return;
    booted.current = true;
    if (ref.current.token) void refresh();
  }, [config.loaded, refresh]);

  const connect = useCallback(
    async (user: string, password: string, token: string) => {
      const st = ref.current;
      const server = normalizeServer(st.server);
      if (!server) {
        set({ connectError: 'Vul het adres van je Mealie-server in.' });
        return;
      }
      set({ connecting: true, connectError: '', server });
      const base = apiBase(server, config.mealieUrl);
      try {
        let tok = st.auth === 'login' ? await api.login(base, user.trim(), password) : token.trim();
        if (!tok) throw new MealieError('no token', 401);
        if (st.auth === 'login') tok = await api.createApiToken({ base, token: tok }).catch(() => tok);
        const self = await api.getSelf({ base, token: tok });
        const cached = loadRecipes(server);
        set({ token: tok, groupSlug: self.groupSlug ?? 'home', recipes: cached?.recipes ?? [], favs: cached?.favs ?? [] });
        const { recipes, favs } = await syncRecipes({ base, token: tok }, cached?.recipes ?? []);
        saveRecipes({ server, recipes, favs });
        // A sync may already be running without the new token; wait it out first.
        await syncing.current;
        await sync();
        if (!ref.current.token) return;
        set((prev) => ({
          recipes,
          favs,
          connecting: false,
          offline: false,
          loading: false,
          screen: prev.onboarded ? 'app' : 'staples',
          onb: { ...prev.staples },
        }));
        void loadPlan().catch(() => undefined);
      } catch (e) {
        const msg =
          e instanceof MealieError && e.status === 0
            ? 'Mealie is niet bereikbaar op dit adres.'
            : e instanceof MealieError && (e.status === 401 || e.status === 400)
              ? st.auth === 'login'
                ? 'Gebruikersnaam of wachtwoord klopt niet.'
                : 'Dit token werkt niet. Maak een nieuw token aan in Mealie.'
              : 'Verbinden lukte niet. Controleer het adres.';
        set({ connecting: false, connectError: msg });
      }
    },
    [config.mealieUrl, set, loadPlan, sync],
  );

  const applyPlan = useCallback(
    async (next: Plan, msg: string | null) => {
      const prev = ref.current.planBase ?? ref.current.plan;
      set({ plan: next, planBase: null });
      if (msg) say(msg, { plan: prev });
      try {
        const c = conn();
        for (let d = 0; d < 7; d++) {
          const a = prev[d];
          const b = next[d];
          if (a?.recipeId === b?.recipeId) continue;
          if (a?.entryId != null) await api.deleteMealplan(c, a.entryId);
          if (b) await api.createMealplan(c, week[d].iso, b.recipeId);
        }
        await loadPlan();
      } catch (e) {
        onError(e, 'Het weekplan kon niet in Mealie worden opgeslagen');
        void loadPlan().catch(() => undefined);
      }
    },
    [conn, set, say, week, loadPlan, onError],
  );

  const undo = useCallback(() => {
    const u = ref.current.undo;
    if (!u) return;
    window.clearTimeout(toastTimer.current);
    set({ ...(u.pantry ?? {}), toast: null, undo: null });
    if (u.plan) void applyPlan(u.plan, null);
  }, [set, applyPlan]);

  const snap = useCallback((): Undo => {
    const st = ref.current;
    return { pantry: { have: st.have, out: st.out, life: st.life, extra: st.extra, gone: st.gone, staples: st.staples, picked: st.picked, bought: st.bought, dismissed: st.dismissed } };
  }, []);

  const foods = useMemo<Food[]>(() => foodsOf(s.recipes), [s.recipes]);
  const labels = useMemo(() => new Map(foods.map((f) => [f.k, f.label])), [foods]);
  const lab = useCallback((k: string) => labels.get(k) ?? k.charAt(0).toUpperCase() + k.slice(1), [labels]);
  const byId = useMemo(() => new Map(s.recipes.map((r) => [r.id, r])), [s.recipes]);

  const tags = useMemo(() => {
    const m = new Map<string, number>();
    s.recipes.forEach((r) => r.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nl'));
  }, [s.recipes]);
  const meals = useMemo(() => sortMealTypes(tags.map(([t]) => t)), [tags]);
  const filterTags = useMemo(() => tags.filter(([t]) => !isMealType(t)), [tags]);
  const shownF = (s.shownF ?? [...filterTags.slice(0, 5).map(([t]) => t), '__fav']).filter((k) => !isMealType(k));

  return {
    s,
    set,
    say,
    snap,
    undo,
    config,
    desktop,
    week,
    conn,
    connect,
    refresh,
    applyPlan,
    onError,
    foods,
    lab,
    byId,
    tags: filterTags,
    meals,
    shownF,
    favs: s.favs,
    evalR: (r: Recipe) => evalR(s, r),
    recipeUrl: (r: Recipe) => `${normalizeServer(s.server)}/g/${s.groupSlug}/r/${r.slug}`,
    imageBase: apiBase(s.server, config.mealieUrl),
  };
}

export type App = ReturnType<typeof useAppState>;
const Ctx = createContext<App | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const app = useAppState();
  return <Ctx.Provider value={app}>{children}</Ctx.Provider>;
}

export function useApp(): App {
  const a = useContext(Ctx);
  if (!a) throw new Error('useApp outside AppProvider');
  return a;
}
