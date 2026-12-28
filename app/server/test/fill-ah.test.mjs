// The ah.nl script: real server.mjs, the made-up Mealie and a fake AH that refuses the field `brand`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { agrees, belongs, choose, fromTsv, idOf, toTsv } from '../fill-ah.mjs';
import { buildFoods } from './fixture.mjs';
import { fakeMealie } from './fake-mealie.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'fill-'));
const FILE = join(dir, 'ah-fill.tsv');
const PORT = 19000 + Math.floor(Math.random() * 900);
// id, title, kcal, protein, carb, fat (null = AH shows no values)
const AH = [
  [1, 'AH Banaan chips', 520, 2, 58, 30], [2, 'AH Bananen', 93, 1.1, 20, 0.2], [3, 'AH Spinazie', null],
  [4, 'AH Scharrel eieren', 137, 12.3, 1.5, 9.1], [5, 'AH Eiersalade', 280, 8, 4, 26], [6, 'AH Feta', 280, 16, 1, 23],
  [7, 'AH Rode paprika', 30, 1, 5, 0.3], [8, 'AH Puntpaprika rood', 32, 1, 5, 0.3], [9, 'AH Pindakaas', 627, 25, 10, 53],
];
const FIND = { Banaan: [1, 2], Spinazie: [3], Ei: [5, 4], Feta: [6], Paprika: [8, 7], Pindakaas: [9] };
let ah, mealie, app, env, down = 0, asked = 0;

before(async () => {
  buildFoods(join(dir, 'foods.db'));
  mealie = fakeMealie().server;
  ah = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    asked++;
    if (down) return res.writeHead(down).end();
    if (req.url.startsWith('/mobile-auth')) return res.end(JSON.stringify({ access_token: 'x', expires_in: 1000 }));
    const { query, variables } = JSON.parse(b);
    if (variables.input) return res.end(JSON.stringify({ data: { searchProductsExperimental: { products: (FIND[variables.input.query] ?? []).map((id) => ({ id, title: AH[id - 1][1] })) } } }));
    if (/\bbrand\b/.test(query)) return res.end(JSON.stringify({ errors: [{ message: 'Cannot query field "brand" on type "Product".' }] }));
    const p = AH.find((x) => x[0] === variables.id);
    const nutrients = p && ['ENER-', 'PRO-', 'CHOAVL', 'FAT'].map((type, i) => ({ type, value: i ? `${p[i + 2]} g` : `1 kJ (${p[2]} kcal)` }));
    res.end(JSON.stringify({ data: { product: p ? { id: p[0], title: p[1], tradeItem: { contents: { servingSize: '30 Gram' }, nutritions: p[2] == null ? [] : [{ basisQuantity: '100.0 Gram', nutrients }] } } : null } }));
  });
  await Promise.all([ah, mealie].map((s) => new Promise((r) => s.listen(0, '127.0.0.1', r))));
  const url = (s) => `http://127.0.0.1:${s.address().port}`;
  env = { ...process.env, MEALIE_URL: url(mealie), MEALIE_PUBLIC_URL: 'http://x', AH_URL: url(ah), DATA_DIR: dir, PORT: String(PORT), STATIC_DIR: dir, MEALIE_TOKEN: 'session-chad', PAUSE_MS: '0' };
  app = spawn(process.execPath, [join(here, '..', 'server.mjs')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => app.stdout.on('data', (d) => String(d).includes('listening') && r()));
});
after(() => {
  app.kill();
  ah.close();
  mealie.close();
  rmSync(dir, { recursive: true, force: true });
});

const run = (...args) => new Promise((r) => execFile(process.execPath, [join(here, '..', 'fill-ah.mjs'), ...args], { env }, (e, out, err) => r({ code: e?.code ?? 0, out: out + err })));
const call = async (method, path, body) => (await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { Authorization: 'Bearer session-chad', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
const variants = async (k, label) => (await call('POST', '/api/counter/variants', { items: [{ k, label }] }))[k].variants;
const list = () => Object.fromEntries(fromTsv(readFileSync(FILE, 'utf8')).map((r) => [r.ingredient, r]));

test('a product is only sure when its whole name and its values fit', () => {
  const item = (id, title, kcal, protein, carb, fat) => ({ id, title, brand: 'AH', has_nutrition: true, kcal, protein, carb, fat });
  const ref = { kcal: 40, p: 1, c: 8, f: 0 };
  assert.equal(choose('Ui', ref, [item(1, 'AH Uien ringen', 400, 5, 40, 25), item(2, 'AH Gele uien', 38, 1, 7, 0.1)]).sure.id, 2);
  assert.equal(choose('Ui', null, [item(2, 'AH Gele uien', 38, 1, 7, 0.1)]).sure, null);
  assert.equal(choose('Ui', null, [item(3, 'AH Biologisch Uien', 38, 1, 7, 0.1)]).sure.id, 3);
  assert.equal(choose('Rode ui', ref, [item(2, 'AH Gele uien', 38, 1, 7, 0.1)]).sure, null);
  assert.equal(choose('Tomaat', ref, [{ ...item(4, 'AH Tomaten', 38, 1, 7, 0.1), carb: null }]).options.length, 0);
  for (const [a, b] of [['Tomaat', 'Tomaten'], ['Olijf', 'Olijven'], ['Ei', 'Eieren'], ["Paprika", "Paprika's"], ['Kaas', 'Kaas']]) assert.ok(choose(a, null, [item(1, `AH ${b}`, 1, 0, 0, 0)]).sure, b);
  assert.equal(agrees({ kcal: 110, protein: 12, carb: 9, fat: 2 }, { kcal: 105, p: 23, c: 0, f: 1.5 }), false);
});

test('the list survives a spreadsheet', () => {
  const rows = fromTsv('\uFEFF' + toTsv([{ ingredient: 'Crème "x"', ah_id: 5 }]).replace('Crème "x"', '"Crème ""x"""').replace(/\n/g, '\r\n'));
  assert.deepEqual([rows[0].ingredient, rows[0].ah_id], ['Crème "x"', '5']);
  assert.deepEqual(['wi12', '12', '-', 'x1', ''].map(idOf), ['12', '12', null, null, null]);
});

test('a product joins a food only when the ingredient names it', () => {
  for (const [i, f] of [['Rode ui', 'Ui'], ['Tomaten', 'Tomaat'], ['Magere kwark', 'Kwark']]) assert.ok(belongs(i, f), i);
  for (const [i, f] of [['Sinaasappel', 'Appel'], ['Aardappel', 'Appel'], ['Kruidenkaas', 'Kaas'], ['Kwark', 'Magere kwark']]) assert.ok(!belongs(i, f), i);
});

test('water in any wording has values: none', async () => {
  for (const label of ['Water', 'Warm water', 'Water voor de rijst']) assert.equal((await variants(label.toLowerCase(), label))[0]?.kcal, 0, label);
  assert.notEqual((await variants('watermeloen', 'Watermeloen'))[0]?.name, 'Water kraan-');
});

test('looking up writes a list and saves nothing', async () => {
  await call('POST', '/api/counter/product', { k: 'feta', label: 'Feta', kind: 'manual', title: 'Mijn feta', kcal: 260, c: 1, p: 15, f: 21 });
  const r = await run();
  assert.equal(r.code, 0, r.out);
  const l = list();
  assert.deepEqual([l.Banaan.status, l.Banaan.ah_id], ['ok', '2']);
  assert.equal(l.Ei.ah_id, '4');
  assert.deepEqual([l.Pindakaas.status, l.Pindakaas.now], ['ok', 'no values']);
  assert.deepEqual([l.Paprika.status, l.Paprika.ah_id], ['check', '']);
  assert.match(l.Paprika.options, /^7 AH Rode paprika 30 kcal \| 8 /);
  assert.equal(l.Spinazie.status, 'none');
  assert.equal(l.Feta, undefined); // made by hand, so not touched
  assert.ok(!(await variants('banaan', 'Banaan')).some((v) => v.source === 'ah'));
});

test('apply saves what has a number, as the product in use', async () => {
  const text = readFileSync(FILE, 'utf8').replace('check\tPaprika\t', 'check\tPaprika\twi7').replace('ok\tEi\t4', 'ok\tEi\t-');
  writeFileSync(FILE, text);
  const r = await run('--apply');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /3 saved, 0 failed/);
  const { lastVariant } = await call('GET', '/api/counter?from=2026-12-28&to=2026-12-28');
  const banana = (await variants('banaan', 'Banaan')).find((v) => v.key === lastVariant.banaan);
  assert.deepEqual([banana.source, banana.kcal, banana.approved, banana.serving], ['ah', 93, true, 30]);
  assert.equal(lastVariant.banaan, '2:ah:2'); // under the food that was there, so its piece weight stays
  assert.match(lastVariant.paprika, /:ah:7$/);
  assert.equal(lastVariant.ei, undefined);
  assert.match(lastVariant.feta, /:manual:/);
  assert.match((await run('--apply')).out, /0 saved, 0 failed/);
});

test('basmati rice, matched on part of its name, does not end up under rice', async () => {
  const db = new DatabaseSync(join(dir, 'foods.db'));
  db.exec(`INSERT INTO food (id, slug, name, class, base_unit) VALUES (90, 'rijst', 'Rijst', 'generic', 'g');
    INSERT INTO food_source (food_id, source, source_ref, source_name, kcal, protein, carb, fat) VALUES (90, 'nevo', '640', 'Rijst witte', 350, 7, 78, 0.6)`);
  db.close();
  await call('PATCH', '/api/counter/product', { key: '2:nevo:201', serving_g: 120 }); // makes the app read its foods again
  assert.match((await variants('basmatirijst', 'Basmatirijst'))[0].key, /^90:/);
  const before = readFileSync(FILE, 'utf8');
  writeFileSync(FILE, 'ingredient\tah_id\nBasmatirijst\t7\n');
  const r = await run('--apply');
  writeFileSync(FILE, before);
  assert.match(r.out, /1 saved, 0 failed/);
  const { lastVariant } = await call('GET', '/api/counter?from=2026-12-28&to=2026-12-28');
  assert.match(lastVariant.basmatirijst, /^(?!90:)\d+:ah:7$/);
  assert.ok((await variants('rijst', 'Rijst')).every((v) => v.source !== 'ah'));
});

test('ah.nl that stops answering is not mistaken for "not at AH", and keeps your choices', async () => {
  down = 429;
  const r = await run();
  down = 0;
  assert.equal(r.code, 1);
  assert.match(r.out, /goes on where it was/);
  assert.equal(list().Spinazie.status, 'error');
  assert.equal(list().Ei.ah_id, '-');
  await run();
  assert.equal(list().Spinazie.status, 'none');
});

test('a refusal by ah.nl stops it at once', async () => {
  rmSync(FILE);
  down = 403;
  asked = 0;
  const r = await run();
  down = 0;
  assert.equal(r.code, 1);
  assert.match(r.out, /blocks requests from this server/);
  assert.equal(asked, 1);
  assert.ok(Object.values(list()).every((x) => x.status === 'error'));
});
