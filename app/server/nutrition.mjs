import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';

const SOURCES = new Set(['manual', 'ah', 'nevo', 'yazio']);
const MACRO_FIELDS = ['kcal', 'protein', 'carb', 'fat', 'satfat', 'sugar', 'fiber', 'salt'];

export class NutritionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}


// ---------- name similarity (shared with nutrition/merge-scan.mjs) ----------

const SIM_STOP = new Set(['gemiddeld', 'vers', 'verse', 'naturel', 'met', 'zonder', 'van', 'per', 'stuk']);

export function simTokens(s) {
  const all = (s || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
  const kept = all.filter((w) => !SIM_STOP.has(w));
  return kept.length ? kept : all;
}

function compound(A, B) {
  const sa = A.join(''), sb = B.join('');
  if (sa.length !== sb.length) return false;
  const sc = (x) => [...x].sort().join('');
  if (sc(sa) !== sc(sb)) return false;
  return B.every((t) => sa.includes(t)) || A.every((t) => sb.includes(t));
}

function wordSim(x, y) {
  if (x === y) return 1;
  const r = Math.min(x.length, y.length) / Math.max(x.length, y.length);
  if (x.startsWith(y) || y.startsWith(x)) return r >= 0.6 ? 0.9 : 0.4;
  if ((x.endsWith(y) || y.endsWith(x)) && Math.min(x.length, y.length) >= 4) return 0.8;
  if (x.includes(y) || y.includes(x)) return r >= 0.6 ? 0.75 : 0;
  const tri = (w) => { const o = new Set(); for (let i = 0; i < w.length - 2; i++) o.add(w.slice(i, i + 3)); return o; };
  const T1 = tri(x), T2 = tri(y);
  if (!T1.size || !T2.size) return 0;
  let h = 0;
  for (const t of T1) if (T2.has(t)) h++;
  const c = h / Math.min(T1.size, T2.size);
  return c >= 0.5 ? c * 0.8 : 0;
}

// The merge scan compares every pair of foods, so it works on prepared names:
// words as numbers with their pair scores memoised, and the compound check's
// joined and sorted strings computed once.
export function prepareNames(names) {
  const ids = new Map();
  const words = [];
  const prepared = names.map((n) => {
    const toks = simTokens(n);
    const joined = toks.join('');
    return {
      toks,
      ids: toks.map((t) => {
        if (!ids.has(t)) { ids.set(t, words.length); words.push(t); }
        return ids.get(t);
      }),
      joined,
      sorted: [...joined].sort().join(''),
    };
  });
  const W = words.length;
  const memo = new Float32Array(W * W).fill(-1);
  const ws = (x, y) => {
    const k = x * W + y;
    let v = memo[k];
    if (v < 0) { v = wordSim(words[x], words[y]); memo[k] = v; memo[y * W + x] = v; }
    return v;
  };
  const dir = (X, Y) => {
    let t = 0;
    for (const x of X) { let best = 0; for (const y of Y) { const v = ws(x, y); if (v > best) best = v; } t += best; }
    return t / X.length;
  };
  const similarity = (i, j) => {
    const a = prepared[i], b = prepared[j];
    if (!a.ids.length || !b.ids.length) return 0;
    if (a.joined.length === b.joined.length && a.sorted === b.sorted &&
        (b.toks.every((t) => a.joined.includes(t)) || a.toks.every((t) => b.joined.includes(t)))) return 1;
    return Math.min(dir(a.ids, b.ids), dir(b.ids, a.ids));
  };
  return similarity;
}

export function nameSimilarity(a, b) {
  const A = simTokens(a), B = simTokens(b);
  if (!A.length || !B.length) return 0;
  if (compound(A, B)) return 1;
  const dir = (X, Y) => X.reduce((t, x) => t + Math.max(...Y.map((y) => wordSim(x, y))), 0) / X.length;
  return Math.min(dir(A, B), dir(B, A));
}

export const MERGE_MIN = 0.72;
export const MERGE_MAX_RATIO = 2.0;
export const MERGE_WARN_RATIO = 1.35;

export function openNutrition(path) {
  if (!existsSync(path)) return null;
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON');
  const hasFood = db.prepare(
    `SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='food'`).get().n;
  if (!hasFood) {
    db.close();
    return null;
  }
  return db;
}

const int = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new NutritionError(400, 'bad id');
  return n;
};

const macroOrNull = (v, field) => {
  if (v === null || v === undefined || v === '') return null;
  // Labels are read in Dutch: "10,5" is a decimal, and "< 0,5" means a trace.
  const cleaned = typeof v === 'string'
    ? v.trim().replace(/^[<>~]\s*/, '').replace(/\s/g, '').replace(',', '.')
    : v;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 10000) throw new NutritionError(400, `bad ${field}`);
  return Math.round(n * 1000) / 1000;
};

// Columns added after the first import. Additive, so the server adds them on start
// instead of needing a migration run first.
function ensureColumns(db) {
  const cols = new Set(db.prepare(`PRAGMA table_info(food_source)`).all().map((c) => c.name));
  if (!cols.has('approved')) db.exec(`ALTER TABLE food_source ADD COLUMN approved INTEGER NOT NULL DEFAULT 0`);
  if (!cols.has('favorite')) db.exec(`ALTER TABLE food_source ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0`);
  if (!cols.has('brand')) db.exec(`ALTER TABLE food_source ADD COLUMN brand TEXT`);
}

export function createNutrition(db) {
  ensureColumns(db);
  const cols = new Set(db.prepare("PRAGMA table_info(food_source)").all().map((c) => c.name));
  const q = {
    summary: db.prepare(`SELECT reason, COUNT(*) n, SUM(times_logged) logs
                         FROM review_queue GROUP BY reason`),
    // Merging regroups foods; it never changes how much was eaten, so logs
    // counts every row while foods counts only the merge roots.
    totals: db.prepare(`SELECT (SELECT COUNT(*) FROM food WHERE merged_into IS NULL) AS foods,
                               (SELECT SUM(times_logged) FROM food) AS logs`),
    done: db.prepare(`SELECT
      (SELECT COUNT(*) FROM food WHERE merged_into IS NULL AND review_state <> 'pending') AS foods,
      (SELECT COALESCE(SUM(g.times_logged), 0) FROM food g
         JOIN food_root fr ON fr.food_id = g.id
         JOIN food root ON root.id = fr.root_id
        WHERE root.review_state <> 'pending') AS logs`),
    mergedAway: db.prepare(`SELECT COUNT(*) n FROM food WHERE merged_into IS NOT NULL`),
    queue: db.prepare(`
      SELECT id, name, brand, class, times_logged, review_state, default_grams,
             macro_source, matched_as, kcal, protein, carb, fat,
             is_substitute, approved, match_score, macro_delta, candidates, merged_count, reason
      FROM review_queue
      WHERE (?1 = '' OR review_state = ?1)
      ORDER BY review_state = 'pending' DESC, times_logged DESC, name
      LIMIT ?2 OFFSET ?3`),
    food: db.prepare(`
      SELECT f.*, m.source AS macro_source, m.source_name AS matched_as, m.is_substitute,
             m.approved, m.member_id AS macro_member_id,
             (SELECT SUM(g.times_logged) FROM food g WHERE g.id = f.id OR g.merged_into = f.id)
               AS times_logged
      FROM food f LEFT JOIN resolved_macro m ON m.food_id = f.id WHERE f.id = ?`),
    members: db.prepare(`SELECT id, name, brand, times_logged, merged_into
                         FROM food WHERE merged_into = ? ORDER BY times_logged DESC`),
    sources: db.prepare(`
      SELECT s.food_id AS member_id, s.source, s.source_ref, s.source_name, s.brand, s.basis_unit,
             s.kcal, s.protein, s.carb, s.fat,
             s.satfat, s.sugar, s.fiber, s.salt, s.sales_unit_size, s.gtin,
             s.match_status, s.match_score, s.macro_delta, s.is_substitute, s.approved, s.favorite,
             ${cols.has('unsatfat') ? 's.unsatfat' : 'NULL AS unsatfat'}, ${cols.has('edited') ? 's.edited' : '0 AS edited'}, ${cols.has('serving_g') ? 's.serving_g' : 'NULL AS serving_g'}
      FROM food_source s JOIN food_root r ON r.food_id = s.food_id
      WHERE r.root_id = ? ORDER BY s.favorite DESC,
        CASE s.source WHEN 'manual' THEN 0 WHEN 'ah' THEN 1 WHEN 'nevo' THEN 2 ELSE 3 END`),
    portions: db.prepare(`SELECT p.source, p.name, p.grams, p.is_usda_shape, p.is_suspect
                          FROM food_portion p JOIN food_root r ON r.food_id = p.food_id
                          WHERE r.root_id = ? AND p.grams IS NOT NULL
                          ORDER BY p.source, p.grams`),
    candidates: db.prepare(`
      SELECT c.source, c.source_ref, c.title, c.category, c.score,
             n.kcal, n.protein, n.carb, n.fat, n.satfat, n.sugar, n.fiber, n.salt, n.basis_unit
      FROM food_candidate c
      JOIN food_root r ON r.food_id = c.food_id
      LEFT JOIN nevo_food n ON c.source = 'nevo' AND n.nevocode = c.source_ref
      WHERE r.root_id = ? ORDER BY c.source, c.score DESC`),
    nevoRow: db.prepare(`SELECT * FROM nevo_food WHERE nevocode = ?`),
    sourceRow: db.prepare(`SELECT s.* FROM food_source s JOIN food_root r ON r.food_id = s.food_id
                           WHERE r.root_id = ? AND s.source = ? AND s.source_ref IS ?`),
    // A product that is on this food already keeps its heart, its serving and the values you changed by hand.
    upsertSource: db.prepare(`INSERT INTO food_source
      (food_id,source,source_ref,source_name,basis_unit,kcal,protein,carb,fat,satfat,sugar,fiber,salt,
       sales_unit_size,gtin,match_status,match_score,macro_delta,is_substitute)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)
      ON CONFLICT(food_id, source, source_ref) DO UPDATE SET is_substitute = 0, match_status = excluded.match_status,
        source_name = CASE WHEN edited = 1 AND source <> 'manual' THEN source_name ELSE excluded.source_name END,
        basis_unit = CASE WHEN edited = 1 AND source <> 'manual' THEN basis_unit ELSE excluded.basis_unit END,
        kcal = CASE WHEN edited = 1 AND source <> 'manual' THEN kcal ELSE excluded.kcal END,
        protein = CASE WHEN edited = 1 AND source <> 'manual' THEN protein ELSE excluded.protein END,
        carb = CASE WHEN edited = 1 AND source <> 'manual' THEN carb ELSE excluded.carb END,
        fat = CASE WHEN edited = 1 AND source <> 'manual' THEN fat ELSE excluded.fat END,
        satfat = CASE WHEN edited = 1 AND source <> 'manual' THEN satfat ELSE excluded.satfat END,
        sugar = CASE WHEN edited = 1 AND source <> 'manual' THEN sugar ELSE excluded.sugar END,
        fiber = CASE WHEN edited = 1 AND source <> 'manual' THEN fiber ELSE excluded.fiber END,
        salt = CASE WHEN edited = 1 AND source <> 'manual' THEN salt ELSE excluded.salt END`),
    clearSubstitute: db.prepare(`UPDATE food_source SET is_substitute = 0
      WHERE source = ? AND source_ref IS ?
        AND food_id IN (SELECT food_id FROM food_root WHERE root_id = ?)`),
    demoteOthers: db.prepare(`UPDATE food_source SET is_substitute = 1
      WHERE food_id IN (SELECT food_id FROM food_root WHERE root_id = ?)
        AND NOT (source = ? AND source_ref IS ?) AND source <> 'yazio'`),
    insertEntry: db.prepare(`INSERT INTO food_source
      (food_id,source,source_ref,source_name,brand,basis_unit,kcal,protein,carb,fat,satfat,sugar,fiber,salt,
       sales_unit_size,gtin,match_status,is_substitute,approved)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,1)
      ON CONFLICT(food_id, source, source_ref) DO UPDATE SET is_substitute = 0, approved = 1, match_status = excluded.match_status,
        sales_unit_size = COALESCE(excluded.sales_unit_size, sales_unit_size), gtin = COALESCE(excluded.gtin, gtin),
        source_name = CASE WHEN edited = 1 THEN source_name ELSE excluded.source_name END,
        brand = CASE WHEN edited = 1 THEN brand ELSE excluded.brand END,
        basis_unit = CASE WHEN edited = 1 THEN basis_unit ELSE excluded.basis_unit END,
        kcal = CASE WHEN edited = 1 THEN kcal ELSE excluded.kcal END,
        protein = CASE WHEN edited = 1 THEN protein ELSE excluded.protein END,
        carb = CASE WHEN edited = 1 THEN carb ELSE excluded.carb END,
        fat = CASE WHEN edited = 1 THEN fat ELSE excluded.fat END,
        satfat = CASE WHEN edited = 1 THEN satfat ELSE excluded.satfat END,
        sugar = CASE WHEN edited = 1 THEN sugar ELSE excluded.sugar END,
        fiber = CASE WHEN edited = 1 THEN fiber ELSE excluded.fiber END,
        salt = CASE WHEN edited = 1 THEN salt ELSE excluded.salt END`),
    setFavorite: db.prepare(`UPDATE food_source SET favorite = ?
      WHERE source = ? AND source_ref IS ?
        AND food_id IN (SELECT food_id FROM food_root WHERE root_id = ?)`),
    keepGone: db.prepare('INSERT OR REPLACE INTO food_source_gone (food_id, source, source_ref, data) VALUES (?,?,?,?)'),
    removeSource: db.prepare(`DELETE FROM food_source
      WHERE source = ? AND source_ref IS ?
        AND food_id IN (SELECT food_id FROM food_root WHERE root_id = ?)`),
    removeCandidate: db.prepare(`DELETE FROM food_candidate
      WHERE source = ? AND source_ref IS ?
        AND food_id IN (SELECT food_id FROM food_root WHERE root_id = ?)`),
    setState: db.prepare(`UPDATE food SET review_state = ?, updated_at = datetime('now') WHERE id = ?`),
    setGrams: db.prepare(`UPDATE food SET default_grams = ?, updated_at = datetime('now') WHERE id = ?`),
    setNote: db.prepare(`UPDATE food SET note = ?, updated_at = datetime('now') WHERE id = ?`),
    setApproved: db.prepare(`UPDATE food_source SET approved = ?
      WHERE source = ? AND source_ref IS ?
        AND food_id IN (SELECT food_id FROM food_root WHERE root_id = ?)`),
    rootOf: db.prepare(`SELECT COALESCE(merged_into, id) AS root FROM food WHERE id = ?`),
    setMerged: db.prepare(`UPDATE food SET merged_into = ?, updated_at = datetime('now') WHERE id = ?`),
    repoint: db.prepare(`UPDATE food SET merged_into = ? WHERE merged_into = ?`),
    memberCount: db.prepare(`SELECT COUNT(*) n FROM food WHERE merged_into = ?`),
    hasNevo: db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='nevo_food'`),
  };

  function summary() {
    const totals = q.totals.get();
    const done = q.done.get();
    const byReason = {};
    for (const r of q.summary.all()) byReason[r.reason] = { foods: r.n, logs: r.logs ?? 0 };
    return {
      foods: totals.foods ?? 0,
      logs: totals.logs ?? 0,
      confirmedFoods: done.foods ?? 0,
      confirmedLogs: done.logs ?? 0,
      byReason,
      mergedAway: q.mergedAway.get().n,
      nevoLoaded: q.hasNevo.get().n > 0,
    };
  }

  function queue({ state = 'pending', limit = 50, offset = 0 } = {}) {
    const lim = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const off = Math.max(Number(offset) || 0, 0);
    const st = state === 'all' ? '' : String(state);
    if (st && !['pending', 'confirmed', 'rejected'].includes(st)) {
      throw new NutritionError(400, 'bad state');
    }
    return { items: q.queue.all(st, lim, off), limit: lim, offset: off };
  }

  // How far a trusted source sits from what was logged in Yazio. AH wins, but the
  // gap is worth seeing: a large one means past logs were counted wrong.
  function compareToYazio(sources) {
    const yz = sources.find((x) => x.source === 'yazio' && x.kcal != null);
    if (!yz) return sources;
    const rel = (a, b) =>
      a == null || b == null ? null : +(((a - b) / Math.max(Math.abs(b), 1)) * 100).toFixed(1);
    return sources.map((x) =>
      x.source === 'yazio' || x.kcal == null
        ? x
        : {
            ...x,
            vs_yazio: {
              kcal: rel(x.kcal, yz.kcal),
              protein: rel(x.protein, yz.protein),
              carb: rel(x.carb, yz.carb),
              fat: rel(x.fat, yz.fat),
            },
          },
    );
  }

  function detail(idRaw) {
    const id = int(idRaw);
    const food = q.food.get(id);
    if (!food) throw new NutritionError(404, 'no such food');
    return {
      food,
      members: q.members.all(id),
      sources: compareToYazio(q.sources.all(id)),
      portions: q.portions.all(id),
      candidates: q.candidates.all(id),
    };
  }

  function sourceOf(id, body) {
    const source = String(body.source ?? '');
    if (!SOURCES.has(source)) throw new NutritionError(400, 'bad source');
    const ref = body.source_ref == null ? null : String(body.source_ref);
    if (!q.sourceRow.get(id, source, ref)) throw new NutritionError(400, 'that source is not on this food');
    return { source, ref };
  }

  function act(idRaw, body) {
    const id = int(idRaw);
    if (!q.food.get(id)) throw new NutritionError(404, 'no such food');
    const action = body?.action;

    if (action === 'confirm') {
      const source = String(body.source ?? '');
      if (!SOURCES.has(source)) throw new NutritionError(400, 'bad source');
      const ref = body.source_ref == null ? null : String(body.source_ref);

      if (source === 'nevo') {
        const n = q.nevoRow.get(ref);
        if (!n) throw new NutritionError(400, 'no such nevo food');
        q.upsertSource.run(q.sourceRow.get(id, 'nevo', n.nevocode)?.food_id ?? id, 'nevo', n.nevocode, n.name, n.basis_unit,
          n.kcal, n.protein, n.carb, n.fat, n.satfat, n.sugar, n.fiber, n.salt,
          null, null, 'confirmed', null, null);
      } else {
        const existing = q.sourceRow.get(id, source, ref);
        if (!existing) throw new NutritionError(400, 'that source is not on this food');
        if (existing.kcal == null) throw new NutritionError(409, 'that source has no macros');
        q.clearSubstitute.run(source, ref, id);
      }
      q.demoteOthers.run(id, source, source === 'nevo' ? String(ref) : ref);
      q.setApproved.run(1, source, source === 'nevo' ? String(ref) : ref, id);
      q.setState.run('confirmed', id);
      return detail(id);
    }

    if (action === 'manual') {
      const macros = body.macros ?? {};
      const vals = MACRO_FIELDS.map((f) => macroOrNull(macros[f], f));
      if (vals[0] == null) throw new NutritionError(400, 'kcal is required');
      const unit = macros.basis_unit === 'ml' ? 'ml' : 'g';
      q.upsertSource.run(id, 'manual', 'label', String(body.label ?? 'handmatig'), unit,
        ...vals, null, null, 'manual', null, null);
      q.demoteOthers.run(id, 'manual', 'label');
      q.setApproved.run(1, 'manual', 'label', id);
      q.setState.run('confirmed', id);
      return detail(id);
    }

    if (action === 'approve' || action === 'unapprove') {
      const source = String(body.source ?? '');
      if (!SOURCES.has(source)) throw new NutritionError(400, 'bad source');
      const ref = body.source_ref == null ? null : String(body.source_ref);
      const row = q.sourceRow.get(id, source, ref);
      if (!row) throw new NutritionError(400, 'that source is not on this food');
      if (action === 'approve' && row.kcal == null) throw new NutritionError(409, 'that source has no macros');
      q.setApproved.run(action === 'approve' ? 1 : 0, source, ref, id);
      return detail(id);
    }

    if (action === 'favorite' || action === 'unfavorite') {
      const { source, ref } = sourceOf(id, body);
      q.setFavorite.run(action === 'favorite' ? 1 : 0, source, ref, id);
      return detail(id);
    }

    // A bad match goes for good: the candidate it came from goes too, so it is not
    // offered again as an alternative. Meals that have it keep its numbers (food_source_gone).
    if (action === 'remove') {
      const { source, ref } = sourceOf(id, body);
      const row = q.sourceRow.get(id, source, ref);
      db.exec('BEGIN');
      try {
        if (row.kcal != null) q.keepGone.run(row.food_id, source, ref ?? '', JSON.stringify(row));
        q.removeSource.run(source, ref, id);
        q.removeCandidate.run(source, ref, id);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return detail(id);
    }

    // A hand-made entry: typed from a label, or filled from an AH product and
    // perhaps corrected. Either way the person checked it, so it starts approved,
    // and it becomes the entry in use.
    if (action === 'add') {
      const text = (v, field, max) => {
        const t = String(v ?? '').trim().slice(0, max);
        if (!t) throw new NutritionError(400, `${field} is required`);
        return t;
      };
      const title = text(body.title, 'title', 200);
      const brand = text(body.brand, 'brand', 100);
      const macros = body.macros ?? {};
      const vals = MACRO_FIELDS.map((f) => macroOrNull(macros[f], f));
      for (const f of ['kcal', 'protein', 'carb', 'fat']) {
        if (vals[MACRO_FIELDS.indexOf(f)] == null) throw new NutritionError(400, `${f} is required`);
      }
      const unit = macros.basis_unit === 'ml' ? 'ml' : 'g';
      const ahId = body.ah_id == null || body.ah_id === '' ? null : int(body.ah_id);
      const source = ahId ? 'ah' : 'manual';
      // A product from Open Food Facts is one of your own, recognised by its ref.
      const offEan = !ahId && body.off && /^\d{8,14}$/.test(String(body.gtin ?? '')) ? String(body.gtin) : null;
      const ref = ahId ? String(ahId) : offEan ? `off-${offEan}` : `hand-${Date.now()}`;
      const opt = (v, max) => (v == null || v === '' ? null : String(v).slice(0, max));
      // It can also hang under a food that was merged into this one.
      q.insertEntry.run(q.sourceRow.get(id, source, ref)?.food_id ?? id, source, ref, title, brand, unit, ...vals,
        opt(body.sales_unit_size, 60), opt(body.gtin, 20), ahId ? 'ah_lookup' : 'manual');
      q.demoteOthers.run(id, source, ref);
      q.setState.run('confirmed', id);
      return detail(id);
    }

    if (action === 'merge') {
      const ids = Array.isArray(body.ids) ? body.ids.map(int) : [];
      if (!ids.length) throw new NutritionError(400, 'nothing to merge');
      if (ids.includes(id)) throw new NutritionError(400, 'cannot merge a food into itself');
      for (const other of ids) {
        if (!q.food.get(other)) throw new NutritionError(404, `no such food ${other}`);
        const root = q.rootOf.get(other)?.root;
        if (root === id) continue;
        // Whatever was merged into this one comes along, so no chain of pointers forms.
        q.repoint.run(id, other);
        q.setMerged.run(id, other);
      }
      // Guard against making this food a member of something it now owns.
      q.setMerged.run(null, id);
      return detail(id);
    }

    if (action === 'unmerge') {
      const member = int(body.member_id);
      const row = q.food.get(member);
      if (!row) throw new NutritionError(404, 'no such food');
      q.setMerged.run(null, member);
      return detail(id);
    }

    if (action === 'reject') {
      q.setState.run('rejected', id);
      return detail(id);
    }

    if (action === 'reopen') {
      q.setState.run('pending', id);
      return detail(id);
    }

    if (action === 'grams') {
      const g = body.grams === null ? null : macroOrNull(body.grams, 'grams');
      q.setGrams.run(g, id);
      return detail(id);
    }

    if (action === 'note') {
      const note = body.note == null ? null : String(body.note).slice(0, 500);
      q.setNote.run(note, id);
      return detail(id);
    }

    throw new NutritionError(400, 'unknown action');
  }


  function suggestions() {
    const foods = db.prepare(`
      SELECT f.id, f.name, f.brand, f.class,
             (SELECT SUM(g.times_logged) FROM food g WHERE g.id = f.id OR g.merged_into = f.id) AS times_logged,
             m.kcal
      FROM food f LEFT JOIN resolved_macro m ON m.food_id = f.id
      WHERE f.merged_into IS NULL
      ORDER BY times_logged DESC`).all();

    const parent = new Map(foods.map((f) => [f.id, f.id]));
    const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const ratio = (a, b) =>
      a.kcal == null || b.kcal == null || Math.min(a.kcal, b.kcal) <= 0
        ? null
        : Math.max(a.kcal, b.kcal) / Math.min(a.kcal, b.kcal);

    const warn = new Set();
    const refused = [];
    const similarity = prepareNames(foods.map((f) => f.name));
    for (let i = 0; i < foods.length; i++) {
      for (let j = i + 1; j < foods.length; j++) {
        const sc = similarity(i, j);
        if (sc < MERGE_MIN) continue;
        const r = ratio(foods[i], foods[j]);
        if (r != null && r > MERGE_MAX_RATIO) {
          refused.push({
            a: { id: foods[i].id, name: foods[i].name, kcal: foods[i].kcal },
            b: { id: foods[j].id, name: foods[j].name, kcal: foods[j].kcal },
            score: +sc.toFixed(2), ratio: +r.toFixed(2),
          });
          continue;
        }
        if (r != null && r > MERGE_WARN_RATIO) { warn.add(foods[i].id); warn.add(foods[j].id); }
        const ra = find(foods[i].id), rb = find(foods[j].id);
        if (ra !== rb) parent.set(rb, ra);
      }
    }

    const groups = new Map();
    for (const f of foods) {
      const r = find(f.id);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push({ ...f, warn: warn.has(f.id) });
    }

    const out = [...groups.values()]
      .filter((g) => g.length > 1)
      .map((g) => {
        const members = g.slice().sort((a, b) => b.times_logged - a.times_logged);
        return {
          rootId: members[0].id,
          total: members.reduce((t, x) => t + x.times_logged, 0),
          warn: members.some((x) => x.warn),
          members,
        };
      })
      .sort((a, b) => b.total - a.total);

    return { groups: out, refused: refused.slice(0, 40) };
  }

  return { summary, queue, detail, act, suggestions };
}
