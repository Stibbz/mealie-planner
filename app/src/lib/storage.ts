import type { Recipe } from './model';
import type { PlanEntry } from './plan';
import type { Owner, Shared } from './shared';

const KEY = 'keukenkast:v1';
// v3: a food that is in a recipe twice has both amounts.
const RECIPES_KEY = 'keukenkast:recipes:v3';
try {
  localStorage.removeItem('keukenkast:recipes:v2');
} catch {
  /* nothing stored */
}

export interface Saved extends Shared {
  server: string;
  token: string;
  /** Mealie's id of that token when this app made it at login, to withdraw it when you log out. */
  tokenId: number | null;
  groupSlug: string;
  syncBase: Shared | null;
  owner: Owner | null;
}

export function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
  } catch {
    return {};
  }
}

export function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode or quota: state just won't survive a reload */
  }
}

// The last week plan Mealie gave, for opening without a connection.
const PLAN_KEY = 'keukenkast:plan:v1';
export function savePlanCopy(server: string, entries: PlanEntry[]) {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify({ server, entries: entries.map(({ id, date, entryType, recipeId }) => ({ id, date, entryType, recipeId })) }));
  } catch {
    /* ignore */
  }
}
export function loadPlanCopy(server: string): PlanEntry[] | null {
  try {
    const c = JSON.parse(localStorage.getItem(PLAN_KEY) ?? 'null') as { server: string; entries: PlanEntry[] } | null;
    return c && c.server === server ? c.entries : null;
  } catch {
    return null;
  }
}

/** Logging out: the recipes and the plan go off this device too. */
export function forgetRecipes() {
  try {
    localStorage.removeItem(RECIPES_KEY);
    localStorage.removeItem(PLAN_KEY);
  } catch {
    /* nothing stored */
  }
}

export interface RecipeCache {
  server: string;
  recipes: Recipe[];
  favs: string[];
}

export function loadRecipes(server: string): RecipeCache | null {
  try {
    const c = JSON.parse(localStorage.getItem(RECIPES_KEY) ?? 'null') as RecipeCache | null;
    return c && c.server === server ? c : null;
  } catch {
    return null;
  }
}

export function saveRecipes(c: RecipeCache) {
  try {
    localStorage.setItem(RECIPES_KEY, JSON.stringify(c));
  } catch {
    /* ignore */
  }
}
