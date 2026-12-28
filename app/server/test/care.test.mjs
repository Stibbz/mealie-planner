// Backups, notifications and the made-up Mealie's logout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backup } from '../backup.mjs';
import { createNotify, createWatch } from '../notify.mjs';

test('a backup made while the app runs holds the newest data, and only a week is kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kk-b-'));
  try {
    const db = new DatabaseSync(join(dir, 'foods.db'));
    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES (42)');
    writeFileSync(join(dir, 'household-abc.json'), '{"have":{}}');
    const to = join(dir, 'backups');
    const first = backup(db, dir, to, new Date(2026, 11, 1, 9));
    const copy = new DatabaseSync(join(first, 'foods.db'), { readOnly: true });
    assert.equal(copy.prepare('SELECT x FROM t').get().x, 42);
    copy.close();
    assert.ok(!existsSync(join(first, 'foods.db-wal')));
    assert.equal(readFileSync(join(first, 'household-abc.json'), 'utf8'), '{"have":{}}');
    assert.equal(backup(db, dir, to, new Date(2026, 11, 1, 22)), null);
    for (let d = 2; d <= 10; d++) backup(db, dir, to, new Date(2026, 11, d));
    assert.deepEqual(readdirSync(to), [4, 5, 6, 7, 8, 9, 10].map((d) => `2026-12-${String(d).padStart(2, '0')}`));
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a problem is told once an hour, and again when telling it failed', async () => {
  const sent = [];
  let ok = false;
  let t = 0;
  const notify = createNotify('http://x', { send: async (_, o) => (sent.push(o.body), { ok, status: 500 }), now: () => t });
  assert.equal(await notify('stuk'), false);
  ok = true;
  assert.equal(await notify('stuk'), true);
  assert.equal(await notify('stuk'), false);
  t = 3600_000;
  assert.equal(await notify('stuk'), true);
  assert.equal(sent.length, 3);
  assert.equal(await createNotify('')('stuk'), false);
});

test('one missed check of Mealie says nothing, two do, and so does its return', async () => {
  const said = [];
  let up = true;
  const watch = createWatch(async () => { if (!up) throw new Error('down'); return true; }, async (m) => said.push(m));
  await watch();
  up = false;
  await watch();
  assert.equal(said.length, 0);
  await watch();
  await watch();
  up = true;
  await watch();
  assert.equal(said.length, 2);
});
