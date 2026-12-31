// Changes of the Caloriënteller on their way to the server. Each one is kept on the device, per Mealie
// user, until the server has it, so a meal filled in without a connection survives a refresh. They go
// out one at a time, in order; a newer change to the same thing replaces the one still waiting. Browser tabs
// share the stored list: each reads it again before it changes or sends anything, and only one sends at a time.

export interface Op {
  /** Tells this change from an older one to the same thing, also in another tab. */
  id?: string;
  /** What it changes ("entry:e1", "day:2026-12-28", "targets"). */
  key: string;
  method: 'PUT' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  /** What to say when the server refuses it. */
  fail: string;
}
export interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}
export interface Outbox {
  /** Whose changes these are. Until that is known ('') they are only kept in memory, and go along once it is. */
  open(user: string): void;
  add(op: Op): void;
  /** Sends what is waiting. False when something still is. */
  flush(): Promise<boolean>;
  pending(): Op[];
  clear(): void;
}

const PREFIX = 'foodplanner:unsent:';
const idOf = (o: Op) => o.id ?? JSON.stringify(o);

type Alone = <T>(run: () => Promise<T>) => Promise<T>;
/** Keeps the other tabs from sending meanwhile, or an older change could arrive last. Without locks (no https) it just runs. */
const oneTab: Alone = (run) =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('foodplanner:unsent', run) as ReturnType<typeof run> : run();

/**
 * `send` rejects with an error that has a `status` (0 = no connection). Only a request the server says is
 * wrong is given up on (`refused`); without a connection, a login or a working server it waits.
 */
export function createOutbox({ store, send, refused, changed, alone = oneTab }: {
  store: Store;
  send: (op: Op) => Promise<unknown>;
  refused: (op: Op) => void;
  /** `waiting`: how many changes could not be sent; 0 while things go normally. */
  changed: (waiting: number) => void;
  alone?: Alone;
}): Outbox {
  let user = '';
  let ops: Op[] = [];
  let stuck = false;
  /** The device could not store the list, so the one in memory is the one that counts. */
  let memoryOnly = false;
  let run: Promise<boolean> | null = null;

  const keep = () => {
    if (user) {
      try {
        if (ops.length) store.setItem(PREFIX + user, JSON.stringify(ops));
        else store.removeItem(PREFIX + user);
        memoryOnly = false;
      } catch {
        memoryOnly = true;
        /* no room or private mode: still in memory */
      }
    }
    if (!ops.length) stuck = false;
    changed(stuck ? ops.length : 0);
  };
  const read = (u: string): Op[] => {
    try {
      const v: unknown = JSON.parse(store.getItem(PREFIX + u) ?? '[]');
      return Array.isArray(v) ? (v as Op[]) : [];
    } catch {
      return [];
    }
  };
  /** What is waiting now, also what another tab added or sent. */
  const latest = () => {
    if (user && !memoryOnly) ops = read(user);
    return ops;
  };
  const lost = (e: unknown) => {
    const { status: st = 0, message = '' } = (e ?? {}) as { status?: number; message?: string };
    // A 403 comes from whatever guards the app, unless the app itself says it belongs to someone else.
    if (st === 403) return message.startsWith('not your');
    return st >= 400 && st < 500 && ![401, 408, 429].includes(st);
  };
  const flush = async () => {
    while (latest().length) {
      const op = ops[0];
      const u = user;
      try {
        await send(op);
      } catch (e) {
        if (u !== user) return false;
        latest();
        if (!lost(e)) {
          stuck = true;
          keep();
          return false;
        }
        refused(op);
      }
      if (u !== user) return false;
      // Replaced or cleared while it was under way: then what is there now still has to go.
      ops = latest().filter((x) => idOf(x) !== idOf(op));
      keep();
    }
    // Another tab may have sent what was stuck here.
    if (stuck) keep();
    return true;
  };

  return {
    open(u) {
      if (u === user) return;
      ops = u ? [...read(u), ...(user ? [] : ops)] : [];
      user = u;
      memoryOnly = false;
      stuck = ops.length > 0;
      keep();
    },
    add(op) {
      const old = latest().find((x) => x.key === op.key);
      // An amount to remember for next time stays that, also when the entry changes again before it is sent.
      if (old?.body?.remember && op.body && op.body.remember === false) op = { ...op, body: { ...op.body, remember: true } };
      ops = [...ops.filter((x) => x !== old), { ...op, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}` }];
      keep();
    },
    flush: () => (run ??= alone(flush).finally(() => (run = null))),
    pending: latest,
    clear() {
      ops = [];
      keep();
    },
  };
}
