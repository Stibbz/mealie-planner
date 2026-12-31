import type { Recipe } from './model';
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

/** Logging out: the recipes go off this device too. */
export function forgetRecipes() {
  try {
    localStorage.removeItem(RECIPES_KEY);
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
