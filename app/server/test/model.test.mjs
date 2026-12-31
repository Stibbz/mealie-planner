// Recipes as they come from Mealie, and what an amount weighs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from '../../src/lib/model.ts';
import { UNIT_G, unitGrams } from '../../src/lib/units.ts';
import { parseRoute } from '../../src/lib/route.ts';
import { sameVariant } from '../../src/lib/variantkey.ts';

const line = (name, quantity, unit, note = '') => ({ quantity, unit: unit ? { id: `u-${unit}`, name: unit } : null, food: { id: `f-${name}`, name }, note });
const ings = (...l) => normalize({ id: 'r', slug: 'r', name: 'R', recipeIngredient: l, recipeInstructions: [] }).ings;
const short = (l) => l.map((i) => [i.k, i.q, i.unit, i.opt]);

test('a food that stands in a recipe twice counts for both lines', () => {
  assert.deepEqual(short(ings(line('Boter', 50, 'gram'), line('Ui', 1), line('Boter', 20, 'gram'))), [['boter', 70, 'gram', false], ['ui', 1, '', false]]);
  // Units that can be weighed are added up in grams.
  assert.deepEqual(short(ings(line('Olie', 2, 'eetlepel'), line('Olie', 50, 'gram'))), [['olie', 80, 'gram', false]]);
  assert.deepEqual(short(ings(line('Melk', 1, 'liter'), line('Melk', 100, 'ml'))), [['melk', 1100, 'ml', false]]);
  // A line without an amount adds nothing; it does not hide the amount either.
  assert.deepEqual(short(ings(line('Zout', null), line('Zout', 1, 'theelepel'))), [['zout', 1, 'theelepel', false]]);
});

test('needed once is needed, and only what is needed counts', () => {
  assert.deepEqual(short(ings(line('Kaas', 30, 'gram', 'optioneel'), line('Kaas', 100, 'gram'))), [['kaas', 100, 'gram', false]]);
  assert.deepEqual(short(ings(line('Kaas', 30, 'gram', 'optioneel'))), [['kaas', 30, 'gram', true]]);
});

test('amounts that cannot be added up are still told', () => {
  const [ui] = ings(line('Ui', 2), line('Ui', 100, 'gram', 'gesnipperd'));
  assert.equal(ui.q, 2);
  assert.match(ui.note, /100 gram/);
});

test('units weigh what they weigh', () => {
  assert.equal(unitGrams('Pond'), 500);
  assert.equal(unitGrams('ons'), 100);
  assert.equal(unitGrams('tbsp.'), 15);
  assert.equal(unitGrams('tablespoons'), 15);
  assert.equal(unitGrams('teentje'), 4);
  assert.equal(unitGrams('stuk'), null);
  assert.equal(unitGrams('constructor'), null);
  assert.equal(UNIT_G.kg, 1000);
});

test('an address with broken signs in it just opens the app', () => {
  assert.deepEqual(parseRoute('/%E0%A4%A'), { tab: 'teller', id: null });
  assert.deepEqual(parseRoute('/suggesties/%E0%A4%A'), { tab: 'suggesties', id: null });
  assert.deepEqual(parseRoute('/suggesties/abc'), { tab: 'suggesties', id: 'abc' });
});

test('a product stays the same product when its food is merged with another', () => {
  assert.ok(sameVariant('12:ah:7602', '9:ah:7602'));
  assert.ok(sameVariant('n:120', '9:nevo:120'));
  assert.ok(!sameVariant('12:ah:7602', '12:ah:7603'));
  assert.ok(!sameVariant('', '12:ah:7603'));
});
