// Thin client for the Mealie REST API (v2+, households). Calls go through the
// same-origin proxy (/mealie) when the server is the configured one, and
// straight to the server otherwise.
import { inTime } from './intime';
import type { Patch, Remote } from './shared';

export class MealieError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export interface Conn {
  base: string;
  token: string;
}

export function normalizeServer(raw: string): string {
  let s = raw.trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s;
}

export function apiBase(server: string, configured: string): string {
  return normalizeServer(server) === normalizeServer(configured) ? '/mealie' : normalizeServer(server);
}

async function call<T>(conn: Conn, path: string, init: RequestInit = {}): Promise<T> {
  let res: { status: number; ok: boolean; text: string };
  try {
    res = await inTime(async (signal) => {
      const r = await fetch(conn.base + path, {
        ...init,
        signal,
        headers: {
          Accept: 'application/json',
          ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
          ...(conn.token ? { Authorization: `Bearer ${conn.token}` } : {}),
          ...init.headers,
        },
      });
      return { status: r.status, ok: r.ok, text: r.ok ? await r.text() : '' };
    });
  } catch {
    throw new MealieError('unreachable', 0);
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) throw new MealieError('unreachable', 0);
  if (!res.ok) throw new MealieError(`HTTP ${res.status}`, res.status);
  return (res.text ? JSON.parse(res.text) : undefined) as T;
}

export async function login(base: string, username: string, password: string): Promise<string> {
  const body = new URLSearchParams({ username, password, remember_me: 'true' });
  let res: Response;
  try {
    res = await fetch(base + '/api/auth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body,
    });
  } catch {
    throw new MealieError('unreachable', 0);
  }
  if (res.status >= 502) throw new MealieError('unreachable', 0);
  if (!res.ok) throw new MealieError(`HTTP ${res.status}`, res.status);
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

// Session tokens expire after a couple of days; an API token lasts years and can
// be revoked in the Mealie profile.
export async function createApiToken(c: Conn): Promise<{ token: string; id: number | null }> {
  const name = `Foodplanner ${new Date().toISOString().slice(0, 10)}`;
  const res = await call<{ token: string; id?: number }>(c, '/api/users/api-tokens', { method: 'POST', body: JSON.stringify({ name }) });
  return { token: res.token, id: res.id ?? null };
}

/** The name inside a token this app made at login; a session token or one you pasted yourself gives null. */
export function ownTokenName(token: string): string | null {
  try {
    const p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { long_token?: boolean; name?: string };
    return p.long_token && /^(Foodplanner|Keukenkast) \d{4}-\d\d-\d\d$/.test(p.name ?? '') ? p.name! : null;
  } catch {
    return null;
  }
}

/**
 * Withdraws the token this app made at login. Logins from before its id was kept are found by name, if only
 * one has that name. False when it still works afterwards and you have to remove it in Mealie yourself.
 */
export async function revokeToken(c: Conn, id: number | null): Promise<boolean> {
  try {
    if (id == null) {
      const name = ownTokenName(c.token);
      if (!name) return true;
      const same = ((await getSelf(c)).tokens ?? []).filter((t) => t.name === name);
      if (same.length !== 1) return false;
      id = same[0].id;
    }
    await call<unknown>(c, `/api/users/api-tokens/${id}`, { method: 'DELETE' });
    return true;
  } catch (e) {
    // Withdrawn or expired already.
    if (e instanceof MealieError && (e.status === 401 || e.status === 404)) return true;
    if (e instanceof MealieError && e.status > 0) return false;
    throw e;
  }
}

export interface MealieUser {
  id: string;
  username?: string;
  fullName?: string;
  groupSlug?: string;
  tokens?: { id: number; name: string }[] | null;
}

export const getSelf = (c: Conn) => call<MealieUser>(c, '/api/users/self');

interface Named {
  id?: string;
  name: string;
  pluralName?: string | null;
  abbreviation?: string | null;
  useAbbreviation?: boolean;
}

export interface RecipeSummary {
  id: string;
  slug: string;
  name: string;
  image?: string | null;
  totalTime?: string | null;
  prepTime?: string | null;
  performTime?: string | null;
  cookTime?: string | null;
  recipeServings?: number | null;
  recipeYield?: string | null;
  tags?: { name: string }[];
  dateUpdated?: string | null;
  updatedAt?: string | null;
  updateAt?: string | null;
  lastMade?: string | null;
}

export interface RecipeFull extends RecipeSummary {
  recipeIngredient: {
    quantity?: number | null;
    unit?: Named | null;
    food?: (Named & { label?: { name: string } | null }) | null;
    note?: string | null;
  }[];
  recipeInstructions: { title?: string | null; text: string }[];
}

interface Page<T> {
  items: T[];
}

export async function listRecipes(c: Conn): Promise<RecipeSummary[]> {
  const page = await call<Page<RecipeSummary>>(c, '/api/recipes?page=1&perPage=-1&orderBy=name&orderDirection=asc');
  return page.items;
}

export const getRecipe = (c: Conn, slug: string) => call<RecipeFull>(c, `/api/recipes/${encodeURIComponent(slug)}`);

export async function favoriteIds(c: Conn): Promise<string[]> {
  const res = await call<{ ratings: { recipeId: string; isFavorite: boolean }[] }>(c, '/api/users/self/ratings');
  return res.ratings.filter((r) => r.isFavorite).map((r) => r.recipeId);
}

export interface MealPlanEntry {
  id: number;
  date: string;
  entryType: string;
  recipeId?: string | null;
}

export async function getMealplans(c: Conn, start: string, end: string): Promise<MealPlanEntry[]> {
  const page = await call<Page<MealPlanEntry>>(
    c,
    `/api/households/mealplans?start_date=${start}&end_date=${end}&page=1&perPage=-1`,
  );
  return page.items;
}

export const createMealplan = (c: Conn, date: string, recipeId: string) =>
  call<MealPlanEntry>(c, '/api/households/mealplans', {
    method: 'POST',
    body: JSON.stringify({ date, entryType: 'dinner', recipeId, title: '', text: '' }),
  });

export const deleteMealplan = (c: Conn, id: number) =>
  call<void>(c, `/api/households/mealplans/${id}`, { method: 'DELETE' });

// Mealie v2 keeps favourites as ratings; older versions have /favorites. Tried in that order.
export async function setFavorite(c: Conn, userId: string, slug: string, on: boolean) {
  try {
    await call<void>(c, `/api/users/${userId}/ratings/${encodeURIComponent(slug)}`, { method: 'POST', body: JSON.stringify({ isFavorite: on }) });
  } catch (e) {
    if (!(e instanceof MealieError) || (e.status !== 404 && e.status !== 405)) throw e;
    await call<void>(c, `/api/users/${userId}/favorites/${encodeURIComponent(slug)}`, { method: on ? 'POST' : 'DELETE' });
  }
}

/** `keepalive`: it is also sent when the app is being closed. */
export const markLastMade = (c: Conn, slug: string, at: Date) =>
  call<void>(c, `/api/recipes/${encodeURIComponent(slug)}/last-made`, {
    method: 'PATCH',
    keepalive: true,
    body: JSON.stringify({ timestamp: at.toISOString() }),
  });

export interface ShopItemIn {
  foodId?: string;
  unitId?: string;
  quantity?: number;
  note?: string;
}

export async function sendToShoppingList(c: Conn, items: ShopItemIn[]): Promise<string> {
  const lists = await call<Page<{ id: string; name: string }>>(c, '/api/households/shopping/lists?page=1&perPage=-1');
  let list = lists.items[0];
  if (!list) list = await call(c, '/api/households/shopping/lists', { method: 'POST', body: JSON.stringify({ name: 'Foodplanner' }) });
  await call(c, '/api/households/shopping/items/create-bulk', {
    method: 'POST',
    body: JSON.stringify(items.map((i) => ({ shoppingListId: list.id, isFood: !!i.foodId, ...i }))),
  });
  return list.name;
}

// Served by this app, not by Mealie.
export const getState = (token: string) => call<Remote>({ base: '', token }, '/api/state', { cache: 'no-store' });

export const patchState = (token: string, patch: Patch) =>
  call<Remote>({ base: '', token }, '/api/state', { method: 'PATCH', body: JSON.stringify(patch) });

export interface Macros {
  kcal: number | null;
  protein: number | null;
  carb: number | null;
  fat: number | null;
  satfat?: number | null;
  sugar?: number | null;
  fiber?: number | null;
  salt?: number | null;
}

export type FoodSourceName = 'manual' | 'ah' | 'nevo' | 'yazio';

export interface QueueItem extends Macros {
  id: number;
  name: string;
  brand: string | null;
  class: string;
  times_logged: number;
  review_state: 'pending' | 'confirmed' | 'rejected';
  default_grams: number | null;
  macro_source: FoodSourceName | null;
  matched_as: string | null;
  is_substitute: number | null;
  approved?: number | null;
  match_score: number | null;
  macro_delta: number | null;
  candidates: number;
  merged_count?: number;
  variants?: number;
  reason?: string;
}

export interface FoodSourceRow extends Macros {
  source: FoodSourceName;
  source_ref: string | null;
  source_name: string | null;
  basis_unit: string | null;
  sales_unit_size: string | null;
  gtin: string | null;
  match_status: string | null;
  match_score: number | null;
  macro_delta: number | null;
  is_substitute: number;
  approved: number;
  favorite?: number;
  brand?: string | null;
  unsatfat?: number | null;
  serving_g?: number | null;
  edited?: number;
  member_id: number;
  vs_yazio?: { kcal: number | null; protein: number | null; carb: number | null; fat: number | null };
}

export interface CandidateRow extends Macros {
  source: FoodSourceName;
  source_ref: string;
  title: string;
  category: string | null;
  score: number | null;
  basis_unit: string | null;
}

export interface PortionRow {
  source: string;
  name: string;
  grams: number;
  is_usda_shape: number;
  is_suspect: number;
}

export interface MemberRow {
  id: number;
  name: string;
  brand: string | null;
  times_logged: number;
}

export interface FoodDetail {
  food: QueueItem & { note: string | null; base_unit: string };
  members: MemberRow[];
  sources: FoodSourceRow[];
  portions: PortionRow[];
  candidates: CandidateRow[];
}

export interface MergeGroup {
  rootId: number;
  total: number;
  warn: boolean;
  members: { id: number; name: string; brand: string | null; times_logged: number; kcal: number | null; warn: boolean }[];
}

export interface MergeSuggestions {
  groups: MergeGroup[];
  refused: { a: { id: number; name: string; kcal: number | null }; b: { id: number; name: string; kcal: number | null }; score: number; ratio: number }[];
}

export interface NutritionSummary {
  foods: number;
  logs: number;
  confirmedFoods: number;
  confirmedLogs: number;
  byReason: Record<string, { foods: number; logs: number }>;
  mergedAway?: number;
  nevoLoaded: boolean;
}

export type FoodAction =
  | { action: 'confirm'; source: FoodSourceName; source_ref: string | null }
  | { action: 'manual'; label?: string; macros: Record<string, string | number | null> }
  | { action: 'approve'; source: FoodSourceName; source_ref: string | null }
  | { action: 'unapprove'; source: FoodSourceName; source_ref: string | null }
  | { action: 'favorite'; source: FoodSourceName; source_ref: string | null }
  | { action: 'unfavorite'; source: FoodSourceName; source_ref: string | null }
  | { action: 'remove'; source: FoodSourceName; source_ref: string | null }
  | {
      action: 'add';
      title: string;
      brand: string;
      macros: Record<string, string | number | null>;
      ah_id?: number | null;
      sales_unit_size?: string | null;
      gtin?: string | null;
    }
  | { action: 'merge'; ids: number[] }
  | { action: 'unmerge'; member_id: number }
  | { action: 'reject' }
  | { action: 'reopen' }
  | { action: 'grams'; grams: number | null }
  | { action: 'note'; note: string | null };

export const getNutritionSummary = (token: string) =>
  call<NutritionSummary>({ base: '', token }, '/api/nutrition/summary', { cache: 'no-store' });

export const getNutritionQueue = (token: string, state: string, limit: number, offset: number) =>
  call<{ items: QueueItem[]; limit: number; offset: number }>(
    { base: '', token },
    `/api/nutrition/queue?state=${encodeURIComponent(state)}&limit=${limit}&offset=${offset}`,
    { cache: 'no-store' },
  );

export const getMergeSuggestions = (token: string) =>
  call<MergeSuggestions>({ base: '', token }, '/api/nutrition/merges', { cache: 'no-store' });

export const getNutritionFood = (token: string, id: number) =>
  call<FoodDetail>({ base: '', token }, `/api/nutrition/food/${id}`, { cache: 'no-store' });

export const actOnFood = (token: string, id: number, body: FoodAction) =>
  call<FoodDetail>({ base: '', token }, `/api/nutrition/food/${id}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const imageUrl = (base: string, id: string, size: 'min-original' | 'original') =>
  `${base}/api/media/recipes/${id}/images/${size}.webp`;

export interface AhProduct extends Macros {
  id: number;
  title: string;
  brand: string | null;
  sales_unit_size: string | null;
  gtin?: string | null;
  category: string | null;
  has_nutrition: boolean;
  basis_unit?: 'g' | 'ml';
}

export const searchAhProducts = (token: string, q: string) =>
  call<{ items: AhProduct[] }>({ base: '', token }, `/api/nutrition/ah?q=${encodeURIComponent(q)}`, {
    cache: 'no-store',
  });
