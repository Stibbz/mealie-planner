// End-to-end: real server.mjs against a fake Mealie and a fixture database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { insideWordOnly, migrate, tasteOnly } from '../migrations.mjs';
import { servingGrams, weightOf } from '../ah.mjs';
import { likeness } from '../barcode.mjs';
import { buildFoods } from './fixture.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'kk-'));
const users = { 'Bearer a': 'aaaaaaaa-0000-0000-0000-000000000001', 'Bearer b': 'bbbbbbbb-0000-0000-0000-000000000002' };
let mealie, app;
let ahCalls = 0;
const offProducts = {
  '8712345678906': { product_name: 'Griekse yoghurt 10%', brands: 'Zuivelhoeve, Foo', quantity: '500 g',
    nutriments: { 'energy-kcal_100g': 121, carbohydrates_100g: 3.5, proteins_100g: 4.3, fat_100g: 10, sugars_100g: 3.5, 'saturated-fat_100g': 6.8 } },
  '5000000000017': { product_name: 'Cola', quantity: '1,5 l', nutriments: { energy_100g: 180, carbohydrates_100g: 10.6, proteins_100g: 0, fat_100g: 0 } },
};
Object.assign(offProducts, {
  '8718907000045': { product_name: 'Halfvolle melk 1 l', brands: 'Albert Heijn', nutriments: { 'energy-kcal_100g': 47, carbohydrates_100g: 4.8, proteins_100g: 3.6, fat_100g: 1.5 } },
  '8718907000052': { product_name: 'Halfvolle melk houdbaar', brands: 'Albert Heijn', nutriments: { 'energy-kcal_100g': 47, carbohydrates_100g: 4.8, proteins_100g: 3.6, fat_100g: 1.5 } },
});
/** What the fake AH finds: milk by its name, nothing by a barcode, peanut butter for the rest. */
const MILK = { id: 7720, title: 'AH Halfvolle melk', gtin: '08718907000045', kcal: 47 };
const PORT = 18000 + Math.floor(Math.random() * 1000);

before(async () => {
  buildFoods(join(dir, 'foods.db'));
  mealie = http.createServer((req, res) => {
    // The same fake also plays Open Food Facts.
    const off = /^\/api\/v2\/product\/(\d+)\.json/.exec(req.url);
    if (off) {
      const p = offProducts[off[1]];
      res.writeHead(p ? 200 : 404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(p ? { status: 1, code: off[1], product: { code: off[1], ...p } } : { status: 0 }));
    }
    // And Albert Heijn: the serving with the nutrition table only repeats the 100 g.
    if (req.url.startsWith('/mobile-auth')) return res.end(JSON.stringify({ access_token: 'x', expires_in: 100 }));
    if (req.url === '/graphql') {
      let b = '';
      return req.on('data', (d) => (b += d)).on('end', () => {
        const { query, variables } = JSON.parse(b);
        const errors = /\bbrand\b/.test(query) ? [{ message: 'Cannot query field "brand" on type "Product".' }] : undefined;
        const milk = variables.id === MILK.id;
        const term = variables.input?.query ?? '';
        const products = /^\d+$/.test(term) ? [] : /melk/i.test(term) ? [{ id: MILK.id, title: MILK.title }] : [{ id: 7702, title: 'AH Pindakaas' }];
        const product = milk ? { id: MILK.id, title: MILK.title, salesUnitSize: '1 l', tradeItem: { gtin: MILK.gtin,
          nutritions: [{ basisQuantity: '100.0 Gram', nutrients: [{ type: 'ENER-', value: '197 kJ (47 kcal)' }, { type: 'PRO-', value: '3.6 g' }, { type: 'FAT', value: '1.5 g' }, { type: 'CHOAVL', value: '4.8 g' }] }] } }
          : { id: variables.id, title: 'AH Pindakaas', salesUnitSize: '350 g', tradeItem: { gtin: '8718907000001',
          ...(query.includes('contents') ? { contents: { servingSize: variables.id === 7700 ? null : '25.0 Gram' } } : {}),
          nutritions: [{ basisQuantity: '100.0 Gram', servingSize: '100.0 Gram', nutrients: [{ type: 'ENER-', value: '2600 kJ (627 kcal)' }, { type: 'PRO-', value: '25 g' }, { type: 'FAT', value: '53 g' }, { type: 'CHOAVL', value: '10 g' }] }] } };
        ahCalls++;
        res.end(JSON.stringify(errors ? { errors } : { data: variables.input ? { searchProductsExperimental: { products } } : { product } }));
      });
    }
    if (req.url === '/api/echo') {
      req.resume();
      return req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'mealie.access_token=secret; HttpOnly' });
        res.end(JSON.stringify(req.headers));
      });
    }
    const id = users[req.headers.authorization];
    if (!id) return res.writeHead(401).end();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id, householdId: 'cccccccc-0000-0000-0000-000000000003' }));
  });
  await new Promise((r) => mealie.listen(0, r));
  app = spawn(process.execPath, [join(here, '..', 'server.mjs')], {
    env: { ...process.env, MEALIE_URL: `http://127.0.0.1:${mealie.address().port}`, MEALIE_PUBLIC_URL: 'http://x', OFF_URL: `http://127.0.0.1:${mealie.address().port}`, AH_URL: `http://127.0.0.1:${mealie.address().port}`, DATA_DIR: dir, PORT: String(PORT), STATIC_DIR: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  app.stderr.on('data', (d) => (log += d));
  await new Promise((res, rej) => {
    app.stdout.on('data', (d) => String(d).includes('listening') && res());
    app.on('exit', () => rej(new Error(log)));
  });
});
after(() => {
  app?.kill();
  mealie?.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = async (method, path, body, who = 'Bearer a') => {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method, headers: { Authorization: who, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
};

test('empty counter for a new user', async () => {
  const r = await call('GET', '/api/counter?from=2026-12-14&to=2026-12-20');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.entries, []);
  assert.equal(r.body.targets, null);
});

test('targets round-trip', async () => {
  assert.equal((await call('PUT', '/api/counter/targets', { kcal: 2200, c: 165, p: 220, f: 73 })).status, 200);
  const r = await call('GET', '/api/counter?from=2026-12-14&to=2026-12-20');
  assert.deepEqual(r.body.targets, { kcal: 2200, c: 165, p: 220, f: 73 });
});

test('an entry is saved and becomes the default', async () => {
  const e = { id: 'e1', day: '2026-12-18', meal: 'ontbijt', rid: 'r-pannenkoek', made: 1, eaten: 1, amounts: { ei: 3, kwark: 140 }, variants: { kwark: '1:ah:7601' } };
  assert.equal((await call('PUT', '/api/counter/entry', e)).status, 200);
  await call('PUT', '/api/counter/entry', { id: 'e2', day: '2026-12-18', meal: 'snack', k: 'banaan', label: 'Banaan', grams: 130, variants: {} });
  const r = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18');
  assert.equal(r.body.entries.length, 2);
  assert.deepEqual(r.body.lastUse['r-pannenkoek'].amounts, { ei: 3, kwark: 140 });
  assert.equal(r.body.lastVariant.kwark, '1:ah:7601');
  assert.equal(r.body.lastGrams.banaan, 130);
});

test('an ingredient left out counts for that meal only', async () => {
  const e = { id: 'e-out', day: '2026-12-19', meal: 'lunch', rid: 'r-soep', made: 2, eaten: 1, amounts: { ui: 1, prei: 2 }, variants: {}, out: ['ui'] };
  assert.equal((await call('PUT', '/api/counter/entry', e)).status, 200);
  let r = await call('GET', '/api/counter?from=2026-12-19&to=2026-12-19');
  assert.deepEqual(r.body.entries[0].out, ['ui']);
  assert.equal(r.body.lastUse['r-soep'].out, undefined);
  await call('PUT', '/api/counter/entry', { ...e, out: [] });
  r = await call('GET', '/api/counter?from=2026-12-19&to=2026-12-19');
  assert.equal(r.body.entries[0].out, undefined);
  assert.equal((await call('PUT', '/api/counter/entry', { ...e, out: 'ui' })).status, 400);
  await call('DELETE', '/api/counter/entry/e-out');
});

test('another user cannot see or overwrite it', async () => {
  const r = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18', null, 'Bearer b');
  assert.equal(r.body.entries.length, 0);
  const w = await call('PUT', '/api/counter/entry', { id: 'e1', day: '2026-12-18', meal: 'lunch', k: 'x', grams: 1 }, 'Bearer b');
  assert.equal(w.status, 403);
});

test('nothing is served without a login', async () => {
  const from = '?from=2026-12-14&to=2026-12-20';
  for (const [m, p] of [['GET', '/api/state'], ['PATCH', '/api/state'], ['GET', `/api/counter${from}`], ['PUT', '/api/counter/entry'], ['DELETE', '/api/counter/entry/e1'],
    ['PUT', '/api/counter/targets'], ['PUT', '/api/counter/day'], ['PUT', '/api/counter/recipe'], ['DELETE', '/api/counter/recipe/own-1'], ['POST', '/api/counter/product'],
    ['PATCH', '/api/counter/product'], ['GET', '/api/counter/search?q=ei'], ['GET', '/api/nutrition/summary'], ['POST', '/api/nutrition/food/1'], ['GET', '/api/nutrition/ah?q=ei']]) {
    for (const who of [undefined, 'Bearer ', 'Bearer nobody', 'Basic a']) {
      const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method: m, headers: who ? { Authorization: who } : {}, body: m === 'GET' || m === 'DELETE' ? undefined : '{}' });
      assert.equal(r.status, 401, `${m} ${p} as ${who}`);
    }
  }
});

test('something taken out of the pantry is gone, the rest stays', async () => {
  await call('PATCH', '/api/state', { have: { melk: 1, kaas: 2 }, staples: { zout: true } });
  const r = await call('PATCH', '/api/state', { have: { melk: null } });
  assert.deepEqual(r.body.household.have, { kaas: 2 });
  assert.deepEqual(r.body.household.staples, { zout: true });
  await call('PATCH', '/api/state', { have: { kaas: null }, staples: { zout: null } });
});

test('a day that does not exist is refused', async () => {
  for (const day of ['2026-99-99', '2026-02-30']) assert.equal((await call('PUT', '/api/counter/entry', { id: 'bad', day, meal: 'lunch', k: 'x', grams: 1 })).status, 400);
});

test('removing an entry and remembering the week dinner', async () => {
  await call('DELETE', '/api/counter/entry/e2');
  // What was had at a meal comes back whatever week you look at, once each, with the first day.
  await call('PUT', '/api/counter/entry', { id: 'b1', day: '2026-11-02', meal: 'snack', k: 'peer', label: 'Peer', grams: 150, variants: {} });
  await call('PUT', '/api/counter/entry', { id: 'b2', day: '2026-11-05', meal: 'snack', k: 'peer', label: 'Peer', grams: 150, variants: {} });
  const had = (await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18')).body.before;
  assert.deepEqual(had.snack, [{ k: 'peer', label: 'Peer', first: '2026-11-02' }]);
  await call('DELETE', '/api/counter/entry/b1');
  await call('DELETE', '/api/counter/entry/b2');
  await call('PUT', '/api/counter/day', { day: '2026-12-18', weekRid: 'r-curry' });
  const r = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18');
  assert.equal(r.body.entries.length, 1);
  assert.equal(r.body.weekRid['2026-12-18'], 'r-curry');
});

test('bad input is refused', async () => {
  assert.equal((await call('PUT', '/api/counter/entry', { id: 'x', day: 'gisteren', meal: 'ontbijt', k: 'a', grams: 1 })).status, 400);
  assert.equal((await call('PUT', '/api/counter/entry', { id: 'x', day: '2026-12-18', meal: 'brunch', k: 'a', grams: 1 })).status, 400);
  assert.equal((await call('GET', '/api/counter?from=a&to=b')).status, 400);
});

test('variants: last pick, then name match, then NEVO', async () => {
  const r = await call('POST', '/api/counter/variants', { items: [{ k: 'kwark', label: 'Kwark' }, { k: 'magere kwark', label: 'Magere kwark' }, { k: 'ei', label: 'Ei' }, { k: 'zout', label: 'Zout' }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.kwark.food.id, 1);
  assert.equal(r.body['magere kwark'].variants[0].key, '1:ah:7601');
  assert.equal(r.body['magere kwark'].piece, 150);
  assert.equal(r.body.ei.variants[0].key, 'n:120');
  assert.deepEqual(r.body.zout.variants, []);
});

test('search finds own products and NEVO', async () => {
  const r = await call('GET', '/api/counter/search?q=kwark');
  assert.ok(r.body.items.some((v) => v.key === '1:ah:7601'));
  const n = await call('GET', '/api/counter/search?q=rijst');
  assert.ok(n.body.items.some((v) => v.key === 'n:640'));
});

test('a self-made product needs kcal that fit the macros', async () => {
  const badOne = await call('POST', '/api/counter/product', { k: 'granola', label: 'Granola', kind: 'manual', title: 'Granola', kcal: 200, c: 10, p: 5, f: 40 });
  assert.equal(badOne.status, 400);
  const sugary = await call('POST', '/api/counter/product', { k: 'granola', label: 'Granola', kind: 'manual', title: 'Granola', kcal: 450, c: 60, p: 10, f: 18, sugar: 70 });
  assert.equal(sugary.status, 400);
  const fatty = await call('POST', '/api/counter/product', { k: 'granola', label: 'Granola', kind: 'manual', title: 'Granola', kcal: 450, c: 60, p: 10, f: 18, satfat: 10, unsatfat: 9 });
  assert.equal(fatty.status, 400);
  const ok = await call('POST', '/api/counter/product', { k: 'granola', label: 'Granola', kind: 'manual', title: 'Granola', brand: 'Jordans', kcal: 450, c: 60, p: 10, f: 18, sugar: 20, fiber: 6, satfat: 3, unsatfat: 14 });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.match(ok.body.key, /^\d+:manual:hand-/);
  assert.equal(ok.body.food.name, 'Granola');
  const r = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18');
  assert.equal(r.body.lastVariant.granola, ok.body.key);
  const v = await call('POST', '/api/counter/variants', { items: [{ k: 'granola', label: 'Granola' }] });
  assert.equal(v.body.granola.variants[0].source, 'manual');
  assert.equal(v.body.granola.variants[0].brand, 'Jordans');
});

test('an AH product is added to the existing food', async () => {
  const r = await call('POST', '/api/counter/product', { k: 'kwark', label: 'Kwark', kind: 'ah', food_id: 1, ah_id: 7602, title: 'Arla Protein kwark', brand: 'Arla', kcal: 64, c: 3.9, p: 11, f: 0.2 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.key, '1:ah:7602');
  assert.ok(r.body.variants.length >= 3);
});

test('a NEVO entry is attached to a new food', async () => {
  const r = await call('POST', '/api/counter/product', { k: 'ei', label: 'Ei', kind: 'nevo', nevo: '120' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.key, /^\d+:nevo:120$/);
});

test('household state accepts the shopping list additions', async () => {
  const r = await call('PATCH', '/api/state', { added: { citroen: 123 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.household.added.citroen, 123);
});

test('editing an AH product keeps its source and marks it edited', async () => {
  const badOne = await call('PATCH', '/api/counter/product', { key: '1:ah:7601', title: 'AH Magere kwark', brand: 'AH', kcal: 20, c: 4, p: 9.2, f: 0.2 });
  assert.equal(badOne.status, 400);
  const r = await call('PATCH', '/api/counter/product', { key: '1:ah:7601', title: 'AH Magere kwark', brand: 'AH', kcal: 60, c: 4, p: 9.5, f: 0.2, sugar: 4 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const v = r.body.variants.find((x) => x.key === '1:ah:7601');
  assert.equal(v.source, 'ah');
  assert.equal(v.edited, true);
  assert.equal(v.p, 9.5);
  assert.equal(v.more.sugar, 4);
});

test('a recipe of your own is kept per user', async () => {
  const rec = { id: 'own-1', name: 'Kwark met banaan', made: 2, meal: 'ontbijt', ings: [{ k: 'kwark', label: 'Kwark', q: 250 }, { k: 'banaan', label: 'Banaan', q: 120 }] };
  assert.equal((await call('PUT', '/api/counter/recipe', rec)).status, 200);
  assert.equal((await call('PUT', '/api/counter/recipe', { ...rec, id: 'own-2', name: 'kwark MET banaan' })).status, 409);
  assert.equal((await call('PUT', '/api/counter/recipe', { ...rec, id: 'own-3', name: 'Leeg', ings: [] })).status, 400);
  assert.equal((await call('PUT', '/api/counter/recipe', { ...rec, name: 'Overgenomen' }, 'Bearer b')).status, 403);
  const r = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18');
  assert.equal(r.body.recipes.length, 1);
  assert.equal(r.body.recipes[0].made, 2);
  assert.equal(r.body.recipes[0].ings[0].q, 250);
  const other = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18', null, 'Bearer b');
  assert.equal(other.body.recipes.length, 0);

  // Changing it keeps the old version for the meals it is in, under the same name.
  const list = async () => (await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18')).body;
  assert.equal((await call('PUT', '/api/counter/recipe', { ...rec, id: 'own-4', made: 3, replaces: 'own-1', variants: { kwark: '1:ah:7601' } })).status, 200);
  assert.deepEqual((await list()).recipes.map((x) => [x.id, x.made, !!x.gone]), [['own-1', 2, true], ['own-4', 3, false]]);
  assert.equal((await list()).lastVariant.kwark, '1:ah:7601');
  // Someone else can't remove it; removed it frees its name, and saving it again brings it back.
  await call('DELETE', '/api/counter/recipe/own-4', null, 'Bearer b');
  assert.equal((await list()).recipes[1].gone, undefined);
  assert.equal((await call('DELETE', '/api/counter/recipe/own-4')).status, 200);
  assert.equal((await list()).recipes[1].gone, true);
  assert.equal((await call('PUT', '/api/counter/recipe', { ...rec, id: 'own-4' })).status, 200);
  assert.equal((await list()).recipes[1].gone, undefined);
});

test('a barcode is looked up on Open Food Facts when it is not in your database', async () => {
  const r = await call('GET', '/api/counter/barcode?ean=8712345678906');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.own, []);
  assert.equal(r.body.off.title, 'Griekse yoghurt 10%');
  assert.equal(r.body.off.brand, 'Zuivelhoeve');
  assert.equal(r.body.off.kcal, 121);
  assert.equal(r.body.off.basis_unit, 'g');
  assert.equal(r.body.off.has_nutrition, true);
  const cola = await call('GET', '/api/counter/barcode?ean=5000000000017');
  assert.equal(cola.body.off.basis_unit, 'ml');
  assert.equal(cola.body.off.kcal, 43.02); // from kJ
  const none = await call('GET', '/api/counter/barcode?ean=8700000000000');
  assert.equal(none.body.off, null);
  assert.equal((await call('GET', '/api/counter/barcode?ean=12ab')).status, 400);
});

test('an Open Food Facts product is saved with its barcode and found by it next time', async () => {
  const r = await call('POST', '/api/counter/product', { k: 'griekse yoghurt', label: 'Griekse yoghurt', kind: 'off', gtin: '8712345678906',
    title: 'Griekse yoghurt 10%', brand: 'Zuivelhoeve', kcal: 121, c: 3.5, p: 4.3, f: 10, sugar: 3.5, satfat: 6.8, sales_unit_size: '500 g' });
  assert.equal(r.status, 200);
  assert.match(r.body.key, /^\d+:manual:off-8712345678906$/);
  const again = await call('GET', '/api/counter/barcode?ean=08712345678906');
  assert.equal(again.body.own.length, 1);
  assert.equal(again.body.own[0].key, r.body.key);
  assert.equal(again.body.own[0].food, 'Griekse yoghurt');
  assert.equal((await call('POST', '/api/counter/product', { k: 'x', label: 'X', kind: 'off', title: 'X', kcal: 1, c: 0, p: 0, f: 0 })).status, 400);
});

test('a barcode is looked up at ah.nl first, by the name it has elsewhere', async () => {
  const { body } = await call('GET', '/api/counter/barcode?ean=8718907000045');
  assert.deepEqual(body.ah.map((p) => p.id), [7720]);
  assert.equal(body.ah[0].kcal, 47);
  assert.equal(body.off, null); // AH has it, so no other source
  assert.deepEqual(body.ahLike, []);
  // Another barcode with nearly the same name: AH's product is offered as a look-alike, the exact one stays.
  const like = (await call('GET', '/api/counter/barcode?ean=8718907000052')).body;
  assert.deepEqual(like.ah, []);
  assert.deepEqual(like.ahLike.map((p) => p.id), [7720]);
  assert.equal(like.off.title, 'Halfvolle melk houdbaar');
  // Picked anyway: it is saved with the code that was scanned, and is the answer from then on.
  const p = like.ahLike[0];
  const saved = await call('POST', '/api/counter/product', { k: 'halfvolle melk', label: 'Halfvolle melk', kind: 'ah', ah_id: p.id, gtin: '8718907000052', title: p.title, brand: 'AH', kcal: 47, c: 4.8, p: 3.6, f: 1.5 });
  assert.equal(saved.status, 200);
  const before = ahCalls;
  const again = (await call('GET', '/api/counter/barcode?ean=8718907000052')).body;
  assert.equal(again.own[0].key, saved.body.key);
  assert.equal(ahCalls, before);
});

test('a look-alike has the same brand, percentage and about the same values', () => {
  const yo = { title: 'Griekse yoghurt 10%', brand: 'Zuivelhoeve', has_nutrition: true, kcal: 121 };
  const hit = (title, kcal, brand = null) => ({ title, brand, has_nutrition: true, kcal });
  assert.equal(likeness(yo, hit('Zuivelhoeve Griekse yoghurt 10%', 120)), 1);
  assert.equal(likeness(yo, hit('Zuivelhoeve Griekse yoghurt 2%', 120)), 0);
  assert.equal(likeness(yo, hit('AH Griekse yoghurt 10%', 120, 'AH')), 0);
  assert.equal(likeness(yo, hit('Zuivelhoeve Griekse yoghurt', 60)), 0);
  assert.equal(likeness({ title: 'Volle melk', brand: 'Campina' }, hit('Campina Halfvolle melk', 46)), 0);
  assert.equal(likeness({ title: 'Nutella', brand: 'Nutella' }, hit('Nutella Hazelnootpasta', 539)), 1);
  assert.equal(likeness({ title: 'Cola', brand: null }, hit('AH Pindakaas', 627)), 0);
});

test('a product you make yourself keeps the scanned barcode', async () => {
  const r = await call('POST', '/api/counter/product', { k: 'hummus', label: 'Hummus', kind: 'manual', gtin: '8700000000000',
    title: 'Hummus naturel', brand: null, kcal: 300, c: 10, p: 8, f: 25 });
  assert.equal(r.status, 200);
  const found = await call('GET', '/api/counter/barcode?ean=8700000000000');
  assert.equal(found.body.own[0].key, r.body.key);
});

test('a product filed under an ingredient that is only letters in its name gets its own food', () => {
  assert.ok(insideWordOnly('Jos Poell Pasteitjes traditioneel', 'Ei'));
  for (const [p, f] of [['AH Scharreleieren', 'Ei'], ['Kipfilet', 'Kip'], ['Magere kwark', 'Kwark'], ['Eieren', 'Ei'], ['Pindakaas', 'Banaan']]) assert.ok(!insideWordOnly(p, f), p);
  const file = join(dir, 'stray.db');
  buildFoods(file);
  const db = new DatabaseSync(file);
  migrate(db);
  db.exec("DELETE FROM app_migration WHERE id = '004_stray_products'");
  const ei = Number(db.prepare("INSERT INTO food (slug, name, class, base_unit, review_state) VALUES ('ei-t', 'Ei', 'generic', 'g', 'confirmed')").run().lastInsertRowid);
  const put = db.prepare("INSERT INTO food_source (food_id, source, source_ref, source_name, kcal) VALUES (?, 'ah', ?, ?, 100)");
  put.run(ei, '1', 'Jos Poell Pasteitjes traditioneel');
  put.run(ei, '2', 'AH Scharreleieren');
  const from = `${ei}:ah:1`;
  db.prepare("INSERT INTO counter_ingredient (user_id, ing_key, variant, grams) VALUES ('u', 'ei', ?, 50)").run(from);
  const entry = db.prepare("INSERT INTO counter_entry (id, user_id, day, meal, recipe_id, food_key, food_label, grams, amounts, variants) VALUES (?, 'u', '2026-12-21', 'diner', ?, ?, ?, 120, NULL, ?)");
  entry.run('loose', null, 'ei', 'Ei', JSON.stringify({ ei: from }));
  entry.run('recipe', 'r1', null, null, JSON.stringify({ ei: from, melk: '9:ah:3' }));
  assert.deepEqual(migrate(db), ['004_stray_products']);
  const own = db.prepare("SELECT id FROM food WHERE name = 'Jos Poell Pasteitjes traditioneel'").get().id;
  assert.deepEqual(db.prepare('SELECT source_ref FROM food_source WHERE food_id = ?').all(ei).map((x) => x.source_ref), ['2']);
  const e = (id) => ({ ...db.prepare('SELECT food_key, food_label, variants FROM counter_entry WHERE id = ?').get(id) });
  const key = 'jos poell pasteitjes traditioneel';
  assert.deepEqual(e('loose'), { food_key: key, food_label: 'Jos Poell Pasteitjes traditioneel', variants: JSON.stringify({ [key]: `${own}:ah:1` }) });
  assert.equal(e('recipe').variants, JSON.stringify({ melk: '9:ah:3' }));
  assert.deepEqual({ ...db.prepare("SELECT variant, grams FROM counter_ingredient WHERE ing_key = 'ei'").get() }, { variant: null, grams: 50 });
  db.close();
});

test('a product that only tastes of an ingredient gets its own food', () => {
  assert.ok(tasteOnly('Optimel Drinkyoghurt Peer', 'Peer'));
  assert.ok(tasteOnly('Optimel Proteïne drinkyoghurt perzik peer', 'Peer'));
  for (const [p, f] of [['AH Conference peren', 'Peer'], ['Optimel Drinkyoghurt', 'Drinkyoghurt'], ['Magere kwark', 'Kwark'], ['Yoghurt met peer', 'Peer'], ['Wijn azijn', 'Azijn'], ['Prei', 'Ei']]) assert.ok(!tasteOnly(p, f), p);
  const file = join(dir, 'taste.db');
  buildFoods(file);
  const db = new DatabaseSync(file);
  migrate(db);
  db.exec("DELETE FROM app_migration WHERE id = '009_taste_products'");
  const peer = Number(db.prepare("INSERT INTO food (slug, name, class, base_unit, review_state) VALUES ('peer-t', 'Peer', 'generic', 'g', 'confirmed')").run().lastInsertRowid);
  const put = db.prepare("INSERT INTO food_source (food_id, source, source_ref, source_name, brand, kcal) VALUES (?, 'ah', ?, ?, ?, 40)");
  put.run(peer, '1', 'Optimel Drinkyoghurt Peer', 'Optimel');
  put.run(peer, '2', 'AH Conference peren', 'AH');
  db.prepare("INSERT INTO counter_ingredient (user_id, ing_key, variant) VALUES ('u', 'peer', ?)").run(`${peer}:ah:1`);
  db.prepare("INSERT INTO counter_entry (id, user_id, day, meal, food_key, food_label, grams, variants) VALUES ('e', 'u', '2027-01-02', 'ontbijt', 'peer', 'Peer', 200, ?)").run(JSON.stringify({ peer: `${peer}:ah:1` }));
  assert.deepEqual(migrate(db), ['009_taste_products']);
  const own = db.prepare("SELECT id FROM food WHERE name = 'Optimel Drinkyoghurt Peer'").get().id;
  const e = db.prepare("SELECT food_label, variants FROM counter_entry WHERE id = 'e'").get();
  assert.equal(e.food_label, 'Optimel Drinkyoghurt Peer');
  assert.equal(JSON.parse(e.variants)['optimel drinkyoghurt peer'], `${own}:ah:1`);
  assert.equal(db.prepare("SELECT variant FROM counter_ingredient WHERE ing_key = 'peer'").get().variant, null);
  assert.deepEqual(db.prepare('SELECT source_ref FROM food_source WHERE food_id = ?').all(peer).map((x) => x.source_ref), ['2']);
  db.close();
});

test('a product filed under the wrong ingredient becomes its own, and can join one again', async () => {
  const add = (b) => call('POST', '/api/counter/product', { kind: 'ah', kcal: 46, c: 4.3, p: 6, f: 0, ...b });
  const peer = (await add({ k: 'peer', label: 'Peer', ah_id: 8801, title: 'AH Peren', kcal: 56, c: 12, p: 0.4 })).body;
  const drink = (await add({ k: 'peer', label: 'Peer', food_id: peer.food.id, ah_id: 8802, title: 'Optimel Drinkyoghurt Peer', brand: 'Optimel' })).body;
  await call('PUT', '/api/counter/entry', { id: 'mv1', day: '2027-01-02', meal: 'ontbijt', k: 'peer', label: 'Peer', grams: 200, variants: { peer: drink.key } });
  await call('PUT', '/api/counter/entry', { id: 'mv2', day: '2027-01-02', meal: 'lunch', rid: 'r9', made: 1, eaten: 1, amounts: {}, variants: { peer: drink.key } });
  const entry = async (id) => (await call('GET', '/api/counter?from=2027-01-02&to=2027-01-02')).body.entries.find((e) => e.id === id);
  const own = await call('POST', '/api/counter/product/move', { key: drink.key, k: 'optimel drinkyoghurt peer', label: 'Optimel Drinkyoghurt Peer', own: true });
  assert.equal(own.status, 200);
  assert.notEqual(own.body.food.id, peer.food.id);
  const e = await entry('mv1');
  assert.deepEqual([e.k, e.label, e.grams, e.variants], ['optimel drinkyoghurt peer', 'Optimel Drinkyoghurt Peer', 200, { 'optimel drinkyoghurt peer': own.body.key }]);
  assert.deepEqual((await entry('mv2')).variants, {});
  assert.equal((await call('POST', '/api/counter/product/move', { key: drink.key, k: 'x', own: true })).status, 404);
  // And into an ingredient: what used it keeps it.
  await call('PUT', '/api/counter/entry', { id: 'mv2', day: '2027-01-02', meal: 'lunch', rid: 'r9', made: 1, eaten: 1, amounts: {}, variants: { 'optimel drinkyoghurt peer': own.body.key } });
  const back = await call('POST', '/api/counter/product/move', { key: own.body.key, k: 'peer', label: 'Peer', food_id: peer.food.id });
  assert.equal(back.body.key, drink.key);
  assert.equal(back.body.variants.find((v) => v.key === drink.key).fits, true);
  assert.equal((await entry('mv1')).k, 'peer');
  assert.deepEqual((await entry('mv2')).variants, { 'optimel drinkyoghurt peer': drink.key });
  assert.equal((await call('PATCH', '/api/counter/product', { key: peer.key, fits: true })).body.variants.find((v) => v.key === peer.key).fits, true);
});

test('serving sizes as ah.nl writes them', () => {
  for (const [s, g] of [['25.0 Gram', 25], ['1 broodje (60 g)', 60], ['200 Milliliter', 200], ['0.25 Liter', 250], ['20 cl', 200], ['2 stuks', null], [null, null]]) assert.equal(weightOf(s), g, String(s));
  const table = [{ servingSize: '100.0 Gram' }];
  assert.equal(servingGrams({ tradeItem: { contents: { servingSize: '30.0 Gram' }, nutritions: table } }), 30);
  assert.equal(servingGrams({ tradeItem: { contents: { servingSize: null }, nutritions: table } }), null);
  assert.equal(servingGrams({ tradeItem: { nutritions: [...table, { servingSize: '45 g' }] } }), 45);
});

test('the serving of an AH product is found, kept, and looked up once for older products', async () => {
  const hit = (await call('GET', '/api/nutrition/ah?q=pindakaas')).body.items[0];
  assert.equal(hit.serving_g, 25);
  const add = await call('POST', '/api/counter/product', { k: 'pindakaas', label: 'Pindakaas', kind: 'ah', title: hit.title, brand: 'AH', ah_id: hit.id, kcal: 627, c: 10, p: 25, f: 53, serving_g: hit.serving_g });
  assert.equal(add.body.variants.find((v) => v.key === add.body.key).serving, 25);
  assert.equal(hit.own, undefined);
  assert.equal((await call('GET', '/api/nutrition/ah?q=pindakaas')).body.items[0].own, true); // now it is in the database
  // Magere kwark comes from the import, without a serving.
  const n = ahCalls;
  assert.equal((await call('GET', '/api/counter/serving?key=1:ah:7601')).body.serving, 25);
  assert.equal((await call('GET', '/api/counter/serving?key=1:ah:7601')).body.serving, 25);
  assert.equal(ahCalls, n + 1);
  assert.equal((await call('GET', '/api/counter/serving?key=1:yazio:3')).status, 400);
});

test('every product keeps the serving you fill in, and only a serving is no edit of its values', async () => {
  const add = await call('POST', '/api/counter/product', { k: 'scharrelei', label: 'Scharrelei', kind: 'manual', title: 'Scharrelei', kcal: 137, c: 1, p: 12, f: 9, serving_g: 60 });
  const of = (r) => r.body.variants.find((v) => v.key === add.body.key);
  assert.equal(of(add).serving, 60);
  const only = await call('PATCH', '/api/counter/product', { key: add.body.key, serving_g: 55 });
  assert.equal(of(only).serving, 55);
  assert.equal(of(only).edited, false);
  assert.equal(of(only).kcal, 137);
  const both = await call('PATCH', '/api/counter/product', { key: add.body.key, title: 'Scharrelei', kcal: 140, c: 1, p: 12, f: 9, serving_g: 58 });
  assert.deepEqual([of(both).serving, of(both).kcal, of(both).edited], [58, 140, true]);
  // Without a serving in the change it stays.
  assert.equal(of(await call('PATCH', '/api/counter/product', { key: add.body.key, title: 'Scharrelei', kcal: 141, c: 1, p: 12, f: 9 })).serving, 58);
  assert.equal((await call('PATCH', '/api/counter/product', { key: add.body.key, serving_g: -1 })).status, 400);
});

test('another user cannot remove your entry or recipe', async () => {
  const mine = { id: 'own-mine', name: 'Van mij', made: 1, ings: [{ k: 'ei', label: 'Ei', q: 60 }] };
  await call('PUT', '/api/counter/recipe', mine);
  await call('PUT', '/api/counter/entry', { id: 'mine', day: '2026-12-18', meal: 'snack', k: 'ei', grams: 60 });
  await call('DELETE', '/api/counter/entry/mine', null, 'Bearer b');
  await call('DELETE', '/api/counter/recipe/own-mine', null, 'Bearer b');
  await call('PUT', '/api/counter/recipe', { ...mine, id: 'own-theirs', replaces: 'own-mine' }, 'Bearer b');
  const r = await call('GET', '/api/counter?from=2026-12-18&to=2026-12-18');
  assert.ok(r.body.entries.some((e) => e.id === 'mine'));
  assert.ok(r.body.recipes.some((x) => x.id === 'own-mine' && !x.gone));
});

test('Mealie answers through the app without its session cookie, and cannot run anything as the app', async () => {
  const r = await fetch(`http://127.0.0.1:${PORT}/mealie/api/echo`, { headers: { Cookie: 'mealie.access_token=old', Authorization: 'Bearer a' } });
  assert.equal(r.headers.get('set-cookie'), null);
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const got = await r.json();
  assert.equal(got.cookie, undefined);
  assert.equal(got.authorization, 'Bearer a');
});

test('the app itself only runs its own scripts', async () => {
  const r = await fetch(`http://127.0.0.1:${PORT}/config.json`);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
});

test('something too large to pass on is told as such, also without a length', async () => {
  const body = new ReadableStream({ start(c) { for (let i = 0; i < 40; i++) c.enqueue(new Uint8Array(64 * 1024)); c.close(); } });
  const r = await fetch(`http://127.0.0.1:${PORT}/mealie/api/echo`, { method: 'POST', body, duplex: 'half', headers: { Authorization: 'Bearer a' } });
  assert.equal(r.status, 413);
});

test('adding a product you have already keeps its heart, your values and its serving', async () => {
  const p = { k: 'yoghurt', label: 'Yoghurt', kind: 'ah', title: 'AH Yoghurt', brand: 'AH', ah_id: 4411, kcal: 60, c: 4, p: 4, f: 3, sugar: 4, fiber: 0.5, satfat: 2, serving_g: 150 };
  const a = await call('POST', '/api/counter/product', p);
  assert.equal(a.status, 200);
  const v = (r) => r.body.variants.find((x) => x.key === a.body.key);
  assert.deepEqual([v(a).more.sugar, v(a).more.fiber, v(a).more.satfat], [4, 0.5, 2]);
  const food = a.body.food.id;
  p.food_id = food;
  await call('POST', `/api/nutrition/food/${food}`, { action: 'favorite', source: 'ah', source_ref: '4411' });
  // AH changed its values: those come along, what is yours stays.
  const b = await call('POST', '/api/counter/product', { ...p, kcal: 62 });
  assert.equal(b.body.key, a.body.key);
  assert.deepEqual([v(b).kcal, v(b).fav], [62, true]);
  await call('PATCH', '/api/counter/product', { key: a.body.key, title: 'Mijn yoghurt', brand: 'AH', kcal: 70, c: 5, p: 4, f: 3, serving_g: 200 });
  const c = await call('POST', '/api/counter/product', p);
  assert.deepEqual([v(c).kcal, v(c).name, v(c).edited, v(c).serving, v(c).fav], [70, 'Mijn yoghurt', true, 200, true]);
  assert.equal(c.body.variants.length, 1);
});

test('a product that is removed keeps its numbers in the meals that have it, and is offered nowhere else', async () => {
  const add = (title, kcal, ah_id, food_id) => call('POST', '/api/counter/product', { k: 'hummus', label: 'Hummus', kind: 'ah', title, brand: 'AH', ah_id, kcal, c: 10, p: 7, f: 20, food_id });
  const a = (await add('AH Hummus', 250, 5501)).body;
  const b = (await add('AH Hummus light', 249, 5502, a.food.id)).body;
  const eat = (id, key, day = '2026-12-01') => call('PUT', '/api/counter/entry', { id, day, meal: 'lunch', k: 'hummus', grams: 50, variants: { hummus: key } });
  const info = async (who = 'Bearer a') => (await call('POST', '/api/counter/variants', { items: [{ k: 'hummus', label: 'Hummus' }] }, who)).body.hummus;
  const last = async () => (await call('GET', '/api/counter?from=2026-12-01&to=2026-12-02')).body.lastVariant.hummus;
  await eat('h1', a.key);
  await eat('h2', b.key, '2026-12-02');
  assert.equal((await info()).gone, undefined);
  assert.equal((await call('POST', `/api/nutrition/food/${a.food.id}`, { action: 'remove', source: 'ah', source_ref: '5501' })).status, 200);
  const now = await info();
  assert.deepEqual(now.variants.filter((v) => v.source === 'ah').map((v) => v.key), [b.key]);
  assert.deepEqual(now.gone.map((v) => [v.key, v.kcal, v.gone]), [[a.key, 250, true]]);
  assert.equal((await info('Bearer b')).gone, undefined); // who never ate it does not see it
  assert.ok(!(await call('GET', '/api/counter/search?q=hummus')).body.items.some((v) => v.key === a.key));
  // Saving the old meal again does not make the removed product the pick for next time.
  await eat('h1', a.key);
  assert.equal(await last(), b.key);
  // Also when nothing else is left for it.
  await call('POST', `/api/nutrition/food/${a.food.id}`, { action: 'remove', source: 'ah', source_ref: '5502' });
  assert.deepEqual((await info()).gone.map((v) => v.key).sort(), [a.key, b.key].sort());
  // Added again it is an ordinary product again.
  await add('AH Hummus', 255, 5501, a.food.id);
  assert.equal((await info()).variants.find((v) => v.key === a.key).kcal, 255);
  await eat('h1', a.key);
  assert.equal(await last(), a.key);
});
