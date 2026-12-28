import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savePlan } from '../../src/lib/plan.ts';
import { shopList } from '../../src/lib/shoplist.ts';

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

test('staples that ran out and what you added are on it; bought and dismissed are not', () => {
  const r = list({ staples: { rijst: true }, out: { rijst: true }, added: { zeep: 2, citroen: 1 }, plan: { 1: { recipeId: 'soep' } }, bought: { ui: true }, dismissed: { tomaat: true } });
  assert.deepEqual(keys(r.open), ['rijst', 'citroen', 'zeep']);
  assert.deepEqual(keys(r.all), ['ui', 'rijst', 'citroen', 'zeep']);
});

test('a day that has passed needs nothing; it is late until you cook it', () => {
  const past = [{ iso: '2026-12-28', recipeId: 'pasta', entryId: 9 }];
  const r = list({ plan: { 0: { recipeId: 'pasta' }, 3: { recipeId: 'soep' } }, past }, '2026-12-30');
  assert.deepEqual(keys(r.open), ['tomaat', 'ui']);
  assert.equal(r.past.length, 1);
  byId.get('pasta').made = '2026-12-29';
  assert.equal(list({ past }, '2026-12-30').past.length, 0);
});
