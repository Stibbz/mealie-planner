// Saving the week plan: only the days that differ are written to Mealie.
export type Plan = Record<number, { recipeId: string; entryId?: number }>;
/** An entry of Mealie's meal plan, as far as the app uses it. */
export interface PlanEntry { id: number; date: string; entryType: string; recipeId?: string | null }
/** A recipe planned on a day that has passed. */
export interface PastPlan { iso: string; recipeId: string; entryId: number }
const back = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00`);
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** From where the plan is fetched: this week's Monday, or six days back for what is late. */
export const planStart = (monday: string, today: string) => [monday, back(today, 6)].sort()[0];

/** What Mealie answered as the app shows it. A dinner goes before anything else planned that day. */
export function readPlan(all: PlanEntry[], isos: string[], today: string): { plan: Plan; past: PastPlan[]; dinner: Record<string, string> } {
  const rank = (t: string) => (t === 'dinner' ? 0 : 1);
  const entries = all.filter((e) => e.recipeId).sort((a, b) => a.date.localeCompare(b.date) || rank(a.entryType) - rank(b.entryType));
  const dinner: Record<string, string> = {};
  for (const e of entries) if (e.entryType === 'dinner') dinner[e.date] ??= e.recipeId!;
  const plan: Plan = {};
  for (const e of entries) {
    const d = isos.indexOf(e.date);
    if (d >= 0 && !plan[d]) plan[d] = { recipeId: e.recipeId!, entryId: e.id };
  }
  const past = entries
    .filter((e, i) => e.date < today && e.date >= back(today, 6) && entries.findIndex((x) => x.date === e.date) === i)
    .map((e) => ({ iso: e.date, recipeId: e.recipeId!, entryId: e.id }));
  return { plan, past, dinner };
}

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
