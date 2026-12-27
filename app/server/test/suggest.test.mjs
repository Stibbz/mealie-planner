import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayFit, rank, roomFor, suggest } from '../../src/lib/suggest.ts';

const z = { kcal: 0, c: 0, p: 0, f: 0 };
const T = { kcal: 2000, c: 225, p: 125, f: 67 };
const empty = { ontbijt: z, lunch: z, diner: z, snack: z };
const c = (item, kcal, cc, p, f, stock = 1, fits = true) => ({ item, m: { kcal, c: cc, p, f }, stock, fits });
const names = (l) => l.map((x) => x.item);

test('with the day ahead, what is in the house and has protein comes first', () => {
  const r = roomFor('ontbijt', empty, T, 8);
  assert.equal(r.tight, 0);
  const got = names(suggest([c('croissant', 450, 45, 8, 26), c('kwark', 380, 35, 40, 6), c('omelet, niets in huis', 380, 5, 40, 22, 0)], r));
  assert.deepEqual(got[0], 'kwark');
  assert.equal(got.at(-1), 'omelet, niets in huis');
});

test('at the last meal, what fits the rest of the day comes first', () => {
  const day = { ...empty, ontbijt: { kcal: 500, c: 30, p: 60, f: 15 }, lunch: { kcal: 700, c: 50, p: 55, f: 30 }, snack: { kcal: 100, c: 5, p: 5, f: 2 } };
  const r = roomFor('diner', day, T, 18);
  assert.equal(r.tight, 1);
  assert.deepEqual(r.budget, { kcal: 700, c: 140, p: 5, f: 20 });
  assert.equal(names(suggest([c('kipfilet', 330, 0, 62, 7), c('pasta', 690, 130, 15, 14)], r))[0], 'pasta');
});

test('once the day has begun, the best fit wins from stock and protein, at every meal', () => {
  const r = roomFor('lunch', { ...empty, ontbijt: { kcal: 500, c: 60, p: 30, f: 15 } }, T, 12);
  assert.equal(r.begun, true);
  assert.equal(roomFor('lunch', empty, T, 12).begun, false);
  const got = names(rank([c('zonder waarden', 0, 0, 0, 0), c('shake', 250, 5, 50, 2), c('past precies, niet in huis', r.budget.kcal, r.budget.c, r.budget.p, r.budget.f, 0), c('veel te veel', 2400, 250, 90, 110)], r));
  assert.deepEqual(got, ['past precies, niet in huis', 'shake', 'veel te veel', 'zonder waarden']);
});

test('only looks forward: a skipped breakfast adds room instead of holding it back', () => {
  const a = roomFor('lunch', empty, T, 13);
  assert.ok(Math.abs(a.budget.kcal - (2000 * 0.3) / 0.65) < 1);
  // Lunch is over by five, so a snack only leaves room for dinner.
  assert.ok(roomFor('snack', empty, T, 17).budget.kcal > roomFor('snack', empty, T, 9).budget.kcal);
});

test('a full day suggests nothing, and nothing bigger than what is left', () => {
  const day = { ...empty, lunch: { kcal: 1700, c: 100, p: 60, f: 50 } };
  assert.deepEqual(names(suggest([c('curry', 700, 60, 40, 30), c('yoghurt', 150, 10, 15, 3)], roomFor('diner', day, T, 18))), ['yoghurt']);
  assert.deepEqual(suggest([c('yoghurt', 150, 10, 15, 3)], roomFor('diner', { ...day, ontbijt: { ...z, kcal: 290 } }, T, 18)), []);
});

test('what still fits in the day: whole, as 0.75 portion with what a whole one is over, or not', () => {
  const left = { kcal: 600, c: 60, p: 40, f: 20 };
  assert.deepEqual(dayFit({ kcal: 600, c: 60, p: 40, f: 20 }, left), { portion: 1, over: [] });
  assert.deepEqual(dayFit({ kcal: 700, c: 70, p: 30, f: 26 }, left), { portion: 0.75, over: [{ k: 'f', n: 6 }, { k: 'kcal', n: 100 }, { k: 'c', n: 10 }] });
  assert.equal(dayFit({ kcal: 500, c: 40, p: 30, f: 30 }, left), null);
  assert.equal(dayFit({ kcal: 100, c: 10, p: 5, f: 2 }, { kcal: 300, c: 40, p: 20, f: -3 }), null);
});
