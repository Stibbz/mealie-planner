// Saving the week plan: only the days that differ are written to Mealie.
export type Plan = Record<number, { recipeId: string; entryId?: number }>;
interface PlanApi {
  remove: (entryId: number) => Promise<unknown>;
  create: (iso: string, recipeId: string) => Promise<{ id?: number } | unknown>;
}

/** `prev` follows along: afterwards, also when it stops halfway, it says what Mealie has. */
export async function savePlan(prev: Plan, next: Plan, isos: string[], mealie: PlanApi) {
  for (let d = 0; d < isos.length; d++) {
    const a = prev[d];
    const b = next[d];
    if (a?.recipeId === b?.recipeId) continue;
    if (a?.entryId != null) await mealie.remove(a.entryId);
    delete prev[d];
    if (!b) continue;
    const made = (await mealie.create(isos[d], b.recipeId)) as { id?: number } | undefined;
    prev[d] = { recipeId: b.recipeId, entryId: made?.id };
  }
}

/**
 * Saves changes one after the other, each starting from what Mealie has by then. A change made while
 * the one before is still on its way would otherwise be compared with a plan that is not saved yet,
 * and leave a day with two recipes.
 */
export function createPlanSaver() {
  let have: Plan = {};
  let tail: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  let version = 0;
  return {
    /** What Mealie answered. */
    known: (p: Plan) => void (have = { ...p }),
    have: (): Plan => ({ ...have }),
    busy: () => waiting > 0,
    /** Goes up with every change, so an answer asked for before it can be told apart. */
    version: () => version,
    save(next: Plan, isos: string[], mealie: PlanApi): Promise<void> {
      waiting++;
      version++;
      const run = tail.then(() => savePlan(have, next, isos, mealie)).finally(() => waiting--);
      tail = run.catch(() => undefined);
      return run;
    },
  };
}
