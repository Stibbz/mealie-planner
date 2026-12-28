// Saving the week plan: only the days that differ are written to Mealie.
export type Plan = Record<number, { recipeId: string; entryId?: number }>;

export async function savePlan(prev: Plan, next: Plan, isos: string[], mealie: {
  remove: (entryId: number) => Promise<unknown>;
  create: (iso: string, recipeId: string) => Promise<unknown>;
}) {
  for (let d = 0; d < isos.length; d++) {
    const a = prev[d];
    const b = next[d];
    if (a?.recipeId === b?.recipeId) continue;
    if (a?.entryId != null) await mealie.remove(a.entryId);
    if (b) await mealie.create(isos[d], b.recipeId);
  }
}
