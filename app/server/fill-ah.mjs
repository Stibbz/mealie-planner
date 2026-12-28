// Gives every ingredient of your recipes a product from ah.nl, in two steps:
//   node server/fill-ah.mjs           looks everything up and writes DATA_DIR/ah-fill.tsv; changes nothing
//   node server/fill-ah.mjs --apply   saves the products that have a number in the column ah_id
// It talks to the running app as you, with a Mealie API token (MEALIE_TOKEN, or it asks for one).
// Products you made, changed or hearted yourself, and ingredients already on AH, are left alone.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { ahItem, searchAh } from './ah.mjs';
import { isWater } from './counter.mjs';

const COLUMNS = ['status', 'ingredient', 'ah_id', 'product', 'kcal', 'now', 'options'];
const RANK = { manual: 0, ah: 1, nevo: 2, yazio: 3 };
const MACROS = ['kcal', 'protein', 'carb', 'fat'];
/** Words that don't make it another product. */
const PLAIN = new Set(['ah', 'albert', 'heijn', 'de', 'het', 'een', 'en', 'met', 'van', 'per', 'stuk', 'biologisch', 'bio', 'vers', 'terra']);

/** One spelling for singular and plural: tomaat/tomaten, ui/uien, ei/eieren, olijf/olijven. */
const stem = (w) => {
  let r = w;
  if (/eren$/.test(r) && r.length > 5) r = r.slice(0, -4);
  else if (/en$/.test(r) && r.length > 3) r = r.slice(0, -2);
  else if (/s$/.test(r) && r.length > 4) r = r.slice(0, -1);
  return r.replace(/([aeou])\1(?=[^aeiou]$)/, '$1').replace(/([^aeiou])\1$/, '$1').replace(/v$/, 'f').replace(/z$/, 's');
};
const words = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/['’]s\b/g, '')
  .replace(/\([^)]*\)/g, ' ').replace(/\d+([.,]\d+)?\s*(kg|g|gram|ml|cl|l|liter|stuks?)\b/g, ' ')
  .split(/[^a-z0-9]+/).filter(Boolean);
const telling = (s) => words(s).filter((w) => !PLAIN.has(w)).map(stem);

export const complete = (i) => i.has_nutrition && MACROS.every((f) => i[f] != null);

/** The values are those of the same kind of food: room for another brand, not for another product. */
export function agrees(item, ref) {
  const near = (a, b, slack) => Math.abs(a - b) <= Math.max(slack, 0.25 * Math.max(a, b));
  return near(item.kcal, ref.kcal, 15) && near(item.protein, ref.p, 4) && near(item.carb, ref.c, 4) && near(item.fat, ref.f, 4);
}

/**
 * Which AH product an ingredient is. `sure` only when every word of the ingredient is in the product's
 * name, and its values fit the ones the ingredient has now. Without values to compare, only a product
 * with no other words in its name will do. `options` has everything with values, the likeliest first.
 */
export function choose(label, ref, items) {
  const want = telling(label);
  const options = items.filter(complete).map((item, rank) => {
    const theirs = telling(item.title);
    const brand = telling(item.brand);
    const missing = want.filter((w) => !theirs.includes(w)).length;
    const extra = theirs.filter((w) => !want.includes(w) && !brand.includes(w)).length;
    const sure = want.length > 0 && !missing && (ref ? agrees(item, ref) : !extra);
    return { item, rank, missing, extra, sure, own: item.brand === 'AH' };
  }).sort((a, b) => b.sure - a.sure || a.missing - b.missing || a.extra - b.extra || b.own - a.own || a.rank - b.rank);
  return { sure: options[0]?.sure ? options[0].item : null, options: options.map((o) => o.item) };
}

/** The product the app uses now for an ingredient (pickVariant in src/lib/counter.ts). */
export function inUse(variants, last) {
  return variants.find((v) => v.key === last) ?? variants.find((v) => v.fav)
    ?? [...variants].sort((a, b) => Number(b.approved) - Number(a.approved) || RANK[a.source] - RANK[b.source])[0] ?? null;
}
export const keeps = (v) => !!v && (v.source === 'ah' || v.source === 'manual' || v.fav || v.edited);

/**
 * A product goes under the food the app matched only when the ingredient names it ("Rode ui" under "Ui").
 * That match also takes parts of words, and "Sinaasappel" is no "Appel".
 */
export const belongs = (label, food) => {
  const own = telling(label);
  const theirs = telling(food);
  return theirs.length > 0 && theirs.every((w) => own.includes(w));
};

const cell = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const toTsv = (rows) => [COLUMNS, ...rows.map((r) => COLUMNS.map((c) => cell(r[c])))].map((r) => r.join('\t')).join('\n') + '\n';
/** Reads the list back, also after a spreadsheet saved it (quotes, Windows line ends, BOM). */
export function fromTsv(text) {
  const [head, ...lines] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
    .map((l) => l.split('\t').map((c) => (/^".*"$/.test(c) ? c.slice(1, -1).replace(/""/g, '"') : c).trim()));
  if (!head?.includes('ingredient') || !head.includes('ah_id')) throw new Error('the list has no columns "ingredient" and "ah_id"; keep it tab separated');
  return lines.map((l) => Object.fromEntries(head.map((c, i) => [c, l[i] ?? ''])));
}
/** 123456, or wi123456 as in the address of a product on ah.nl. */
export const idOf = (s) => (/^(?:wi)?(\d{1,12})$/i.exec(s ?? '')?.[1] ?? null);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const APP = (process.env.APP_URL || `http://127.0.0.1:${process.env.PORT || 8080}`).replace(/\/+$/, '');
  const FILE = resolve(process.env.FILL_FILE || join(process.env.DATA_DIR || '/data', 'ah-fill.tsv'));
  const PAUSE = Number(process.env.PAUSE_MS ?? 400);
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--apply')) throw new Error(`unknown option ${args.find((a) => a !== '--apply')}; there is only --apply`);
  const apply = args.includes('--apply');

  let token = process.env.MEALIE_TOKEN;
  if (!token) {
    if (!process.stdin.isTTY) throw new Error('set MEALIE_TOKEN, or run it with a terminal (docker exec -it)');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    token = await rl.question('Mealie API token: ');
    rl.close();
  }
  token = token.trim();

  async function call(method, path, body) {
    const r = await fetch(APP + path, {
      method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch((e) => { throw new Error(`the app does not answer at ${APP} (${e.cause?.code ?? e.message})`); });
    const j = await r.json().catch(() => null);
    if (r.status === 401) throw new Error('Mealie does not accept this token');
    if (!r.ok || j == null) throw new Error(`${path}: ${j?.error ?? `HTTP ${r.status}`}`);
    return j;
  }
  /** AH gets time to recover when it stops answering. */
  async function patiently(fn) {
    for (const pause of [5, 20, 60]) {
      try {
        return await fn();
      } catch (e) {
        if (e.upstream === 403) throw new Error('ah.nl blocks requests from this server (403)', { cause: e });
        console.log(`  ah.nl: ${e.message}; again in ${pause} s`);
        await wait(process.env.PAUSE_MS === '0' ? 0 : pause * 1000);
      }
    }
    return fn();
  }

  // Every ingredient, the way the app names them (normalize in src/lib/model.ts).
  const today = new Date().toISOString().slice(0, 10);
  const counter = await call('GET', `/api/counter?from=${today}&to=${today}`);
  const ings = new Map();
  const note = (k, label) => ings.set(k, { k, label, n: (ings.get(k)?.n ?? 0) + 1 });
  const { items: recipes } = await call('GET', '/mealie/api/recipes?page=1&perPage=-1');
  for (const r of recipes) {
    const full = await call('GET', `/mealie/api/recipes/${encodeURIComponent(r.slug)}`);
    const names = new Map((full.recipeIngredient ?? []).filter((i) => i.food?.name?.trim()).map((i) => [i.food.name.trim().toLowerCase(), i.food.name.trim()]));
    for (const [k, label] of names) note(k, label);
  }
  for (const r of counter.recipes ?? []) if (!r.gone) for (const i of r.ings) note(i.k, i.label);
  for (const [k, i] of ings) if (isWater(i.label)) ings.delete(k);

  const info = {};
  const all = [...ings.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'nl'));
  for (let i = 0; i < all.length; i += 250) Object.assign(info, await call('POST', '/api/counter/variants', { items: all.slice(i, i + 250).map(({ k, label }) => ({ k, label })) }));
  const now = (k) => inUse(info[k]?.variants ?? [], counter.lastVariant[k]);
  const todo = all.filter((i) => !keeps(now(i.k)));
  console.log(`${recipes.length} recipes, ${all.length} ingredients: ${all.length - todo.length} stay as they are, ${todo.length} to fill`);

  const list = existsSync(FILE) ? fromTsv(readFileSync(FILE, 'utf8')) : [];
  const byKey = new Map(list.map((r) => [r.ingredient.toLowerCase(), r]));

  if (!apply) {
    const rows = [];
    let misses = 0;
    let stopped = false;
    for (const [n, i] of todo.entries()) {
      const before = byKey.get(i.k);
      // What was found or decided before stays, so a second run only does the rest.
      if (before?.ah_id) {
        rows.push(before);
        continue;
      }
      const ref = now(i.k);
      const row = { status: 'none', ingredient: i.label, now: ref ? `${ref.source} ${ref.name} ${Math.round(ref.kcal)} kcal` : 'no values' };
      rows.push(row);
      if (stopped) {
        row.status = 'error';
        continue;
      }
      try {
        const items = await patiently(async () => {
          const r = i.label.length < 2 ? { items: [] } : await searchAh(i.label);
          if (r.items.some((x) => x.failed)) throw new Error('not every product was answered');
          return r.items;
        });
        misses = 0;
        const { sure, options } = choose(i.label, ref, items);
        if (options.length) row.status = 'check';
        if (sure) Object.assign(row, { status: 'ok', ah_id: sure.id, product: sure.title, kcal: sure.kcal });
        row.options = options.map((o) => `${o.id} ${o.title} ${o.kcal} kcal`).join(' | ');
      } catch (e) {
        row.status = 'error';
        // Asking on after a refusal only makes it last longer.
        if (e.cause?.upstream === 403) console.log(`  ${e.message}`);
        if (++misses === 3 || e.cause?.upstream === 403) stopped = true;
      }
      console.log(`${String(n + 1).padStart(4)}/${todo.length} ${row.status.padEnd(5)} ${i.label}${row.product ? ` = ${row.product}` : ''}`);
      await wait(PAUSE);
    }
    writeFileSync(`${FILE}.new`, toTsv(rows));
    renameSync(`${FILE}.new`, FILE);
    const count = (s) => rows.filter((r) => r.status === s).length;
    console.log(`\n${count('ok')} found, ${count('check')} to choose yourself, ${count('none')} not at AH with values, ${count('error')} not looked up.`);
    if (stopped) console.log('ah.nl stopped answering. Run this again later: it goes on where it was.');
    console.log(`The list is in ${FILE}. Nothing is saved yet; that is what --apply does.`);
    if (stopped) process.exitCode = 1;
    return;
  }

  if (!list.length) throw new Error(`no list at ${FILE}; run this without --apply first`);
  let saved = 0;
  let failed = 0;
  for (const i of todo) {
    const raw = byKey.get(i.k)?.ah_id;
    if (!raw || raw === '-') continue;
    try {
      const id = idOf(raw);
      if (!id) throw new Error(`"${raw}" is not a product number`);
      const p = await patiently(() => ahItem(Number(id)));
      if (!p) throw new Error(`AH has no product ${id}`);
      if (!complete(p)) throw new Error(`${p.title} has no complete values at AH`);
      const match = info[i.k]?.food;
      const food = match && belongs(i.label, match.name) ? match.id : null;
      const have = food != null && (info[i.k]?.variants ?? []).find((v) => v.source === 'ah' && v.key.endsWith(`:ah:${id}`));
      if (have && (have.edited || have.fav)) throw new Error(`${p.title} is already there with your own changes; pick it in the app`);
      if (have) await call('POST', `/api/nutrition/food/${food}`, { action: 'remove', source: 'ah', source_ref: id });
      await call('POST', '/api/counter/product', {
        k: i.k, label: i.label, kind: 'ah', food_id: food, ah_id: p.id, title: p.title, brand: p.brand, sales_unit_size: p.sales_unit_size, gtin: p.gtin,
        serving_g: p.serving_g, unit: p.basis_unit, kcal: p.kcal, c: p.carb, p: p.protein, f: p.fat, sugar: p.sugar, fiber: p.fiber, satfat: p.satfat,
      });
      saved++;
      console.log(`saved  ${i.label} = ${p.title} (${p.kcal} kcal)`);
    } catch (e) {
      failed++;
      console.log(`FAILED ${i.label}: ${e.message}`);
      if (e.cause?.upstream === 403) break;
    }
    await wait(PAUSE);
  }
  console.log(`\n${saved} saved, ${failed} failed. Refresh the app to see them.`);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
