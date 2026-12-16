import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const [,, repPath, matchPath, dbPath, schemaPath] = process.argv;
if (!repPath || !matchPath || !dbPath || !schemaPath) {
  console.error('usage: import.mjs <repertoire.json> <ah-matches.json> <out.db> <schema.sql>');
  process.exit(1);
}

const rep     = JSON.parse(readFileSync(repPath, 'utf8'));
const matches = JSON.parse(readFileSync(matchPath, 'utf8'));
const byId    = new Map(rep.map(r => [r.product_id, r]));

const db = new DatabaseSync(dbPath);
db.exec(readFileSync(schemaPath, 'utf8'));

const slugged = new Set();
function slugify(name, brand) {
  const base = [brand, name].filter(Boolean).join(' ')
    .toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'food';
  let s = base, n = 1;
  while (slugged.has(s)) s = `${base}-${++n}`;
  slugged.add(s);
  return s;
}

const USDA = /^cup|\.|^quart|^ounce|^pound|^fl[ _]?oz/i;
const HOUSEHOLD = new Set(['slice','portion','piece','tablespoon','teaspoon','can','bottle',
                           'glass','cup','bowl','package','bar','egg','fillet','standard']);

function portionSuspect(name, grams) {
  if (grams == null || grams <= 0) return 1;
  if (grams < 3 && HOUSEHOLD.has(name.toLowerCase()) &&
      !['teaspoon','tablespoon'].includes(name.toLowerCase())) return 1;
  if (grams > 2000) return 1;
  return 0;
}

function salesUnitGrams(text) {
  if (!text) return null;
  const m = /([\d.,]+)\s*(g|gram|kg|ml|l|liter)\b/i.exec(text);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  const u = m[2].toLowerCase();
  if (u === 'kg') return v * 1000;
  if (u === 'l' || u === 'liter') return v * 1000;
  return v;
}

const insFood = db.prepare(`INSERT INTO food
  (slug,name,brand,class,base_unit,times_logged,default_grams,review_state)
  VALUES (?,?,?,?,?,?,?,?)`);
const insSource = db.prepare(`INSERT OR IGNORE INTO food_source
  (food_id,source,source_ref,source_name,basis_unit,kcal,protein,carb,fat,satfat,sugar,fiber,salt,
   sales_unit_size,gtin,match_status,match_score,macro_delta,is_substitute)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
const insPortion = db.prepare(`INSERT OR IGNORE INTO food_portion
  (food_id,source,name,grams,is_usda_shape,is_suspect) VALUES (?,?,?,?,?,?)`);
const insCand = db.prepare(`INSERT OR IGNORE INTO food_candidate
  (food_id,source,source_ref,title,category,score) VALUES (?,?,?,?,?,?)`);

const SUBSTITUTE = new Set(['probable','review']);
const stats = { food: 0, ah_macro: 0, yazio_macro: 0, portions: 0, candidates: 0,
                suspect: 0, usda: 0, ah_pack: 0 };

db.exec('BEGIN');
for (const row of matches) {
  const y = row.yazio;
  const r = byId.get(y.product_id);
  const cls = r?.class ?? 'generic';
  const amounts = r?.amounts_logged ?? [];
  const median = amounts.length
    ? amounts.slice().sort((a, b) => a - b)[Math.floor(amounts.length / 2)]
    : null;

  const foodId = insFood.run(
    slugify(y.name, y.producer), y.name, y.producer ?? null, cls,
    y.base_unit === 'ml' ? 'ml' : 'g', y.times_logged ?? 0, median,
    'pending'
  ).lastInsertRowid;
  stats.food++;

  const p = y.per_100 ?? {};
  insSource.run(foodId, 'yazio', y.product_id, y.name,
    y.base_unit === 'ml' ? 'ml' : 'g',
    p.kcal ?? null, p.protein ?? null, p.carb ?? null, p.fat ?? null,
    null, null, p.fiber ?? null, null,
    null, null, null, null, null, 0);
  if (p.kcal != null) stats.yazio_macro++;

  if (row.ah) {
    const a = row.ah, m = a.macros;
    const sub = SUBSTITUTE.has(row.status) ? 1 : 0;
    insSource.run(foodId, 'ah', String(a.id), a.title,
      m?.basis_unit ?? null,
      m?.kcal ?? null, m?.protein ?? null, m?.carb ?? null, m?.fat ?? null,
      m?.satfat ?? null, m?.sugar ?? null, m?.fiber ?? null, m?.salt ?? null,
      a.salesUnitSize ?? null, a.gtin ?? null,
      row.status, a.name_score ?? null, row.macro_delta ?? null, sub);
    if (m?.kcal != null) stats.ah_macro++;

    const packG = salesUnitGrams(a.salesUnitSize);
    if (packG != null) {
      insPortion.run(foodId, 'ah', 'verpakking', packG, 0, packG > 5000 ? 1 : 0);
      stats.ah_pack++; stats.portions++;
    }
  }

  for (const s of y.servings ?? []) {
    const usda = USDA.test(s.serving) ? 1 : 0;
    const susp = portionSuspect(s.serving, s.amount);
    insPortion.run(foodId, 'yazio', s.serving, s.amount ?? null, usda, susp);
    stats.portions++;
    if (usda) stats.usda++;
    if (susp) stats.suspect++;
  }

  for (const amt of amounts) {
    insPortion.run(foodId, 'logged', `logged ${amt}`, amt, 0, 0);
    stats.portions++;
  }

  const cands = row.candidates ?? row.alternatives ?? [];
  for (const c of cands) {
    insCand.run(foodId, 'ah', String(c.id), c.title, c.category ?? null, c.s ?? null);
    stats.candidates++;
  }
}
db.exec('COMMIT');

const q = sql => db.prepare(sql).all();
console.log('=== imported ===');
for (const [k, v] of Object.entries(stats)) console.log(` ${k.padEnd(12)} ${v}`);

console.log('\n=== resolved macro source ===');
for (const r of q(`SELECT source, is_substitute, COUNT(*) n FROM resolved_macro
                   GROUP BY source, is_substitute ORDER BY n DESC`))
  console.log(` ${r.source.padEnd(6)} substitute=${r.is_substitute}  ${r.n}`);

console.log('\n=== foods with no macros at all ===');
for (const r of q(`SELECT COUNT(*) n FROM food f
                   LEFT JOIN resolved_macro m ON m.food_id=f.id WHERE m.food_id IS NULL`))
  console.log(` ${r.n}`);

console.log('\n=== needs_review by reason ===');
for (const r of q(`SELECT reason, COUNT(*) n FROM needs_review GROUP BY reason ORDER BY n DESC`))
  console.log(` ${String(r.reason).padEnd(20)} ${r.n}`);

console.log('\n=== top review queue by times_logged ===');
for (const r of q(`SELECT name, brand, class, times_logged, reason
                   FROM needs_review ORDER BY times_logged DESC LIMIT 15`))
  console.log(` ${String(r.times_logged).padStart(3)}x  ${String(r.name).padEnd(28)} ${String(r.reason).padEnd(18)} ${r.class}`);

console.log('\n=== portion conflicts >20% ===');
const pc = q(`SELECT * FROM portion_conflict ORDER BY rel_delta DESC LIMIT 10`);
console.log(` ${pc.length} shown`);
for (const r of pc)
  console.log(` ${String(r.food_name).padEnd(24)} ${String(r.portion).padEnd(14)} ${r.source_a}=${r.grams_a} ${r.source_b}=${r.grams_b}  ${r.rel_delta}`);

db.close();
