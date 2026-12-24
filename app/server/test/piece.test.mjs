import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pieceLine } from '../../src/lib/piece.ts';

test('a standard portion is named after one piece only when it can weigh that', () => {
  assert.equal(pieceLine('Eieren', 60), '1 ei is circa 60 g');
  assert.equal(pieceLine('Volkorenbrood', 35), '1 snee is circa 35 g');
  assert.equal(pieceLine('Volkorenbrood', 70), '1 portie is circa 70 g');
  assert.equal(pieceLine('Prei', 60), '1 portie is circa 60 g');
  assert.equal(pieceLine('Magere kwark', 150), '1 portie is circa 150 g');
});
