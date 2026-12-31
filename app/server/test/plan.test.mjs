import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlanSaver, savePlan } from '../../src/lib/plan.ts';
import { shopList, staleDismissed } from '../../src/lib/shoplist.ts';

const isos = [28, 29, 30, 31].map((d) => `2026-12-${d}`).concat(['2027-01-01', '2027-01-02', '2027-01-03']);

test('saving the week plan writes only the days that changed', async () => {
  const log = [];
  const mealie = { remove: async (id) => log.push(`-${id}`), create: async (iso, rid) => log.push(`+${iso} ${rid}`) };
  await savePlan({ 0: { recipeId: 'a', entryId: 1 }, 1: { recipeId: 'b', entryId: 2 }, 2: { recipeId: 'c', entryId: 3 } },
    { 0: { recipeId: 'a' }, 1: { recipeId: 'x' }, 4: { recipeId: 'c' } }, isos, mealie);
  assert.deepEqual(log, ['-2', '+2026-12-29 x', '-3', '+2027-01-01 c']);
});

const ing = (k, opt = false) => ({ k, label: k, q: 100, unit: 'g', unitPlural: 'g', note: '', opt });
const recipe = (id, ings, made) => ({ id, slug: id, t: id, image: false, min: null, srv: 2, tags: [], ings, steps: [], stamp: '', made });
const byId = new Map([
  recipe('curry', [ing('kip'), ing('ui'), ing('rijst'), ing('koriander', true)]),
  recipe('soep', [ing('tomaat'), ing('ui')]),
  recipe('pasta', [ing('spaghetti')]),
].map((r) => [r.id, r]));
const state = (x = {}) => ({ have: {}, staples: {}, out: {}, usage: {}, life: {}, extra: {}, gone: {}, picked: null, plan: {}, past: [], dismissed: {}, bought: {}, added: {}, ...x });
const keys = (l) => l.map((i) => i.k);
const list = (x, day = '2026-12-28') => shopList(state(x), byId, isos, day, (k) => k);

test('the shopping list has what is missing for the days to come, each thing once', () => {
  const r = list({ have: { kip: Date.now() }, staples: { rijst: true }, plan: { 0: { recipeId: 'curry' }, 2: { recipeId: 'soep' } } });
  assert.deepEqual(r.open.map((i) => [i.k, i.group]), [['ui', 'curry'], ['tomaat', 'soep']]);
});

test('staples that ran out and what you added are on it; what you bought or took off is not', () => {
  const r = list({ staples: { rijst: true }, out: { rijst: true }, added: { zeep: 2, citroen: 1, brood: 3 }, plan: { 1: { recipeId: 'soep' } }, have: { ui: Date.now() }, bought: { ui: true, brood: true }, dismissed: { tomaat: true } });
  assert.deepEqual(keys(r.open), ['rijst', 'citroen', 'zeep']);
  assert.deepEqual(r.got, ['ui', 'brood']);
});

test('a day that has passed needs nothing; it is late until you cook it', () => {
  const past = [{ iso: '2026-12-28', recipeId: 'pasta', entryId: 9 }];
  const r = list({ plan: { 0: { recipeId: 'pasta' }, 3: { recipeId: 'soep' } }, past }, '2026-12-30');
  assert.deepEqual(keys(r.open), ['tomaat', 'ui']);
  assert.equal(r.past.length, 1);
  byId.get('pasta').made = '2026-12-29';
  assert.equal(list({ past }, '2026-12-30').past.length, 0);
});

test('plan changes made quickly after each other leave one entry per day in Mealie', async () => {
  let id = 10;
  const rows = [{ id: 1, iso: isos[0], rid: 'a' }];
  const wait = () => new Promise((r) => setTimeout(r, 2));
  const mealie = {
    remove: async (x) => { await wait(); const i = rows.findIndex((r) => r.id === x); assert.ok(i >= 0, `entry ${x} exists`); rows.splice(i, 1); },
    create: async (iso, rid) => { await wait(); rows.push({ id: ++id, iso, rid }); return { id }; },
  };
  const q = createPlanSaver();
  q.known({ 0: { recipeId: 'a', entryId: 1 } });
  const done = [{ 0: { recipeId: 'b' } }, { 0: { recipeId: 'c' }, 1: { recipeId: 'b' } }, { 1: { recipeId: 'c' } }].map((p) => q.save(p, isos, mealie));
  assert.equal(q.busy(), true);
  await Promise.all(done);
  assert.equal(q.busy(), false);
  assert.deepEqual(rows.map((r) => [r.iso, r.rid]), [[isos[1], 'c']]);
});

test('after a change Mealie refused, the next one starts from what is there', async () => {
  const log = [];
  let down = true;
  const mealie = { remove: async (id) => log.push(`-${id}`), create: async (iso, rid) => { if (down) throw new Error('down'); log.push(`+${rid}`); return { id: 5 }; } };
  const q = createPlanSaver();
  q.known({ 0: { recipeId: 'a', entryId: 1 } });
  await assert.rejects(q.save({ 0: { recipeId: 'b' } }, isos, mealie));
  down = false;
  await q.save({ 0: { recipeId: 'b' } }, isos, mealie); // the old one is gone already, so not again
  assert.deepEqual(log, ['-1', '+b']);
});

test('what you bought and used up comes back on the list when a recipe needs it', () => {
  const x = { plan: { 0: { recipeId: 'soep' } }, bought: { ui: true, zeep: true }, added: { zeep: 1 } };
  assert.deepEqual(keys(list(x).open), ['tomaat', 'ui']);
  assert.deepEqual(list(x).got, ['zeep']);
  assert.deepEqual(list({ ...x, have: { ui: Date.now() } }).got, ['ui', 'zeep']);
});

test('taking something off the list holds for the recipes on it now, not for ever', () => {
  const s = state({ plan: { 0: { recipeId: 'soep' } }, dismissed: { ui: true, spaghetti: true, zout: true }, out: { zout: true } });
  assert.deepEqual(staleDismissed(s, byId, isos, isos[0]), ['spaghetti']);
});

test('on Sunday the dinner of today is on the list, though the planner shows next week', () => {
  const r = shopList(state({ plan: { 0: { recipeId: 'pasta' } } }), byId, isos, '2026-12-27', (k) => k, 'soep');
  assert.deepEqual(r.ids, ['soep', 'pasta']);
  byId.get('soep').made = '2026-12-27';
  assert.deepEqual(shopList(state({}), byId, isos, '2026-12-27', (k) => k, 'soep').ids, []);
  byId.get('soep').made = undefined;
});
