import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clashes, farApart, matchIngredient } from '../../src/lib/ingmatch.ts';

const all = (want, rows) => rows.forEach(([t, i, b]) => assert.equal(matchIngredient(t, i, b), want, `${t} / ${i}`));

test('a product that only tastes of an ingredient is something else', () => {
  all('other', [['Optimel Proteïne drinkyoghurt perzik peer', 'Peer', 'Optimel'], ['Optimel Drinkyoghurt Peer', 'Peer', 'Optimel'], ['Optimel Drinkyoghurt Peer', 'Peer'], ['AH Thee citroen', 'Citroen', 'AH'], ["Lay's Chips paprika", 'Paprika'],
    ['Karvan Cévitam Siroop framboos', 'Framboos'], ['AH Roomijs vanille', 'Vanille'], ['Magere yoghurt aardbei', 'Aardbeien']]);
});

test('a product that is the ingredient joins it', () => {
  all('is', [['AH Peer', 'Peer', 'AH'], ['AH Biologisch Peren', 'Peer', 'AH'], ['AH Magere kwark', 'Kwark', 'AH'], ['Optimel Drinkyoghurt', 'Drinkyoghurt', 'Optimel'], ['Eieren', 'Ei'], ['AH Bananen', 'Banaan']]);
});

test('when it could be, the user is asked', () => {
  all('ask', [['AH Conference peer', 'Peer', 'AH'], ['Griekse yoghurt', 'Yoghurt'], ['AH Gedroogde mango', 'Mango', 'AH'], ['Grijs brood', 'Brood']]);
});

test('a name that does not end with the ingredient is not it', () => {
  all('no', [['Jos Poell Pasteitjes', 'Ei'], ['Melk chocolade', 'Melk'], ['Kip en rijst', 'Rijst'], ['Soep met ei', 'Ei'], ['Yoghurt met peer', 'Peer'], ['Prei', 'Ei']]);
});

test('values that are far apart are not the same thing', () => {
  assert.ok(farApart(52, 260));
  assert.ok(!farApart(52, 60));
  assert.ok(!farApart(160, 200));
});

test('the product chosen for an ingredient has to go with it', () => {
  const all = (want, rows) => rows.forEach(([t, i, b]) => assert.equal(clashes(t, i, b), want, `${t} / ${i}`));
  all('wrong', [['Optimel Proteïne drinkyoghurt perzik peer', 'Peer', 'Optimel'], ['Yoghurt met peer', 'Peer'], ['Fritessticks chips', 'Paprika']]);
  all('maybe', [['AH Fusilli', 'Pasta', 'AH'], ['AH Pindakaas', 'Banaan', 'AH']]);
  all(null, [['AH Conference peer', 'Peer', 'AH'], ['AH Scharreleieren', 'Ei', 'AH'], ['Verstegen Kruidenmix Italiaans', 'Italiaanse kruiden'], ['AH Zoete uien', 'Witte ui'], ['AH Keukenzout met jodium', 'Zout'], ['AH Magere yoghurt', 'Yoghurt']]);
});
