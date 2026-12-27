import { favoriteIds, getRecipe, listRecipes, type Conn } from './mealie';
import { madeOn, normalize, stampOf, type Recipe } from './model';

// Summaries carry no ingredients, so every recipe needs its own detail call.
// Only recipes whose update stamp changed since the cached copy are refetched.
export async function syncRecipes(conn: Conn, cached: Recipe[]): Promise<{ recipes: Recipe[]; favs: string[] }> {
  const [summaries, favs] = await Promise.all([listRecipes(conn), favoriteIds(conn).catch(() => [] as string[])]);
  const bySlug = new Map(cached.map((r) => [r.slug, r]));
  const out: Recipe[] = new Array(summaries.length);
  const todo: number[] = [];
  summaries.forEach((s, i) => {
    const c = bySlug.get(s.slug);
    if (c && c.stamp && c.stamp === stampOf(s)) out[i] = c.made === madeOn(s.lastMade) ? c : { ...c, made: madeOn(s.lastMade) };
    else todo.push(i);
  });
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const i = todo[next++];
      out[i] = normalize(await getRecipe(conn, summaries[i].slug));
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, todo.length) }, worker));
  return { recipes: out.sort((a, b) => a.t.localeCompare(b.t, 'nl')), favs };
}
