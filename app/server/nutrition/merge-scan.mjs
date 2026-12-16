import { DatabaseSync } from 'node:sqlite';

const dbPath = process.argv[2] ?? '../../../data/foods.db';
const MIN = Number(process.env.MIN_SCORE || 0.72);
const db = new DatabaseSync(dbPath);

const STOP = new Set(['gemiddeld', 'vers', 'verse', 'naturel', 'met', 'zonder', 'van', 'per', 'stuk']);
const norm = (s) => {
  const all = (s || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
  const kept = all.filter((w) => !STOP.has(w));
  return kept.length ? kept : all;
};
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
  let h = 0; for (const t of T1) if (T2.has(t)) h++;
  const c = h / Math.min(T1.size, T2.size);
  return c >= 0.5 ? c * 0.8 : 0;
}
function sim(a, b) {
  const A = norm(a), B = norm(b);
  if (!A.length || !B.length) return 0;
  if (compound(A, B)) return 1;
  const dir = (X, Y) => X.reduce((t, x) => t + Math.max(...Y.map((y) => wordSim(x, y))), 0) / X.length;
  return Math.min(dir(A, B), dir(B, A));
}

const foods = db.prepare(`
  SELECT f.id, f.name, f.brand, f.class, f.times_logged, f.merged_into,
         m.kcal, m.protein
  FROM food f LEFT JOIN resolved_macro m ON m.food_id = f.id
  WHERE f.merged_into IS NULL ORDER BY f.times_logged DESC`).all();

const parent = new Map(foods.map((f) => [f.id, f.id]));
const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };

// Dutch compounds make "knoflook"/"knoflooksaus" and "kaas"/"pindakaas" look alike.
// Names cannot separate those; energy can. Refuse a pair where one is more than
// twice the other, and flag the merely-suspicious ones for the person to judge.
const MAX_RATIO = Number(process.env.MAX_KCAL_RATIO || 2.0);
const WARN_RATIO = 1.35;
const ratio = (a, b) =>
  a?.kcal == null || b?.kcal == null || Math.min(a.kcal, b.kcal) <= 0
    ? null
    : Math.max(a.kcal, b.kcal) / Math.min(a.kcal, b.kcal);

const warn = new Map();
const rejected = [];
for (let i = 0; i < foods.length; i++) {
  for (let j = i + 1; j < foods.length; j++) {
    const s = sim(foods[i].name, foods[j].name);
    if (s < MIN) continue;
    const r = ratio(foods[i], foods[j]);
    if (r != null && r > MAX_RATIO) {
      rejected.push([foods[i], foods[j], s, r]);
      continue;
    }
    if (r != null && r > WARN_RATIO) {
      warn.set(foods[i].id, true);
      warn.set(foods[j].id, true);
    }
    union(foods[i].id, foods[j].id);
  }
}

const groups = new Map();
for (const f of foods) {
  const r = find(f.id);
  if (!groups.has(r)) groups.set(r, []);
  groups.get(r).push(f);
}

const out = [...groups.values()].filter((g) => g.length > 1)
  .sort((a, b) => b.reduce((t, x) => t + x.times_logged, 0) - a.reduce((t, x) => t + x.times_logged, 0));

console.log(`=== ${out.length} suggested merges (threshold ${MIN}) ===\n`);
for (const g of out) {
  const sorted = g.slice().sort((a, b) => b.times_logged - a.times_logged);
  const total = sorted.reduce((t, x) => t + x.times_logged, 0);
  console.log(`  ${sorted[0].name}  (${total}x combined)`);
  for (const f of sorted) {
    const kc = f.kcal == null ? '   –   ' : String(Math.round(f.kcal)).padStart(4) + ' kcal';
    console.log(`     #${String(f.id).padStart(3)}  ${String(f.times_logged).padStart(3)}x  ${kc}  ${f.name}${f.brand ? '  [' + f.brand + ']' : ''}${warn.get(f.id) ? '   << check: energy differs' : ''}`);
  }
  console.log();
}
if (rejected.length) {
  console.log(`=== ${rejected.length} look-alikes refused (energy too different) ===`);
  for (const [a, b, s2, r] of rejected)
    console.log(`  ${a.name} / ${b.name}  name=${s2.toFixed(2)}  ${Math.round(a.kcal)} vs ${Math.round(b.kcal)} kcal (${r.toFixed(1)}x)`);
  console.log();
}
if (process.env.JSON) {
  console.log(JSON.stringify(out.map((g) => g.map((f) => f.id))));
}
db.close();
