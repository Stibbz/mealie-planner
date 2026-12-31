import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as api from './lib/mealie';
import { apiBase, MealieError, normalizeServer } from './lib/mealie';
import { consumeIngs, plannerDays, DEFAULT_MEAL, evalR, FILTERS, foodsOf, isMealType, MEALS, type Food, type Pantry, type Recipe, type WeekDay } from './lib/model';
import { bindCounter, forgetCounter, hasUnsent, isoOf, movedAway, planAsked, reloadCounter, resendCounter, setAvailability, todayIso } from './lib/counter';
import { inTime } from './lib/intime';
import { listenNav, syncNav, type Pages } from './lib/nav';
import { parseRoute, type Tab } from './lib/route';
import { forgetAll } from './lib/keep';
import { diff, incoming, isEmpty, outgoing, pick, rebase } from './lib/shared';
import { createPlanSaver, planStart, readPlan, type PastPlan, type Plan } from './lib/plan';
import { staleDismissed } from './lib/shoplist';
import { forgetRecipes, loadPlanCopy, loadRecipes, loadSaved, save, savePlanCopy, saveRecipes, type Saved } from './lib/storage';
import { syncRecipes } from './lib/sync';

export type { PastPlan, Plan, Tab };

export interface Undo {
  pantry?: Partial<Pantry> & { picked?: string | null; bought?: Record<string, true>; dismissed?: Record<string, true>; added?: Record<string, number> };
  plan?: Plan;
  past?: PastPlan;
  favs?: string[];
  run?: () => void;
}

export interface Prefs {
  macros: boolean;
  onlyFull: boolean;
}
const PREFS_KEY = 'keukenkast:prefs:v1';
function loadPrefs(): Prefs {
  try {
    return { macros: true, onlyFull: false, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return { macros: true, onlyFull: false };
  }
}

export interface State extends Saved {
  screen: 'connect' | 'staples' | 'app';
  tab: Tab;
  recipes: Recipe[];
  favs: string[];
  loading: boolean;
  offline: boolean;
  plan: Plan;
  // Planned on one of the six days before today, whichever week the planner shows.
  past: PastPlan[];
  // Dinner per date from Mealie, for the Caloriënteller (its week can differ from the planner's).
  dinner: Record<string, string> | null;
  // Recipe opened in Suggesties. Lives in the URL, so every browser tab can show its own.
  open: string | null;
  origin: Tab | null; // the screen that recipe was opened from, if not Suggesties
  qs: Partial<Record<Tab, string>>;
  meal: string;
  tags: string[];
  cookWith: string[];
  prefs: Prefs;
  waardes: boolean;
  settings: boolean;
  planFor: { id: string; src?: number; from?: string; move?: PastPlan } | null;
  pg: Pages; // pages open inside the tab
  toast: string | null;
  toastId: number;
  undo: Undo | null;
  auth: 'login' | 'token';
  connecting: boolean;
  connectError: string;
  onb: Record<string, true>;
  self: { id: string; name: string } | null;
}

type Patch = Partial<State> | ((s: State) => Partial<State>);

const SYNC_DELAY_MS = 500;
const SYNC_EVERY_MS = 30_000;
/** An app that stays open fetches the week plan and the day again, and now and then the recipes. */
const PLAN_EVERY_MS = 5 * 60_000;
const RECIPES_EVERY_MS = 30 * 60_000;
/** How soon the recipes may be fetched again for a planned recipe this device does not know. */
const NEW_RECIPE_MS = 60_000;
/** The address of Mealie as the server last said it, for when it does not answer. */
const CONFIG_KEY = 'foodplanner:mealie';
/** As long as the undo of "Gekookt" shows, Mealie does not hear about it yet. */
const MADE_DELAY_MS = 5000;
const DESKTOP = '(min-width: 1024px)';
/** How far each screen was scrolled when you left it. */
export const tabScroll: Partial<Record<Tab, number>> = {};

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
    tokenId: sv.tokenId ?? null,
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
    past: [],
    dinner: null, // not known until Mealie has answered
    open: route.id,
    origin: null,
    qs: {},
    meal: DEFAULT_MEAL,
    tags: [],
    cookWith: [],
    prefs: loadPrefs(),
    waardes: false,
    settings: false,
    planFor: null,
    pg: {},
    toast: null,
    toastId: 0,
    undo: null,
    auth: 'login',
    connecting: false,
    connectError: '',
    onb: {},
    self: null,
  };
}

function useAppState() {
  const [s, setS] = useState<State>(initial);
  const ref = useRef(s);
  ref.current = s;
  const [config, setConfig] = useState({ mealieUrl: '', loaded: false, counter: true, nutrition: true });
  const desktop = useMedia(DESKTOP);
  const toastTimer = useRef<number>();
  // An app left open for days goes along with the calendar.
  const [today, setToday] = useState(todayIso);
  const week = useMemo<WeekDay[]>(() => plannerDays(), [today]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback((p: Patch) => {
    setS((prev) => {
      const next = { ...prev, ...(typeof p === 'function' ? p(prev) : p) };
      ref.current = next;
      return next;
    });
  }, []);

  // Every tab and page is a step in the browser's history (lib/nav.ts).
  useEffect(() => {
    if (s.screen === 'app') syncNav(s);
  }, [s.screen, s.tab, s.open, s.waardes, s.settings, s.planFor, s.pg]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => listenNav(() => ref.current, (n) => set(n)), [set]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(s.prefs));
    } catch {
      /* ignore */
    }
  }, [s.prefs]);

  useEffect(() => {
    save({
      server: s.server,
      token: s.token,
      tokenId: s.tokenId,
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
      added: s.added,
    });
  }, [s.server, s.token, s.tokenId, s.groupSlug, s.syncBase, s.owner, s.onboarded, s.staples, s.have, s.out, s.usage, s.life, s.extra, s.gone, s.picked, s.shownF, s.bought, s.dismissed, s.added]);

  const conn = useCallback((): api.Conn => {
    const st = ref.current;
    return { base: apiBase(st.server, config.mealieUrl), token: st.token };
  }, [config.mealieUrl]);

  const say = useCallback(
    (text: string, undo?: Undo) => {
      set((p) => ({ toast: text, undo: undo ?? null, toastId: p.toastId + 1 }));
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

  const saver = useRef(createPlanSaver()).current;
  // Always the days of now: a change that was being saved when the week turned ends with loading the new week.
  const weekNow = useRef(week);
  weekNow.current = week;
  const planAt = useRef(0);
  const recipesAt = useRef(0);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);
  const loadPlan = useCallback(async () => {
    const asked = saver.version();
    const { token, server } = ref.current;
    const days = weekNow.current;
    const isos = days.map((w) => w.iso);
    const today = todayIso();
    const at = Date.now();
    const entries = await api.getMealplans(conn(), planStart(isos[0], today), isos[isos.length - 1]);
    // The plan was changed since, or it is somebody else's by now: this answer is old. Saving a change ends with loading the plan again.
    if (saver.busy() || saver.version() !== asked || ref.current.token !== token || weekNow.current !== days) return;
    planAt.current = Date.now();
    planAsked(at);
    savePlanCopy(server, entries);
    const got = readPlan(entries, isos, today);
    saver.known(got.plan);
    set((st) => {
      if (!st.recipes.length) return got;
      const old = staleDismissed({ ...st, plan: got.plan }, new Map(st.recipes.map((r) => [r.id, r])), isos, today);
      if (!old.length) return got;
      return { ...got, dismissed: Object.fromEntries(Object.entries(st.dismissed).filter(([k]) => !old.includes(k))) };
    });
    // Planned elsewhere with a recipe that is new in Mealie: get the recipes too, but not over and over.
    const ids = new Set(ref.current.recipes.map((r) => r.id));
    if (ids.size && at - recipesAt.current > NEW_RECIPE_MS && entries.some((e) => e.recipeId && !ids.has(e.recipeId))) void refreshRef.current();
  }, [conn, set, saver]);

  /**
   * No connection: with nothing from Mealie yet, the plan this device had last. `dinner` stays unknown,
   * so the Caloriënteller does not follow a plan that may be old.
   */
  const offlineNow = useCallback(() => {
    const st = ref.current;
    const copy = st.dinner === null && st.token && !saver.busy() && !Object.keys(st.plan).length ? loadPlanCopy(st.server) : null;
    if (!copy) return set({ offline: true });
    const { plan, past } = readPlan(copy, week.map((w) => w.iso), todayIso());
    saver.known(plan);
    set({ offline: true, plan, past });
  }, [set, week, saver]);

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
    [s.syncBase, s.staples, s.have, s.out, s.usage, s.life, s.extra, s.gone, s.bought, s.dismissed, s.added, s.picked, s.onboarded, s.shownF],
  );

  useEffect(() => {
    if (!dirty || !s.token) return;
    const t = window.setTimeout(() => void sync(), SYNC_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [dirty, s.token, s.syncBase, s.staples, s.have, s.out, s.usage, s.life, s.extra, s.gone, s.bought, s.dismissed, s.added, s.picked, s.onboarded, s.shownF, sync]);

  // Days in the plan are numbers within the week, so another week starts empty until Mealie has answered.
  const shown = useRef(week[0].iso);
  useEffect(() => {
    if (shown.current === week[0].iso) return;
    shown.current = week[0].iso;
    saver.known({});
    set((st) => ({ plan: {}, past: [], dinner: null, undo: null, planFor: null, pg: { ...st.pg, day: undefined, pick: undefined } }));
    if (ref.current.token) void loadPlan().catch(offlineNow);
  }, [week, loadPlan, set, saver, offlineNow]);

  // As soon as it is known whose changes were still waiting on this device, they go out.
  useEffect(() => {
    if (s.token && s.owner) void resendCounter();
  }, [s.token, s.owner?.userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const booted = useRef(false);
  /** What you changed yourself while the recipes were on their way: that answer does not know it yet. */
  const favsAt = useRef(0);
  const favsBusy = useRef(0);
  const cookedNow = useRef(new Map<string, string>());
  const fetchAll = useCallback(async () => {
    const st = ref.current;
    if (!st.token) return;
    const at = Date.now();
    set({ loading: st.recipes.length === 0 });
    try {
      const got = await syncRecipes(conn(), st.recipes, st.favs);
      if (ref.current.token !== st.token) return;
      const favs = favsBusy.current || favsAt.current >= at ? ref.current.favs : got.favs;
      const recipes = got.recipes.map((r) => {
        const made = cookedNow.current.get(r.id);
        return made && made > (r.made ?? '') ? { ...r, made } : r;
      });
      recipesAt.current = Date.now();
      saveRecipes({ server: st.server, recipes, favs });
      set({ recipes, favs, loading: false, offline: false });
      await loadPlan();
    } catch (e) {
      set({ loading: false });
      if (e instanceof MealieError && e.status === 401) onError(e, '');
      else offlineNow();
    }
  }, [conn, set, loadPlan, onError, offlineNow]);
  // One at a time: on a slow connection the first round can take longer than the time between two.
  const fetching = useRef<{ token: string; run: Promise<void> } | null>(null);
  const refresh = useCallback((): Promise<void> => {
    const { token } = ref.current;
    if (fetching.current?.token === token) return fetching.current.run;
    const mine = { token, run: fetchAll().finally(() => { if (fetching.current === mine) fetching.current = null; }) };
    fetching.current = mine;
    return mine.run;
  }, [fetchAll]);
  refreshRef.current = refresh;

  useEffect(() => {
    let alive = true;
    inTime((signal) => fetch('/config.json', { signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error('no config')))), 10_000)
      .then((c: { mealieUrl: string }) => {
        try {
          localStorage.setItem(CONFIG_KEY, c.mealieUrl ?? '');
        } catch {
          /* ignore */
        }
        return c;
      })
      .catch(() => {
        try {
          return { mealieUrl: localStorage.getItem(CONFIG_KEY) ?? '' };
        } catch {
          return { mealieUrl: '' };
        }
      })
      .then((c: { mealieUrl: string; counter?: boolean; nutrition?: boolean }) => {
        if (!alive) return;
        setConfig({ mealieUrl: normalizeServer(c.mealieUrl ?? ''), loaded: true, counter: c.counter !== false, nutrition: c.nutrition !== false });
        setAvailability(c.counter !== false, c.nutrition !== false);
        if (!ref.current.server && c.mealieUrl) set({ server: normalizeServer(c.mealieUrl) });
      });
    return () => {
      alive = false;
    };
  }, [set]);

  useEffect(() => {
    if (booted.current || !config.loaded) return;
    booted.current = true;
    if (ref.current.token) void refresh();
  }, [config.loaded, refresh]);

  const caughtUp = useRef(0);
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible';
    /** After being away, or once in a while: what changed on another device or in Mealie. */
    const catchUp = async () => {
      caughtUp.current = Date.now();
      // The day first: which dinner it follows is compared with the plan.
      await reloadCounter();
      const st = ref.current;
      if (st.offline || Date.now() - recipesAt.current > RECIPES_EVERY_MS) await refresh();
      else await loadPlan().catch(() => undefined);
    };
    const poll = () => {
      if (!visible()) return;
      setToday(todayIso());
      void sync();
      void resendCounter();
      if (booted.current && ref.current.token && !ref.current.connecting && (ref.current.offline || Date.now() - planAt.current > PLAN_EVERY_MS)) void catchUp();
    };
    const wake = () => {
      if (!visible()) return;
      setToday(todayIso());
      void sync();
      void resendCounter();
      // Coming back fires more than one of these events.
      if (booted.current && ref.current.token && !ref.current.connecting && (ref.current.offline || Date.now() - caughtUp.current > 2000)) void catchUp();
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
  }, [sync, loadPlan, refresh]);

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
      let made: { token: string; id: number | null } | null = null;
      try {
        let tok = st.auth === 'login' ? await api.login(base, user.trim(), password) : token.trim();
        if (!tok) throw new MealieError('no token', 401);
        let tokenId: number | null = null;
        if (st.auth === 'login') {
          made = await api.createApiToken({ base, token: tok }).catch(() => null);
          if (made) ({ token: tok, id: tokenId } = made);
        }
        const self = await api.getSelf({ base, token: tok });
        const cached = loadRecipes(server);
        set({ token: tok, tokenId, self: null, groupSlug: self.groupSlug ?? 'home', recipes: cached?.recipes ?? [], favs: cached?.favs ?? [] });
        const { recipes, favs } = await syncRecipes({ base, token: tok }, cached?.recipes ?? [], cached?.favs ?? []);
        recipesAt.current = Date.now();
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
        // Without a plan the app says it is offline and tries again.
        void loadPlan().catch(offlineNow);
      } catch (e) {
        // The next try makes its own token, so this one must not stay behind in Mealie.
        if (made) void api.revokeToken({ base, token: made.token }, made.id).catch(() => undefined);
        const msg =
          e instanceof MealieError && e.status === 0
            ? 'Mealie is niet bereikbaar op dit adres.'
            : e instanceof MealieError && (e.status === 401 || e.status === 400)
              ? st.auth === 'login'
                ? 'Gebruikersnaam of wachtwoord klopt niet.'
                : 'Dit token werkt niet. Maak een nieuw token aan in Mealie.'
              : 'Verbinden lukte niet. Controleer het adres.';
        set({ token: '', tokenId: null, connecting: false, connectError: msg });
      }
    },
    [config.mealieUrl, set, loadPlan, offlineNow, sync],
  );

  const applyPlan = useCallback(
    // `gone`: a day that has passed and leaves the plan too; it can be of last week.
    // `moved`: it gets another day, so it was not eaten then.
    async (next: Plan, msg: string | null, gone?: PastPlan, moved = false) => {
      const prev = ref.current.plan;
      const at = gone ? week.findIndex((w) => w.iso === gone.iso) : -1;
      if (at >= 0) delete (next = { ...next })[at];
      set((st) => ({ plan: next, past: gone ? st.past.filter((p) => p.iso !== gone.iso) : st.past }));
      if (msg) say(msg, { plan: prev, past: at < 0 ? gone : undefined });
      // Already gone in Mealie is what we wanted.
      const remove = (id: number) => api.deleteMealplan(conn(), id).catch((e) => { if (!(e instanceof MealieError) || e.status !== 404) throw e; });
      try {
        await saver.save(next, week.map((w) => w.iso), { remove, create: (iso, rid) => api.createMealplan(conn(), iso, rid) });
        if (gone && at < 0) await remove(gone.entryId);
        if (gone && moved) movedAway(gone.iso);
        if (!saver.busy()) await loadPlan();
      } catch (e) {
        // Never show a plan that was not saved: back to what Mealie has, unless a newer change is still on its way.
        set((st) => ({
          plan: saver.busy() ? st.plan : saver.have(), undo: null,
          past: gone && !st.past.some((p) => p.iso === gone.iso) ? [...st.past, gone].sort((a, b) => a.iso.localeCompare(b.iso)) : st.past,
        }));
        onError(e, 'Het weekplan kon niet in Mealie worden opgeslagen');
        void loadPlan().catch(() => undefined);
      }
    },
    [conn, set, say, week, loadPlan, onError, saver],
  );

  const ensureSelf = useCallback(async () => {
    const st = ref.current;
    if (st.self) return st.self;
    const me = await api.getSelf(conn());
    const self = { id: me.id, name: me.fullName || me.username || '' };
    set({ self });
    return self;
  }, [conn, set]);

  const favTail = useRef<Promise<unknown>>(Promise.resolve());
  // Favourites live in Mealie; the list changes at once and goes back if Mealie refuses.
  const setFavs = useCallback(
    async (next: string[]) => {
      const prev = ref.current.favs;
      const on = next.filter((x) => !prev.includes(x));
      const off = prev.filter((x) => !next.includes(x));
      set({ favs: next });
      favsBusy.current++;
      // One after the other, so tapping a heart twice ends the way you left it.
      const run = favTail.current.then(async () => {
        const me = await ensureSelf();
        const slugOf = (id: string) => ref.current.recipes.find((r) => r.id === id)?.slug;
        for (const [ids, to] of [[on, true], [off, false]] as const)
          for (const id of ids) {
            const slug = slugOf(id);
            if (slug) await api.setFavorite(conn(), me.id, slug, to);
          }
        saveRecipes({ server: ref.current.server, recipes: ref.current.recipes, favs: ref.current.favs });
      });
      favTail.current = run.catch(() => undefined);
      try {
        await run;
      } catch (e) {
        // Only this change goes back, not a heart you tapped since.
        set((st) => ({ favs: [...st.favs.filter((x) => !on.includes(x)), ...off.filter((x) => !st.favs.includes(x))] }));
        onError(e, 'Mealie kon je favoriet niet opslaan');
      } finally {
        favsBusy.current--;
        favsAt.current = Date.now();
      }
    },
    [ensureSelf, conn, set, onError],
  );

  const undo = useCallback(() => {
    const u = ref.current.undo;
    if (!u) return;
    window.clearTimeout(toastTimer.current);
    set({ ...(u.pantry ?? {}), toast: null, undo: null });
    // A day of last week is not in the plan, so it goes back by itself.
    const back = u.past;
    if (back) void api.createMealplan(conn(), back.iso, back.recipeId).then(() => applyPlan(u.plan ?? ref.current.plan, null)).catch((e) => onError(e, 'Het weekplan kon niet in Mealie worden opgeslagen'));
    else if (u.plan) void applyPlan(u.plan, null);
    if (u.favs) void setFavs(u.favs);
    u.run?.();
  }, [set, applyPlan, setFavs, conn, onError]);

  const snap = useCallback((): Undo => {
    const st = ref.current;
    return { pantry: { have: st.have, out: st.out, life: st.life, extra: st.extra, gone: st.gone, staples: st.staples, picked: st.picked, bought: st.bought, dismissed: st.dismissed, added: st.added } };
  }, []);

  const foods = useMemo<Food[]>(() => foodsOf(s.recipes), [s.recipes]);
  const labels = useMemo(() => new Map(foods.map((f) => [f.k, f.label])), [foods]);
  const lab = useCallback((k: string) => labels.get(k) ?? k.charAt(0).toUpperCase() + k.slice(1), [labels]);
  const byId = useMemo(() => new Map(s.recipes.map((r) => [r.id, r])), [s.recipes]);

  const say2 = useCallback((what: string) => say(what), [say]);
  bindCounter(s.token, s.owner?.userId ?? '', byId, say2);

  const tags = useMemo(() => {
    const m = new Map<string, number>();
    s.recipes.forEach((r) => r.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'nl'));
  }, [s.recipes]);
  const tagName = useMemo(() => new Map(tags.map(([t]) => [t.toLowerCase(), t])), [tags]);
  // The design's meal pills and filter chips, as far as Mealie has those tags.
  const meals = useMemo(() => MEALS.map((m) => tagName.get(m.toLowerCase())).filter((t): t is string => !!t), [tagName]);
  const filters = useMemo(() => {
    const own = FILTERS.map((f) => tagName.get(f.toLowerCase())).filter((t): t is string => !!t);
    if (own.length >= 3) return own;
    const extra = tags.map(([t]) => t).filter((t) => !isMealType(t) && !own.includes(t));
    return [...own, ...extra].slice(0, 6);
  }, [tagName, tags]);

  const cooked = useCallback(
    (r: Recipe) => {
      const u = snap();
      cookedNow.current.set(r.id, isoOf(new Date()));
      set((st) => ({ ...consumeIngs(st, r.ings.map((i) => i.k)), picked: st.picked === r.id ? null : st.picked, recipes: st.recipes.map((x) => (x.id === r.id ? { ...x, made: isoOf(new Date()) } : x)) }));
      const c = conn();
      const at = new Date();
      const send = () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', hidden);
        api.markLastMade(c, r.slug, at).catch((err) => onError(err, 'Mealie kon niet bijwerken wanneer je dit voor het laatst kookte'));
      };
      const hidden = () => document.visibilityState === 'hidden' && send();
      const timer = window.setTimeout(send, MADE_DELAY_MS);
      document.addEventListener('visibilitychange', hidden);
      say(`${r.t} gekookt · gebruikte ingrediënten opgeruimd`, { ...u, run: () => {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', hidden);
        cookedNow.current.delete(r.id);
        set((st) => ({ recipes: st.recipes.map((x) => (x.id === r.id ? { ...x, made: r.made } : x)) }));
      } });
    },
    [snap, set, say, conn, onError],
  );

  const go = useCallback(
    (tab: Tab, q?: string, waardes?: boolean) => {
      const pane = document.querySelector('.content');
      const from = ref.current;
      // Back on a screen you find it as you left it; its own tab once more goes to its first page, at the top.
      if (from.tab === tab) pane?.scrollTo({ top: 0 });
      else if (!Object.entries(from.pg).some(([k, v]) => k !== 'day' && k !== 'sug' && k !== 'next' && v != null) && !from.settings && !from.waardes && !from.planFor) tabScroll[from.tab] = pane?.scrollTop ?? 0;
      set((st) => ({
        tab,
        origin: null,
        waardes: !!waardes,
        settings: false,
        planFor: null,
        pg: st.tab === tab ? {} : { day: st.pg.day },
        qs: q !== undefined ? { ...st.qs, [tab]: q } : st.qs,
        open: tab !== 'suggesties' && !desktop ? null : st.open,
      }));
    },
    [set, desktop],
  );

  // Logging out ends the access everywhere: what was not sent goes out first, then the token is withdrawn in
  // Mealie and everything of yours leaves this device. Without a connection that can't be done, so then
  // you are told, and logging out once more only clears the device.
  const alone = useRef(false);
  const leaving = useRef(false);
  const logout = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    const { token, tokenId } = ref.current;
    let revoked = false;
    try {
      const late = new Promise<never>((_, no) => window.setTimeout(() => no(new Error('late')), 6000));
      const all = async () => {
        await sync();
        const st = ref.current;
        if (canSync() && st.token && !isEmpty(diff(pick(st.syncBase ?? {}), pick(st)))) await sync();
        if (!(await resendCounter()) && hasUnsent() && ref.current.token) throw new Error('unsent');
        return api.revokeToken({ ...conn(), token }, tokenId);
      };
      revoked = await Promise.race([all(), late]);
    } catch {
      if (!alone.current && ref.current.token) {
        alone.current = true;
        leaving.current = false;
        say('Geen verbinding, dus je toegang kan nog niet worden ingetrokken. Nog eens afmelden maakt alleen dit apparaat leeg');
        return;
      }
    }
    leaving.current = false;
    alone.current = false;
    forgetCounter();
    forgetAll();
    forgetRecipes();
    saver.known({});
    set({
      ...pick({}), token: '', tokenId: null, syncBase: null, owner: null, self: null, recipes: [], favs: [], plan: {}, past: [], dinner: null,
      undo: null, toast: null, open: null, planFor: null, pg: {}, qs: {}, cookWith: [], tags: [], onb: {}, settings: false, screen: 'connect',
      connectError: revoked ? '' : 'Dit apparaat is afgemeld, maar het token kon niet worden ingetrokken. Verwijder het in Mealie onder Profiel › API-tokens.',
    });
  }, [set, sync, canSync, conn, say, saver]);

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
    meals,
    filters,
    favs: s.favs,
    setFavs,
    cooked,
    go,
    logout,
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
