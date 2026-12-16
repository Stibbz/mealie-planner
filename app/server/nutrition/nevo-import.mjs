import { DatabaseSync } from 'node:sqlite';
import { readTable } from './table.mjs';

import { existsSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

let [,, filePath, dbPath, version = 'NEVO-online 2025/9.0'] = process.argv;
if (!dbPath) dbPath = '../../../data/foods.db';

const SEARCH = [join(homedir(), 'Downloads'), join(homedir(), 'Desktop'),
                join(homedir(), 'Documents'), process.cwd(),
                join(import.meta.dirname, '../../../data/nevo')];

function discover(dirs) {
  const hits = [];
  for (const d of dirs) {
    let entries = [];
    try { entries = readdirSync(d); } catch { continue; }
    for (const f of entries) {
      if (!/\.(xlsx|xls|csv|zip)$/i.test(f)) continue;
      const full = join(d, f);
      try {
        const st = statSync(full);
        if (st.isFile() && st.size > 0) hits.push({ full, mtime: st.mtimeMs, size: st.size });
      } catch {}
    }
  }
  return hits.sort((a, b) => b.mtime - a.mtime);
}

if (!filePath || !existsSync(filePath)) {
  if (filePath) console.error(`not found: ${filePath}\n`);
  const hits = discover(SEARCH);
  const nevoish = hits.filter(h => /nevo|voeding|portie/i.test(h.full));
  const pick = nevoish[0] ?? null;
  if (pick) {
    console.error(`using the newest NEVO-looking spreadsheet found:\n  ${pick.full}\n`);
    filePath = pick.full;
  } else {
    console.error('no NEVO spreadsheet found. Searched:');
    for (const d of SEARCH) console.error(`  ${d}`);
    if (hits.length) {
      console.error('\nspreadsheets present, none named like NEVO - pass one explicitly:');
      for (const h of hits.slice(0, 10)) console.error(`  ${h.full}`);
    } else {
      console.error('\nno .xlsx/.xls/.csv/.zip files at all in those folders.');
      console.error('Download NEVO first (accept the terms, then use the link it gives):');
      console.error('  https://www.rivm.nl/form/nevo-online-gegevensbestand-2');
    }
    process.exit(1);
  }
}

let rows;
try {
  rows = readTable(filePath);
} catch (e) {
  console.error(`cannot read the NEVO file.\n  ${e.message}`);
  console.error('\ntip: tab-complete the path so the shell confirms the file exists,');
  console.error('and avoid < > in a filename - zsh reads those as redirects.');
  process.exit(1);
}
const headerIdx = rows.findIndex(r => r.some(c => /nevo.?code/i.test(String(c ?? ''))));
if (headerIdx < 0) {
  console.error('no header row containing "Nevocode" found. First 5 rows:');
  rows.slice(0, 5).forEach((r, i) => console.error(' ', i, JSON.stringify(r.slice(0, 12))));
  process.exit(1);
}
const header = rows[headerIdx].map(c => String(c ?? '').trim());
const body = rows.slice(headerIdx + 1).filter(r => String(r?.[0] ?? '').trim() !== '');

const norm = s => s.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]/g, '');
const UNIT_SUFFIX = /\((?:g|mg|ug|mcg|kj|kcal|%|gram|milligram|microgram)\)/gi;
const keys = s => {
  const raw = norm(s);
  const stripped = norm(String(s).replace(UNIT_SUFFIX, ''));
  return raw === stripped ? [raw] : [raw, stripped];
};

const SPEC = [
  ['nevocode',  [/^nevo.?code$/]],
  ['satfat',    [/^fasat$/, /verz.*vet/, /^verzadigdvet/]],
  ['sugar',     [/^sugar$/, /monodisachariden/, /^suikers$/]],
  ['fiber',     [/^fibt$/, /^fibtg$/, /^vezel/, /voedingsvezel/]],
  ['sodium_mg', [/^na$/, /^natrium/, /^sodium/]],
  ['kcal',      [/^enercc$/, /^kcal$/, /energiekcal/]],
  ['protein',   [/^prot$/, /^eiwit/, /^protein$/]],
  ['carb',      [/^cho$/, /^koolhydraten/, /^koolhydr/]],
  ['fat',       [/^fat$/, /^vet$/, /^vettotaal/]],
  ['name_en',   [/engelsenaam/, /^englishname/, /^foodname$/]],
  ['name',      [/voedingsmiddelnaam/, /dutchfoodname/, /^nederlandsenaam/, /^naam/]],
  ['food_group',[/voedingsmiddelgroep/, /^groep/, /^foodgroup/]],
  ['basis_unit',[/hoeveelheid/, /^quantity$/, /^eenheid/, /^unit$/]],
  ['version',   [/nevoversie/, /nevoversion/]],
];

const col = {}, claimed = new Set();
for (const [field, pats] of SPEC) {
  for (let i = 0; i < header.length; i++) {
    if (claimed.has(i)) continue;
    const hs = keys(header[i]).filter(Boolean);
    if (hs.length && pats.some(p => hs.some(h => p.test(h)))) { col[field] = i; claimed.add(i); break; }
  }
}

console.log(`header row ${headerIdx}, ${header.length} columns, ${body.length} data rows`);
console.log('mapped columns:');
for (const [field] of SPEC) {
  console.log(`  ${field.padEnd(11)} ${col[field] != null ? `[${col[field]}] ${header[col[field]]}` : '-- NOT FOUND --'}`);
}
for (const req of ['nevocode', 'name', 'kcal', 'protein', 'carb', 'fat']) {
  if (col[req] == null) { console.error(`\nrequired column "${req}" not mapped; aborting`); process.exit(1); }
}

const num = v => {
  if (v == null) return null;
  let s = String(v).trim();
  if (s === '' || /^(n\.?v\.?t|onbekend|-|\.)$/i.test(s)) return null;
  s = s.replace(/\s/g, '');
  if (/,\d+$/.test(s) && !/\./.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s.replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const get = (r, f) => col[f] == null ? null : r[col[f]];

const db = new DatabaseSync(dbPath);
db.exec(`CREATE TABLE IF NOT EXISTS nevo_food (
  nevocode TEXT PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, food_group TEXT,
  basis_unit TEXT NOT NULL DEFAULT 'g', kcal REAL, protein REAL, carb REAL, fat REAL,
  satfat REAL, sugar REAL, fiber REAL, sodium_mg REAL, salt REAL, version TEXT)`);

const ins = db.prepare(`INSERT OR REPLACE INTO nevo_food
  (nevocode,name,name_en,food_group,basis_unit,kcal,protein,carb,fat,satfat,sugar,fiber,sodium_mg,salt,version)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

let n = 0, skipped = 0, noKcal = 0;
db.exec('BEGIN');
for (const r of body) {
  const code = String(get(r, 'nevocode') ?? '').trim();
  const name = String(get(r, 'name') ?? '').trim();
  if (!code || !name) { skipped++; continue; }
  const na = num(get(r, 'sodium_mg'));
  const unitRaw = String(get(r, 'basis_unit') ?? '').toLowerCase();
  const rowVersion = String(get(r, 'version') ?? '').trim();
  const kcal = num(get(r, 'kcal'));
  if (kcal == null) noKcal++;
  ins.run(code, name, String(get(r, 'name_en') ?? '').trim() || null,
    String(get(r, 'food_group') ?? '').trim() || null,
    unitRaw.includes('ml') ? 'ml' : 'g',
    kcal, num(get(r, 'protein')), num(get(r, 'carb')), num(get(r, 'fat')),
    num(get(r, 'satfat')), num(get(r, 'sugar')), num(get(r, 'fiber')),
    na, na == null ? null : +(na * 2.542 / 1000).toFixed(3), rowVersion || version);
  n++;
}
db.exec('COMMIT');

console.log(`\nimported ${n} NEVO foods (${skipped} skipped, ${noKcal} without kcal)`);
const probe = db.prepare(`SELECT nevocode,name,kcal,protein,carb,fat,fiber,salt FROM nevo_food
  WHERE name LIKE 'appel%' OR name LIKE 'komkommer%' OR name LIKE '%ei gekookt%'
     OR name LIKE 'ei,%' OR name LIKE 'courgette%' OR name LIKE 'ui %' OR name LIKE 'uien%'
  ORDER BY name LIMIT 20`).all();
console.log('\nspot check (the foods AH has no nutrition for):');
for (const r of probe) console.log(' ', JSON.stringify(r));
db.close();
