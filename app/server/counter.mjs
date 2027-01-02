// Caloriënteller storage and the product lookups it needs. Lives in the same
// SQLite database as the nutrition data (foods.db); its tables come from
// migrations.mjs. All plan data is per Mealie user.
import { follow } from './migrations.mjs';
import { nameSimilarity, NutritionError, simTokens } from './nutrition.mjs';

const MEALS = new Set(['ontbijt', 'lunch', 'diner', 'snack']);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MATCH_MIN = 0.72;

/** A day that exists: 2026-02-30 has the right shape but is none. */
const isDay = (v) => DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00Z`)) && new Date(`${v}T00:00Z`).toISOString().slice(0, 10) === v;

/** Plain water, also as recipes write it: "Warm water", "Water voor de rijst". */
export const isWater = (label) => /^((lauw)?warm|heet|koud|kokend|lauw)?\s*water(\s+voor\s.+)?$/i.test(label.trim());

export class CounterError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bad = (msg) => {
  throw new CounterError(400, msg);
};
const num = (v, field, { min = 0, max = 100000, nullable = false } = {}) => {
  if (v == null || v === '') {
    if (nullable) return null;
    bad(`${field} is required`);
  }
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) bad(`bad ${field}`);
  return n;
};
const text = (v, field, max, nullable = false) => {
  if (v == null || v === '') {
    if (nullable) return null;
    bad(`${field} is required`);
  }
  if (typeof v !== 'string') bad(`bad ${field}`);
  return v.slice(0, max);
};
const numMap = (v, field) => {
  if (v == null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) bad(`bad ${field}`);
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 200)) {
    if (k === '__proto__') continue;
    out[k.slice(0, 200)] = num(x, field);
  }
  return out;
};
const strMap = (v, field) => {
  if (v == null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) bad(`bad ${field}`);
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 200)) {
    if (k === '__proto__') continue;
    if (typeof x !== 'string') bad(`bad ${field}`);
    out[k.slice(0, 200)] = x.slice(0, 200);
  }
  return out;
};
const json = (s, fallback) => {
  try {
    return s == null ? fallback : JSON.parse(s);
  } catch {
    return fallback;
  }
};

/**
 * Energy from the macros (carbs and protein 4 kcal/g, fat 9) must fit the kcal
 * on the label. Labels round, so a little slack is allowed.
 */
export function macroEnergyError({ kcal, carb, protein, fat, sugar, satfat, unsatfat }) {
  const e = carb * 4 + protein * 4 + fat * 9;
  if (e > kcal * 1.1 + 10) return `macros give ${Math.round(e)} kcal, more than ${kcal}`;
  if (sugar != null && sugar > carb) return 'sugar is more than carbs';
  if ((satfat ?? 0) + (unsatfat ?? 0) > fat + 0.05) return 'fats add up to more than fat';
  return null;
}

export function createCounter(db, nutrition) {
  const q = {
    target: db.prepare('SELECT kcal, carb, protein, fat FROM counter_target WHERE user_id = ?'),
    putTarget: db.prepare(`INSERT INTO counter_target (user_id, kcal, carb, protein, fat) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET kcal = excluded.kcal, carb = excluded.carb, protein = excluded.protein,
        fat = excluded.fat, updated_at = datetime('now')`),
    entries: db.prepare(`SELECT * FROM counter_entry WHERE user_id = ? AND day BETWEEN ? AND ? ORDER BY day, meal, pos, rowid`),
    // Everything you ever had at each meal, most recent first.
    before: db.prepare(`SELECT meal, recipe_id, food_key, food_label, MIN(day) AS first, MAX(day) AS last FROM counter_entry
      WHERE user_id = ? GROUP BY meal, recipe_id, food_key ORDER BY last DESC`),
    since: db.prepare('SELECT MIN(day) AS day FROM counter_entry WHERE user_id = ?'),
    days: db.prepare('SELECT day, week_recipe FROM counter_day WHERE user_id = ? AND day BETWEEN ? AND ?'),
    uses: db.prepare('SELECT recipe_id, amounts, made, eaten FROM counter_recipe_use WHERE user_id = ?'),
    ings: db.prepare('SELECT ing_key, variant, grams FROM counter_ingredient WHERE user_id = ?'),
    // Which products the meals of this user have, per ingredient.
    picked: db.prepare(`SELECT DISTINCT j.key AS k, j.value AS variant FROM counter_entry e, json_each(e.variants) j
      WHERE e.user_id = ? AND json_valid(e.variants)`),
    gone: db.prepare('SELECT food_id, source, source_ref, data FROM food_source_gone'),
    entryOwner: db.prepare('SELECT user_id FROM counter_entry WHERE id = ?'),
    putEntry: db.prepare(`INSERT INTO counter_entry
      (id, user_id, day, meal, pos, recipe_id, food_key, food_label, made, eaten, grams, amounts, variants, from_week, left_out)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET day = excluded.day, meal = excluded.meal, pos = excluded.pos,
        recipe_id = excluded.recipe_id, food_key = excluded.food_key, food_label = excluded.food_label,
        made = excluded.made, eaten = excluded.eaten, grams = excluded.grams, amounts = excluded.amounts,
        variants = excluded.variants, from_week = excluded.from_week, left_out = excluded.left_out, updated_at = datetime('now')
      WHERE counter_entry.user_id = excluded.user_id`),
    dropEntry: db.prepare('DELETE FROM counter_entry WHERE id = ? AND user_id = ?'),
    putDay: db.prepare(`INSERT INTO counter_day (user_id, day, week_recipe) VALUES (?,?,?)
      ON CONFLICT(user_id, day) DO UPDATE SET week_recipe = excluded.week_recipe`),
    putUse: db.prepare(`INSERT INTO counter_recipe_use (user_id, recipe_id, amounts, made, eaten) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id, recipe_id) DO UPDATE SET amounts = excluded.amounts, made = excluded.made,
        eaten = excluded.eaten, updated_at = datetime('now')`),
    putVariant: db.prepare(`INSERT INTO counter_ingredient (user_id, ing_key, variant) VALUES (?,?,?)
      ON CONFLICT(user_id, ing_key) DO UPDATE SET variant = excluded.variant, updated_at = datetime('now')`),
    putGrams: db.prepare(`INSERT INTO counter_ingredient (user_id, ing_key, grams) VALUES (?,?,?)
      ON CONFLICT(user_id, ing_key) DO UPDATE SET grams = excluded.grams, updated_at = datetime('now')`),
    lastVariant: db.prepare('SELECT variant FROM counter_ingredient WHERE user_id = ? AND ing_key = ?'),
    recipes: db.prepare('SELECT id, name, made, meal, ings, gone_at FROM counter_recipe WHERE user_id = ? ORDER BY created_at, rowid'),
    recipeOwner: db.prepare('SELECT user_id FROM counter_recipe WHERE id = ?'),
    recipeByName: db.prepare('SELECT id FROM counter_recipe WHERE user_id = ? AND lower(name) = lower(?) AND id != ? AND id != ? AND gone_at IS NULL'),
    dropRecipe: db.prepare("UPDATE counter_recipe SET gone_at = datetime('now') WHERE id = ? AND user_id = ?"),
    putRecipe: db.prepare(`INSERT INTO counter_recipe (id, user_id, name, made, meal, ings) VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, made = excluded.made, meal = excluded.meal,
        ings = excluded.ings, gone_at = NULL, updated_at = datetime('now') WHERE counter_recipe.user_id = excluded.user_id`),
  };

  const entryOut = (r) => ({
    id: r.id,
    day: r.day,
    meal: r.meal,
    pos: r.pos,
    ...(r.recipe_id
      ? { rid: r.recipe_id, made: r.made ?? 1, eaten: r.eaten ?? 1, amounts: json(r.amounts, {}), ...(r.left_out ? { out: json(r.left_out, []) } : {}) }
      : { k: r.food_key, label: r.food_label ?? r.food_key, grams: r.grams ?? 100 }),
    variants: json(r.variants, {}),
    fromWeek: !!r.from_week,
  });

  function load(userId, from, to) {
    if (!isDay(from) || !isDay(to)) bad('bad range');
    const t = q.target.get(userId);
    const lastUse = {};
    for (const u of q.uses.all(userId)) lastUse[u.recipe_id] = { amounts: json(u.amounts, {}), made: u.made, eaten: u.eaten };
    const lastVariant = {};
    const lastGrams = {};
    for (const i of q.ings.all(userId)) {
      if (i.variant) lastVariant[i.ing_key] = i.variant;
      if (i.grams != null) lastGrams[i.ing_key] = i.grams;
    }
    const before = {};
    for (const b of q.before.all(userId)) {
      const l = (before[b.meal] ??= []);
      if (l.length < 60) l.push({ ...(b.recipe_id ? { rid: b.recipe_id } : { k: b.food_key, label: b.food_label ?? b.food_key }), first: b.first });
    }
    const weekRid = {};
    for (const d of q.days.all(userId, from, to)) weekRid[d.day] = d.week_recipe;
    return {
      targets: t ? { kcal: t.kcal, c: t.carb, p: t.protein, f: t.fat } : null,
      entries: q.entries.all(userId, from, to).map(entryOut),
      weekRid,
      lastUse,
      lastVariant,
      lastGrams,
      before,
      since: q.since.get(userId)?.day ?? null,
      recipes: q.recipes.all(userId).map((r) => ({ id: r.id, name: r.name, made: r.made, meal: r.meal, ings: json(r.ings, []), ...(r.gone_at ? { gone: true } : {}) })),
    };
  }

  // A recipe of your own: name, portions and ingredients with grams. Ingredient keys are the
  // same keys the counter uses for loose products, so the product pick is shared.
  // A changed recipe is saved as a new one that `replaces` the old; the old one stays for the meals it is in.
  function putRecipe(userId, b) {
    const id = text(b.id, 'id', 64);
    if (!/^own-[\w-]+$/.test(id)) bad('bad id');
    const owner = q.recipeOwner.get(id);
    if (owner && owner.user_id !== userId) throw new CounterError(403, 'not your recipe');
    const name = text(typeof b.name === 'string' ? b.name.trim() : b.name, 'name', 120);
    const replaces = text(b.replaces, 'replaces', 64, true);
    const variants = strMap(b.variants, 'variants');
    if (q.recipeByName.get(userId, name, id, replaces ?? '')) throw new CounterError(409, 'name in use');
    if (b.meal != null && !MEALS.has(b.meal)) bad('bad meal');
    if (!Array.isArray(b.ings) || b.ings.length < 1 || b.ings.length > 60) bad('bad ings');
    const seen = new Set();
    const ings = b.ings.map((i) => {
      const k = text(i?.k, 'ing key', 200);
      if (seen.has(k)) bad('duplicate ingredient');
      seen.add(k);
      return { k, label: text(i.label ?? k, 'ing label', 200), q: num(i.q, 'ing amount', { max: 10000 }) };
    });
    const made = num(b.made ?? 1, 'made', { min: 0.25, max: 100 });
    db.exec('BEGIN');
    try {
      q.putRecipe.run(id, userId, name, made, b.meal ?? null, JSON.stringify(ings));
      if (replaces) q.dropRecipe.run(replaces, userId);
      for (const [ing, v] of Object.entries(variants)) q.putVariant.run(userId, ing, v);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return { id, name, made: b.made ?? 1, meal: b.meal ?? null, ings };
  }

  /** Out of your recipes, but kept for the meals it is in. Saving it again brings it back. */
  function dropRecipe(userId, id) {
    q.dropRecipe.run(String(id), userId);
  }

  function putTargets(userId, b) {
    q.putTarget.run(userId, num(b.kcal, 'kcal', { min: 1, max: 20000 }), num(b.c, 'c', { max: 5000 }),
      num(b.p, 'p', { max: 5000 }), num(b.f, 'f', { max: 5000 }));
  }

  // Saving an entry also makes it the default: the recipe's amounts for next
  // time, and per ingredient the product picked (shared across recipes).
  function putEntry(userId, b) {
    const id = text(b.id, 'id', 64);
    if (!/^[\w-]+$/.test(id)) bad('bad id');
    const owner = q.entryOwner.get(id);
    if (owner && owner.user_id !== userId) throw new CounterError(403, 'not your entry');
    const day = text(b.day, 'day', 10);
    if (!isDay(day)) bad('bad day');
    if (!MEALS.has(b.meal)) bad('bad meal');
    const rid = text(b.rid, 'rid', 64, true);
    const k = rid ? null : text(b.k, 'k', 200);
    const variants = strMap(b.variants, 'variants');
    const amounts = rid ? numMap(b.amounts, 'amounts') : null;
    const made = rid ? num(b.made ?? 1, 'made', { min: 0.25, max: 100 }) : null;
    const eaten = rid ? num(b.eaten ?? 1, 'eaten', { min: 0, max: 100 }) : null;
    if (b.out != null && (!Array.isArray(b.out) || b.out.length > 200)) bad('bad out');
    const out = rid && b.out?.length ? b.out.map((x) => text(x, 'out', 200)) : null;
    const grams = rid ? null : num(b.grams, 'grams', { max: 10000 });
    db.exec('BEGIN');
    try {
      q.putEntry.run(id, userId, day, b.meal, num(b.pos ?? 0, 'pos', { min: -1e9, max: 1e12 }), rid, k,
        rid ? null : text(b.label, 'label', 200, true), made, eaten, grams,
        amounts ? JSON.stringify(amounts) : null, JSON.stringify(variants), b.fromWeek ? 1 : 0,
        out ? JSON.stringify(out) : null);
      if (b.remember !== false) {
        for (const [ing, v] of Object.entries(variants)) if (!isGone(v)) q.putVariant.run(userId, ing, v);
        if (rid) q.putUse.run(userId, rid, JSON.stringify(amounts), made, eaten);
        else q.putGrams.run(userId, k, grams);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function dropEntry(userId, id) {
    q.dropEntry.run(String(id), userId);
  }

  function putDay(userId, b) {
    const day = text(b.day, 'day', 10);
    if (!isDay(day)) bad('bad day');
    q.putDay.run(userId, day, text(b.weekRid ?? '', 'weekRid', 64, true) ?? '');
  }

  // ---------- products ----------

  const need = () => {
    if (!nutrition) throw new CounterError(503, 'no nutrition database');
  };
  const srcCols = nutrition ? new Set(db.prepare('PRAGMA table_info(food_source)').all().map((c) => c.name)) : new Set();
  const extra = `${srcCols.has('unsatfat') ? 's.unsatfat' : 'NULL AS unsatfat'}, ${srcCols.has('edited') ? 's.edited' : '0 AS edited'}, ${srcCols.has('serving_g') ? 's.serving_g' : 'NULL AS serving_g'}, ${srcCols.has('fits') ? 's.fits' : '0 AS fits'},`;
  const p = nutrition ? {
    roots: db.prepare(`SELECT f.id, f.name, f.brand,
        (SELECT SUM(g.times_logged) FROM food g WHERE g.id = f.id OR g.merged_into = f.id) AS logs
      FROM food f WHERE f.merged_into IS NULL`),
    rootOf: db.prepare('SELECT COALESCE(merged_into, id) AS root FROM food WHERE id = ?'),
    food: db.prepare('SELECT id, name, default_grams FROM food WHERE id = ?'),
    sources: db.prepare(`SELECT s.source, s.source_ref, s.source_name, s.brand, s.basis_unit,
        s.kcal, s.protein, s.carb, s.fat, s.sugar, s.fiber, s.satfat, s.gtin, ${extra}
        s.approved, s.favorite, s.is_substitute
      FROM food_source s JOIN food_root r ON r.food_id = s.food_id
      WHERE r.root_id = ? AND s.kcal IS NOT NULL
      ORDER BY s.favorite DESC, CASE s.source WHEN 'manual' THEN 0 WHEN 'ah' THEN 1 WHEN 'nevo' THEN 2 ELSE 3 END, s.id`),
    portion: db.prepare(`SELECT MIN(p.grams) g FROM food_portion p JOIN food_root r ON r.food_id = p.food_id
      WHERE r.root_id = ? AND p.grams > 0 AND p.is_suspect = 0`),
    hasNevo: db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='nevo_food'`),
    slugTaken: db.prepare('SELECT 1 FROM food WHERE slug = ?'),
    hasUnsat: srcCols.has('unsatfat'),
    editSource: srcCols.has('edited') ? db.prepare(`UPDATE food_source SET source_name = ?, brand = ?, kcal = ?, carb = ?,
        protein = ?, fat = ?, sugar = ?, fiber = ?, satfat = ?, unsatfat = ?, basis_unit = ?, edited = 1, approved = 1
      WHERE food_id IN (SELECT food_id FROM food_root WHERE root_id = ?) AND source = ? AND source_ref IS ?`) : null,
    setUnsat: null,
    setServing: srcCols.has('serving_g') ? db.prepare(`UPDATE food_source SET serving_g = ?
      WHERE food_id IN (SELECT food_id FROM food_root WHERE root_id = ?) AND source = ? AND source_ref IS ?`) : null,
    setFits: srcCols.has('fits') ? db.prepare(`UPDATE food_source SET fits = ?
      WHERE food_id IN (SELECT food_id FROM food_root WHERE root_id = ?) AND source = ? AND source_ref IS ?`) : null,
    rowsOf: db.prepare(`SELECT s.id, s.food_id FROM food_source s JOIN food_root r ON r.food_id = s.food_id
      WHERE r.root_id = ? AND s.source = ? AND s.source_ref IS ?`),
    members: db.prepare('SELECT food_id AS id FROM food_root WHERE root_id = ?'),
    moveRow: db.prepare('UPDATE food_source SET food_id = ? WHERE id = ?'),
    dropRow: db.prepare('DELETE FROM food_source WHERE id = ?'),
    dropEmpty: db.prepare(`DELETE FROM food WHERE id = ? AND slug LIKE 'keukenkast-%' AND merged_into IS NULL
      AND NOT EXISTS (SELECT 1 FROM food m WHERE m.merged_into = food.id) AND NOT EXISTS (SELECT 1 FROM food_source s WHERE s.food_id = food.id)
      AND NOT EXISTS (SELECT 1 FROM food_source_gone g WHERE g.food_id = food.id)`),
    byGtin: db.prepare(`SELECT DISTINCT r.root_id AS root FROM food_source s JOIN food_root r ON r.food_id = s.food_id
      WHERE s.gtin IS NOT NULL AND ltrim(s.gtin, '0') = ? AND s.kcal IS NOT NULL`),
    hasAh: db.prepare("SELECT 1 FROM food_source WHERE source = 'ah' AND source_ref = ? AND kcal IS NOT NULL LIMIT 1"),
    newFood: db.prepare(`INSERT INTO food (slug, name, class, base_unit, review_state) VALUES (?, ?, 'generic', ?, 'confirmed')`),
  } : null;
  if (p?.hasUnsat) p.setUnsat = db.prepare(`UPDATE food_source SET unsatfat = ?
    WHERE food_id IN (SELECT food_id FROM food_root WHERE root_id = ?) AND source = ? AND source_ref IS ?`);
  const nevoRows = nutrition && p.hasNevo.get().n
    ? db.prepare('SELECT nevocode, name, basis_unit, kcal, protein, carb, fat FROM nevo_food WHERE kcal IS NOT NULL')
    : null;

  // Names are compared often; the food list is read again after a product is added.
  let rootCache = null;
  let nevoCache = null;
  const matchCache = new Map();
  const roots = () => (rootCache ??= p.roots.all());
  const nevos = () => (nevoCache ??= nevoRows ? nevoRows.all() : []);
  const invalidate = () => {
    rootCache = null;
    matchCache.clear();
  };

  const variantOf = (root, s) => ({
    key: `${root}:${s.source}:${s.source_ref ?? ''}`,
    source: s.source,
    name: s.source_name ?? '',
    brand: s.brand ?? null,
    unit: s.basis_unit ?? 'g',
    kcal: s.kcal ?? 0,
    p: s.protein ?? 0,
    c: s.carb ?? 0,
    f: s.fat ?? 0,
    fav: !!s.favorite,
    approved: !!s.approved,
    edited: !!s.edited,
    fits: !!s.fits,
    gtin: s.gtin ?? null,
    serving: s.serving_g ?? null,
    more: { sugar: s.sugar ?? null, fiber: s.fiber ?? null, satfat: s.satfat ?? null, unsatfat: s.unsatfat ?? null },
  });
  const nevoVariant = (n) => ({
    key: `n:${n.nevocode}`, source: 'nevo', name: n.name, brand: null, unit: n.basis_unit ?? 'g',
    kcal: n.kcal ?? 0, p: n.protein ?? 0, c: n.carb ?? 0, f: n.fat ?? 0, fav: false, approved: true,
  });

  // Looser fallback: every word of the ingredient appears in the name ("Ei" in
  // "Ei kippen- gekookt"); the name with the fewest extra words wins.
  const covers = (label, name) => {
    const a = simTokens(label);
    const b = simTokens(name);
    if (!a.length || !b.length) return -1;
    const hit = (t) => b.some((u) => u === t || ((u.startsWith(t) || t.startsWith(u)) && Math.min(u.length, t.length) / Math.max(u.length, t.length) >= 0.6));
    return a.every(hit) ? b.length - a.length : -1;
  };
  const fewest = (label, list, nameOf) => {
    let best = null;
    for (const x of list) {
      const extra = covers(label, nameOf(x));
      if (extra >= 0 && (!best || extra < best.extra)) best = { x, extra };
    }
    return best?.x ?? null;
  };

  function bestFood(label) {
    const key = simTokens(label).join(' ');
    if (matchCache.has(key)) return matchCache.get(key);
    let best = null;
    for (const f of roots()) {
      const sc = nameSimilarity(label, f.name);
      if (sc < MATCH_MIN) continue;
      if (!best || sc > best.sc || (sc === best.sc && (f.logs ?? 0) > (best.f.logs ?? 0))) best = { f, sc };
    }
    const id = best?.f.id ?? null;
    matchCache.set(key, id);
    return id;
  }

  function bestNevo(label) {
    let best = null;
    for (const n of nevos()) {
      const sc = nameSimilarity(label, n.name);
      if (sc >= MATCH_MIN && (!best || sc > best.sc)) best = { n, sc };
    }
    return best?.n ?? fewest(label, nevos(), (n) => n.name);
  }

  const foodIdOfKey = (key) => {
    const m = /^(\d+):/.exec(key ?? '');
    return m ? Number(m[1]) : null;
  };

  function foodVariants(root) {
    const f = p.food.get(root);
    if (!f) return null;
    const vs = p.sources.all(root).map((s) => variantOf(root, s));
    return { food: { id: f.id, name: f.name }, piece: f.default_grams ?? p.portion.get(root)?.g ?? null, variants: vs };
  }

  /** A removed product stays in the meal that has it, but is no pick for the next one. */
  function isGone(key) {
    const [, food, source, ref] = /^(\d+):(\w+):(.*)$/.exec(key) ?? [];
    if (!food || !p) return false;
    const is = (r) => r.source === source && (r.source_ref ?? '') === ref;
    return q.gone.all().some(is) && !p.sources.all(p.rootOf.get(Number(food))?.root ?? Number(food)).some(is);
  }

  /** Per ingredient the removed products that meals of this user still have, under the key the meal knows. */
  function removed(userId) {
    const rows = q.gone.all();
    const out = {};
    if (!rows.length) return out;
    const rootOf = (id) => p.rootOf.get(id)?.root ?? id;
    for (const { k, variant } of q.picked.all(userId)) {
      const [, food, source, ref] = /^(\d+):(\w+):(.*)$/.exec(variant) ?? [];
      if (!food) continue;
      const same = rows.filter((r) => r.source === source && r.source_ref === ref);
      // "label" is what every food's own label is called, so there the food has to be the same too.
      const row = same.find((r) => rootOf(r.food_id) === rootOf(Number(food))) ?? (ref === 'label' ? undefined : same[0]);
      if (row) (out[k] ??= []).push({ ...variantOf(food, json(row.data, {})), key: variant, gone: true });
    }
    return out;
  }

  /**
   * The products for each ingredient: the food last picked for it, else the food
   * whose name matches best, else a NEVO entry with a matching name. `gone`: removed, only for meals that have it.
   */
  function variants(userId, items) {
    const out = found(userId, items);
    const gone = removed(userId);
    for (const k of Object.keys(out)) if (gone[k]) out[k] = { ...out[k], gone: gone[k] };
    return out;
  }
  function found(userId, items) {
    need();
    if (!Array.isArray(items)) bad('bad items');
    const out = {};
    for (const it of items.slice(0, 300)) {
      const k = text(it?.k, 'k', 200);
      const named = text(it?.label ?? k, 'label', 200);
      const label = isWater(named) ? 'Water' : named;
      const last = q.lastVariant.get(userId, k)?.variant;
      let root = foodIdOfKey(last);
      if (root != null) root = p.rootOf.get(root)?.root ?? null;
      root ??= bestFood(label);
      const fv = root != null ? foodVariants(root) : null;
      if (fv && fv.variants.length) {
        out[k] = fv;
        continue;
      }
      if (last?.startsWith('n:')) {
        const n = nevos().find((x) => `n:${x.nevocode}` === last);
        if (n) {
          out[k] = { food: fv?.food ?? null, piece: fv?.piece ?? null, variants: [nevoVariant(n)] };
          continue;
        }
      }
      const n = bestNevo(label);
      out[k] = { food: fv?.food ?? null, piece: fv?.piece ?? null, variants: n ? [nevoVariant(n)] : [] };
    }
    return out;
  }

  // Own database first: foods by name with their product in use, then NEVO.
  function search(query) {
    need();
    const term = String(query ?? '').trim().slice(0, 80);
    if (term.length < 2) bad('query too short');
    const low = term.toLowerCase();
    const score = (name) => {
      const n = (name ?? '').toLowerCase();
      return n.includes(low) ? 1 + (n.startsWith(low) ? 0.5 : 0) : nameSimilarity(term, name ?? '');
    };
    const foods = roots()
      .map((f) => ({ f, sc: Math.max(score(f.name), score(`${f.brand ?? ''} ${f.name}`)) }))
      .filter((x) => x.sc >= 0.6)
      .sort((a, b) => b.sc - a.sc || (b.f.logs ?? 0) - (a.f.logs ?? 0))
      .slice(0, 12)
      .flatMap(({ f }) => (foodVariants(f.id)?.variants ?? []).map((v) => ({ ...v, food: f.name })))
      .slice(0, 12);
    const nevo = nevos()
      .map((n) => ({ n, sc: score(n.name) }))
      .filter((x) => x.sc >= 0.6)
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 6)
      .map(({ n }) => nevoVariant(n));
    return { items: [...foods, ...nevo] };
  }

  function ensureFood(foodId, label, unit) {
    if (foodId != null) {
      const root = p.rootOf.get(num(foodId, 'food_id', { min: 1, max: 1e12 }))?.root;
      if (!root) throw new CounterError(404, 'no such food');
      return root;
    }
    const base = simTokens(label).join('-').slice(0, 60) || 'product';
    let slug = `keukenkast-${base}`;
    for (let i = 2; p.slugTaken.get(slug); i++) slug = `keukenkast-${base}-${i}`;
    const r = p.newFood.run(slug, label, unit === 'ml' ? 'ml' : 'g');
    return Number(r.lastInsertRowid);
  }

  /** What one serving of a product weighs; you can fill it in for every product, AH's comes along. */
  function setServing(key, g) {
    const [, root, source, ref] = /^(\d+):(\w+):(.*)$/.exec(key);
    p.setServing?.run(num(g, 'serving_g', { max: 2000, nullable: true }), Number(root), source, ref === '' ? null : ref);
  }

  /**
   * Adds a product to the database for an ingredient and makes it the pick:
   * an AH product, a NEVO entry, or one of your own (Zelfgemaakt). Without a
   * food for the ingredient yet, one is made under the ingredient's name.
   */
  function addProduct(userId, b) {
    need();
    const k = text(b.k, 'k', 200);
    const label = text(b.label ?? k, 'label', 200);
    const kind = b.kind;
    if (!['ah', 'manual', 'nevo', 'off'].includes(kind)) bad('bad kind');
    if (kind === 'off' && !/^\d{8,14}$/.test(String(b.gtin ?? ''))) bad('bad gtin');
    db.exec('BEGIN');
    let root;
    let key;
    try {
      if (kind === 'nevo') {
        const code = text(b.nevo, 'nevo', 20);
        root = ensureFood(b.food_id, label, 'g');
        nutrition.act(root, { action: 'confirm', source: 'nevo', source_ref: code });
        key = `${root}:nevo:${code}`;
      } else {
        const macros = {
          kcal: num(b.kcal, 'kcal', { max: 1000 }),
          carb: num(b.c, 'c', { max: 1000 }),
          protein: num(b.p, 'p', { max: 1000 }),
          fat: num(b.f, 'f', { max: 1000 }),
          sugar: num(b.sugar, 'sugar', { max: 1000, nullable: true }),
          fiber: num(b.fiber, 'fiber', { max: 1000, nullable: true }),
          satfat: num(b.satfat, 'satfat', { max: 1000, nullable: true }),
          basis_unit: b.unit === 'ml' ? 'ml' : 'g',
        };
        const unsatfat = num(b.unsatfat, 'unsatfat', { max: 1000, nullable: true });
        if (kind === 'manual') {
          const err = macroEnergyError({ ...macros, unsatfat });
          if (err) bad(err);
        }
        root = ensureFood(b.food_id, label, macros.basis_unit);
        const ahId = kind === 'ah' ? num(b.ah_id, 'ah_id', { min: 1, max: 1e12 }) : null;
        const title = text(b.title, 'title', 200);
        const before = new Set(p.sources.all(root).map((s) => `${s.source}:${s.source_ref}`));
        nutrition.act(root, {
          action: 'add',
          title,
          brand: kind === 'ah' ? text(b.brand || 'AH', 'brand', 100) : text(b.brand || 'Eigen', 'brand', 100),
          ah_id: ahId,
          sales_unit_size: b.sales_unit_size ?? null,
          gtin: b.gtin == null || b.gtin === '' ? null : text(b.gtin, 'gtin', 20),
          off: kind === 'off',
          macros,
        });
        const src = kind === 'ah' ? 'ah' : 'manual';
        const added = p.sources.all(root).find((s) => !before.has(`${s.source}:${s.source_ref}`) && s.source === src)
          ?? p.sources.all(root).find((s) => s.source === src && (kind === 'ah' ? s.source_ref === String(ahId)
            : kind === 'off' ? s.source_ref === `off-${b.gtin}` : s.source_name === title));
        key = `${root}:${added.source}:${added.source_ref ?? ''}`;
        if (unsatfat != null && p.hasUnsat) p.setUnsat.run(unsatfat, root, added.source, added.source_ref);
      }
      // A serving that is known already may be your own, so adding the product again leaves it.
      const known = p.sources.all(root).find((s) => `${root}:${s.source}:${s.source_ref ?? ''}` === key)?.serving_g;
      if (b.serving_g !== undefined && !known) setServing(key, kind === 'ah' ? b.serving_g ?? 0 : b.serving_g);
      q.putVariant.run(userId, k, key);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      if (e instanceof NutritionError) throw new CounterError(e.status, e.message);
      throw e;
    }
    invalidate();
    return { key, ...foodVariants(root) };
  }

  /**
   * Changes a product's values by hand. It keeps its source (an AH product stays
   * AH) and is marked as edited, so the screens can show "Aangepast". With only `serving_g` just the
   * serving changes, which says nothing about its values and so is no edit.
   */
  function editProduct(b) {
    need();
    if (!p.editSource) throw new CounterError(503, 'database not migrated');
    const m = /^(\d+):(manual|ah|nevo|yazio):(.*)$/.exec(String(b.key ?? ''));
    if (!m) bad('bad key');
    const root = p.rootOf.get(Number(m[1]))?.root;
    if (!root) throw new CounterError(404, 'no such food');
    const ref = m[3] === '' ? null : m[3];
    const done = () => {
      if (b.serving_g !== undefined) setServing(`${root}:${m[2]}:${m[3]}`, b.serving_g);
      if (b.fits !== undefined) p.setFits?.run(b.fits ? 1 : 0, root, m[2], ref);
      invalidate();
      return { key: `${root}:${m[2]}:${m[3]}`, ...foodVariants(root) };
    };
    if (b.kcal === undefined && (b.serving_g !== undefined || b.fits !== undefined)) return done();
    const macros = {
      kcal: num(b.kcal, 'kcal', { max: 1000 }),
      carb: num(b.c, 'c', { max: 1000 }),
      protein: num(b.p, 'p', { max: 1000 }),
      fat: num(b.f, 'f', { max: 1000 }),
      sugar: num(b.sugar, 'sugar', { max: 1000, nullable: true }),
      fiber: num(b.fiber, 'fiber', { max: 1000, nullable: true }),
      satfat: num(b.satfat, 'satfat', { max: 1000, nullable: true }),
      unsatfat: num(b.unsatfat, 'unsatfat', { max: 1000, nullable: true }),
    };
    const err = macroEnergyError(macros);
    if (err) bad(err);
    const r = p.editSource.run(text(b.title, 'title', 200), text(b.brand, 'brand', 100, true), macros.kcal, macros.carb,
      macros.protein, macros.fat, macros.sugar, macros.fiber, macros.satfat, macros.unsatfat, b.unit === 'ml' ? 'ml' : 'g',
      root, m[2], ref);
    if (!r.changes) throw new CounterError(404, 'no such product');
    return done();
  }

  /**
   * Files a product somewhere else: under an ingredient (`food_id`, or a new food for it), or as a product of
   * its own (`own`). Meals that have it loose follow. Recipes of the ingredient it leaves no longer use it.
   */
  function moveProduct(b) {
    need();
    const m = /^(\d+):(manual|ah|nevo|yazio):(.*)$/.exec(String(b.key ?? ''));
    if (!m) bad('bad key');
    const k = text(b.k, 'k', 200);
    const label = text(b.label ?? k, 'label', 200);
    const root = p.rootOf.get(Number(m[1]))?.root;
    const ref = m[3] === '' ? null : m[3];
    const rows = root ? p.rowsOf.all(root, m[2], ref) : [];
    if (!rows.length) throw new CounterError(404, 'no such product');
    const unit = p.sources.all(root).find((s) => s.source === m[2] && s.source_ref === ref)?.basis_unit;
    db.exec('BEGIN');
    try {
      const to = ensureFood(b.own ? null : b.food_id, label, unit);
      if (to === root) bad('already there');
      // There already, as a product can be added twice: that one stays.
      if (p.rowsOf.all(to, m[2], ref).length) rows.forEach((r) => p.dropRow.run(r.id));
      else rows.forEach((r, i) => (i ? p.dropRow.run(r.id) : p.moveRow.run(to, r.id)));
      const key = `${to}:${m[2]}:${m[3]}`;
      p.setFits?.run(1, to, m[2], ref);
      for (const f of p.members.all(root)) follow(db, { from: `${f.id}:${m[2]}:${m[3]}`, to: key, key: k, name: label, keep: !b.own });
      p.dropEmpty.run(root);
      db.exec('COMMIT');
      invalidate();
      return { key, ...foodVariants(to) };
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  /**
   * What one serving of an AH product weighs. Products from before servings were kept are looked up
   * at AH once (`lookup`), and the answer is saved, also when AH has none.
   */
  async function serving(key, lookup) {
    need();
    const m = /^(\d+):ah:(\d+)$/.exec(String(key ?? ''));
    if (!m) bad('bad key');
    const root = p.rootOf.get(Number(m[1]))?.root;
    const s = root && p.sources.all(root).find((x) => x.source === 'ah' && x.source_ref === m[2]);
    if (!s) throw new CounterError(404, 'no such product');
    if (s.serving_g != null) return { serving: s.serving_g };
    const g = (await lookup(Number(m[2]))) ?? 0;
    p.setServing?.run(g, root, 'ah', m[2]);
    return { serving: g };
  }

  /** Products in your database with this barcode (any of its spellings with leading zeros). */
  function byBarcode(ean) {
    need();
    const key = String(ean ?? '').replace(/^0+/, '');
    if (!/^\d{6,14}$/.test(key)) bad('bad barcode');
    const out = [];
    for (const { root } of p.byGtin.all(key)) {
      const fv = foodVariants(root);
      for (const v of fv?.variants ?? []) if (String(v.gtin ?? '').replace(/^0+/, '') === key) out.push({ ...v, food: fv.food.name });
    }
    return out;
  }

  /** AH search results, with `own` on those that are already in the database. */
  const markOwn = (items) => items.map((i) => (p?.hasAh.get(String(i.id)) ? { ...i, own: true } : i));

  return { markOwn, byBarcode, serving, load, putRecipe, dropRecipe, putTargets, putEntry, dropEntry, putDay, variants, search, addProduct, editProduct, moveProduct };
}
