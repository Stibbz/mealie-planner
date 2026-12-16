import { DatabaseSync } from 'node:sqlite';

const [,, dbPath, modeArg] = process.argv;
if (!dbPath) { console.error('usage: nevo-link.mjs <foods.db> [--apply]'); process.exit(1); }
const apply = modeArg === '--apply';

const db = new DatabaseSync(dbPath);
const STOP = new Set(['gemiddeld','vers','verse','naturel','soort','soorten',
                      'product','type','met','zonder','van','per','stuk']);
const norm = s => {
  const all = (s || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 2);
  const kept = all.filter(w => !STOP.has(w));
  return kept.length ? kept : all;
};

function wordSim(x, y) {
  if (x === y) return 1;
  const ratio = Math.min(x.length, y.length) / Math.max(x.length, y.length);
  if (x.startsWith(y) || y.startsWith(x)) return ratio >= 0.6 ? 0.9 : 0.4;
  if ((x.endsWith(y) || y.endsWith(x)) && Math.min(x.length, y.length) >= 4) return 0.8;
  if (x.includes(y) || y.includes(x)) return ratio >= 0.6 ? 0.75 : 0;
  const tri = w => { const o = new Set(); for (let i = 0; i < w.length - 2; i++) o.add(w.slice(i, i + 3)); return o; };
  const T1 = tri(x), T2 = tri(y);
  if (!T1.size || !T2.size) return 0;
  let h = 0; for (const t of T1) if (T2.has(t)) h++;
  const c = h / Math.min(T1.size, T2.size);
  return c >= 0.5 ? c * 0.8 : 0;
}
function compoundMatch(A, B) {
  const sa = A.join(''), sb = B.join('');
  if (sa.length !== sb.length) return false;
  const sortChars = x => [...x].sort().join('');
  if (sortChars(sa) !== sortChars(sb)) return false;
  return B.every(t => sa.includes(t)) || A.every(t => sb.includes(t));
}

function score(a, b) {
  const A = norm(a), B = norm(b);
  if (!A.length || !B.length) return 0;
  if (compoundMatch(A, B)) return 1;
  let total = 0;
  for (const x of A) { let best = 0; for (const y of B) best = Math.max(best, wordSim(x, y)); total += best; }
  const fwd = total / A.length;
  let rev = 0;
  for (const y of B) { let best = 0; for (const x of A) best = Math.max(best, wordSim(y, x)); rev += best; }
  let head = 0;
  for (const x of A) head = Math.max(head, wordSim(x, B[0]));
  return 0.6 * fwd + 0.2 * (rev / B.length) + 0.2 * head;
}

const hasNevo = db.prepare(
  `SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='nevo_food'`).get().n > 0;
if (!hasNevo) {
  console.error(`no nevo_food table in ${dbPath}.`);
  console.error('run nevo-import.mjs against this database first:');
  console.error(`  node nevo-import.mjs <path-to-nevo.xlsx> ${dbPath}`);
  process.exit(1);
}
const nFood = db.prepare(
  `SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='food'`).get().n;
if (!nFood) { console.error(`${dbPath} has no food table - wrong database file?`); process.exit(1); }
const nevo = db.prepare(`SELECT * FROM nevo_food WHERE kcal IS NOT NULL`).all();
if (!nevo.length) { console.error('nevo_food is empty - run nevo-import.mjs first'); process.exit(1); }

const targets = db.prepare(`
  SELECT q.id, q.name, q.brand, q.class, q.times_logged, q.reason, q.macro_source,
         y.kcal AS y_kcal, y.protein AS y_protein, y.carb AS y_carb, y.fat AS y_fat
  FROM review_queue q
  LEFT JOIN food_source y ON y.food_id = q.id AND y.source = 'yazio'
  WHERE q.reason IN ('no_macros','yazio_only')
     OR (q.class = 'generic' AND q.reason = 'substitute_macros')
  ORDER BY q.times_logged DESC`).all();

const insCand = db.prepare(`INSERT OR REPLACE INTO food_candidate
  (food_id,source,source_ref,title,category,score) VALUES (?,'nevo',?,?,?,?)`);

const ins = db.prepare(`INSERT OR REPLACE INTO food_source
  (food_id,source,source_ref,source_name,basis_unit,kcal,protein,carb,fat,satfat,sugar,fiber,salt,
   sales_unit_size,gtin,match_status,match_score,macro_delta,is_substitute)
  VALUES (?,'nevo',?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,?,?,?,?)`);


function storeCandidates(foodId, scored) {
  const chosen = [];
  for (const c of scored) {
    if (chosen.length >= 6 || c.s < 0.30) break;
    chosen.push(c);
  }
  const have = new Set(chosen.map(c => c.n.nevocode));
  let added = 0;
  for (const c of scored) {
    if (added >= 3) break;
    if (c.s < 0.30 || have.has(c.n.nevocode)) continue;
    if (!/\bgem\b/i.test(c.n.name)) continue;
    chosen.push(c); have.add(c.n.nevocode); added++;
  }
  for (const c of chosen)
    insCand.run(foodId, c.n.nevocode, c.n.name, c.n.food_group ?? null, +c.s.toFixed(2));
}

const MIN = 0.40;
const rel = (a, b) => (a == null || b == null) ? null : Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1);
const out = [];

for (const t of targets) {
  const toks = n => norm(n.name).length;
  const scored = nevo.map(n => ({ n, s: score(t.name, n.name) })).sort((x, y) => {
    if (Math.abs(y.s - x.s) > 0.02) return y.s - x.s;
    const g = n => /\bgem\b/i.test(n.name) ? 0 : 1;
    return g(x.n) - g(y.n)
        || toks(x.n) - toks(y.n)
        || x.n.name.length - y.n.name.length;
  });
  const best = scored[0];
  if (!best || best.s < MIN) {
    if (apply) storeCandidates(t.id, scored);
    out.push({ ...t, status: 'no_nevo_match', top: scored.slice(0, 3) });
    continue;
  }

  const d = [rel(t.y_kcal, best.n.kcal), rel(t.y_protein, best.n.protein),
             rel(t.y_carb, best.n.carb), rel(t.y_fat, best.n.fat)].filter(x => x != null);
  const delta = d.length ? +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(3) : null;

  const status = (best.s >= 0.75 && (delta == null || delta <= 0.20)) ? 'nevo_auto'
               : (delta != null && delta <= 0.35) ? 'nevo_probable' : 'nevo_review';
  const sub = status === 'nevo_auto' && t.class === 'generic' ? 0 : 1;

  if (apply) {
    storeCandidates(t.id, scored);
    const n = best.n;
    ins.run(t.id, n.nevocode, n.name, n.basis_unit, n.kcal, n.protein, n.carb, n.fat,
      n.satfat, n.sugar, n.fiber, n.salt, status, +best.s.toFixed(2), delta, sub);
  }
  out.push({ ...t, status, matched: best.n.name, code: best.n.nevocode, s: +best.s.toFixed(2), delta,
             nevo_kcal: best.n.kcal, nevo_protein: best.n.protein, sub });
}

const by = {};
for (const r of out) (by[r.status] ??= []).push(r);
console.log(`=== NEVO link ${apply ? '(APPLIED)' : '(DRY RUN)'} : ${targets.length} targets vs ${nevo.length} NEVO foods ===`);
for (const [k, v] of Object.entries(by)) console.log(`  ${k.padEnd(16)} ${v.length}`);

console.log('\n=== matches, by how often you logged them ===');
for (const r of out.filter(r => r.status !== 'no_nevo_match').slice(0, 25))
  console.log(`  ${String(r.times_logged).padStart(3)}x ${String(r.name).padEnd(24)} -> ${String(r.matched).padEnd(34)} s=${r.s} d=${r.delta} ${r.status}${r.sub ? ' [substitute]' : ''}`);

const nm = by.no_nevo_match ?? [];
if (nm.length) {
  console.log('\n=== no NEVO match (stay on current source) ===');
  for (const r of nm.slice(0, 20))
    console.log(`  ${String(r.times_logged).padStart(3)}x ${String(r.name).padEnd(24)} best: ${r.top.map(t => t.n.name + '(' + t.s.toFixed(2) + ')').join(', ')}`);
}
if (!apply) console.log('\nnothing written. re-run with --apply to write these rows.');
db.close();
