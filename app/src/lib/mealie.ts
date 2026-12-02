// Thin client for the Mealie REST API (v2+, households). Calls go through the
// same-origin nginx proxy (/mealie) when the server is the configured one, and
// straight to the server otherwise.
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
  let res: Response;
  try {
    res = await fetch(conn.base + path, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...(conn.token ? { Authorization: `Bearer ${conn.token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new MealieError('unreachable', 0);
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) throw new MealieError('unreachable', 0);
  if (!res.ok) throw new MealieError(`HTTP ${res.status}`, res.status);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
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
export async function createApiToken(c: Conn): Promise<string> {
  const name = `Keukenkast ${new Date().toISOString().slice(0, 10)}`;
  const res = await call<{ token: string }>(c, '/api/users/api-tokens', { method: 'POST', body: JSON.stringify({ name }) });
  return res.token;
}

export interface MealieUser {
  id: string;
  username?: string;
  groupSlug?: string;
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
}

export interface RecipeFull extends RecipeSummary {
  recipeIngredient: {
    quantity?: number | null;
    unit?: Named | null;
    food?: Named | null;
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

export const markLastMade = (c: Conn, slug: string) =>
  call<void>(c, `/api/recipes/${encodeURIComponent(slug)}/last-made`, {
    method: 'PATCH',
    body: JSON.stringify({ timestamp: new Date().toISOString() }),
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
  if (!list) list = await call(c, '/api/households/shopping/lists', { method: 'POST', body: JSON.stringify({ name: 'Keukenkast' }) });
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

export const imageUrl = (base: string, id: string, size: 'min-original' | 'original') =>
  `${base}/api/media/recipes/${id}/images/${size}.webp`;
