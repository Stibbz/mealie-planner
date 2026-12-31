import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox } from '../../src/lib/outbox.ts';

const memory = () => {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const op = (key, body = { v: 1 }, method = 'PUT') => ({ key, method, path: `/${key}`, body, fail: `${key} mislukt` });
const fail = (status, message = '') => Object.assign(new Error(message), { status });
function box(store = memory()) {
  const t = { store, sent: [], refused: [], waiting: 0, answer: async () => ({}) };
  t.out = createOutbox({ store, send: async (o) => (await t.answer(o), t.sent.push(o)), refused: (o) => t.refused.push(o.key), changed: (n) => (t.waiting = n) });
  return t;
}

test('a change made without a connection survives a refresh and is sent later, once', async () => {
  const a = box();
  a.out.open('chad');
  a.answer = async () => { throw fail(0); };
  a.out.add(op('entry:1'));
  assert.equal(await a.out.flush(), false);
  assert.equal(a.waiting, 1);
  const b = box(a.store); // the page was opened again
  b.out.open('chad');
  assert.equal(b.waiting, 1);
  assert.equal(await b.out.flush(), true);
  assert.deepEqual(b.sent.map((o) => o.key), ['entry:1']);
  assert.equal(b.waiting, 0);
  assert.equal(b.store.m.size, 0);
});

test('waits for a server or login that is away, gives up only on what is refused', async () => {
  const a = box();
  a.out.open('chad');
  for (const s of [401, 403, 429, 500, 502]) {
    a.answer = async () => { throw fail(s); };
    a.out.add(op('entry:1'));
    assert.equal(await a.out.flush(), false, String(s));
  }
  a.answer = async (o) => { if (o.key === 'entry:1') throw fail(400); };
  a.out.add(op('entry:2'));
  assert.equal(await a.out.flush(), true);
  assert.deepEqual(a.refused, ['entry:1']);
  assert.deepEqual(a.sent.map((o) => o.key), ['entry:2']);
  a.answer = async () => { throw fail(403, 'not your entry'); };
  a.out.add(op('entry:3'));
  assert.equal(await a.out.flush(), true);
});

test('only the newest change to the same thing goes out, and still counts as the default for next time', async () => {
  const a = box();
  a.out.open('chad');
  a.out.add(op('entry:1', { grams: 10, remember: true }));
  a.out.add(op('entry:2'));
  a.out.add(op('entry:1', { grams: 20, remember: false }));
  await a.out.flush();
  assert.deepEqual(a.sent.map((o) => o.key), ['entry:2', 'entry:1']);
  assert.deepEqual(a.sent[1].body, { grams: 20, remember: true });
});

test('a change made while the older one is under way is sent after it', async () => {
  const a = box();
  a.out.open('chad');
  let go;
  a.answer = () => new Promise((r) => (go = r));
  a.out.add(op('entry:1', { grams: 10 }));
  const done = a.out.flush();
  a.out.add(op('entry:1', undefined, 'DELETE'));
  a.answer = async () => ({});
  go();
  assert.equal(await done, true);
  assert.deepEqual(a.sent.map((o) => o.method), ['PUT', 'DELETE']);
});

test("someone else on this device never sends another person's changes", async () => {
  const a = box();
  a.out.open('chad');
  a.answer = async () => { throw fail(0); };
  a.out.add(op('entry:1'));
  await a.out.flush();
  a.answer = async () => ({});
  a.out.open('');
  a.out.open('sam');
  await a.out.flush();
  assert.deepEqual(a.sent, []);
  a.out.open('chad');
  await a.out.flush();
  assert.equal(a.sent.length, 1);
});

test('a request that never gets an answer fails in the end, so what waits for it goes on', async () => {
  const { inTime } = await import('../../src/lib/intime.ts');
  await assert.rejects(inTime((signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('stopped')))), 20), /stopped/);
  assert.equal(await inTime(async () => 5, 20), 5);
});

test('two tabs share what is waiting: the newest change wins and nothing of the other tab is lost', async () => {
  const store = memory();
  const [a, b] = [box(store), box(store)];
  a.out.open('chad');
  b.out.open('chad');
  a.answer = b.answer = async () => { throw fail(0); };
  a.out.add(op('entry:1', { v: 'old' }));
  await a.out.flush();
  b.out.add(op('entry:2', { v: 'b' }));
  b.out.add(op('entry:1', { v: 'new' }));
  await b.out.flush();
  a.answer = b.answer = async () => ({});
  a.sent.length = b.sent.length = 0;
  await b.out.flush();
  await a.out.flush();
  const sent = [...b.sent, ...a.sent].map((o) => o.body.v);
  assert.deepEqual(sent, ['b', 'new']);
  assert.deepEqual([a.waiting, b.waiting, store.m.size], [0, 0, 0]);
});

test('a change made in another tab while the older one is under way still goes', async () => {
  const store = memory();
  const [a, b] = [box(store), box(store)];
  a.out.open('chad');
  b.out.open('chad');
  a.answer = async () => { if (!a.sent.length) b.out.add(op('entry:1', { v: 'new' })); return {}; };
  a.out.add(op('entry:1', { v: 'old' }));
  await a.out.flush();
  assert.equal(a.sent.at(-1).body.v, 'new');
  assert.equal(store.m.size, 0);
});
