// Data shared through the app's own server: per household, except shownF which
// belongs to the Mealie account.
import { settle } from './model';

export interface Shared {
  staples: Record<string, true>;
  have: Record<string, number>;
  out: Record<string, true>;
  usage: Record<string, number>;
  life: Record<string, number>;
  extra: Record<string, number>;
  gone: Record<string, number>;
  bought: Record<string, true>;
  dismissed: Record<string, true>;
  added: Record<string, number>;
  picked: string | null;
  onboarded: boolean;
  shownF: string[] | null;
}

export interface Owner {
  userId: string;
  householdId: string;
}

export interface Remote extends Owner {
  household: Partial<Shared> | null;
  user: Partial<Pick<Shared, 'shownF'>> | null;
}

const MAPS = ['staples', 'have', 'out', 'usage', 'life', 'extra', 'gone', 'bought', 'dismissed', 'added'] as const;
const VALUES = ['picked', 'onboarded', 'shownF'] as const;
type Field = (typeof MAPS)[number] | (typeof VALUES)[number];

export type Patch = Partial<Record<Field, unknown>>;

type AnyMap = Record<string, unknown>;

export function pick(s: Partial<Shared>): Shared {
  const life = s.life ?? {};
  const { have, extra, gone } = settle({ have: s.have ?? {}, life, extra: s.extra ?? {}, gone: s.gone ?? {} });
  return {
    staples: s.staples ?? {},
    have,
    out: s.out ?? {},
    usage: s.usage ?? {},
    life,
    extra,
    gone,
    bought: s.bought ?? {},
    dismissed: s.dismissed ?? {},
    added: s.added ?? {},
    picked: s.picked ?? null,
    onboarded: s.onboarded ?? false,
    shownF: s.shownF ?? null,
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// What turns `a` into `b`. In map fields a null removes the key.
export function diff(a: Shared, b: Shared): Patch {
  const p: Patch = {};
  for (const f of MAPS) {
    const from = a[f] as AnyMap;
    const to = b[f] as AnyMap;
    const d: AnyMap = {};
    for (const k of new Set([...Object.keys(from), ...Object.keys(to)]))
      if (from[k] !== to[k]) d[k] = Object.prototype.hasOwnProperty.call(to, k) ? to[k] : null;
    if (Object.keys(d).length) p[f] = d;
  }
  for (const f of VALUES) if (!same(a[f], b[f])) p[f] = b[f];
  return p;
}

export function apply(s: Shared, p: Patch): Shared {
  const next: Record<string, unknown> = { ...s };
  for (const f of MAPS) {
    if (!p[f]) continue;
    const map = { ...(s[f] as AnyMap) };
    for (const [k, v] of Object.entries(p[f] as AnyMap)) {
      if (v === null) delete map[k];
      else map[k] = v;
    }
    next[f] = map;
  }
  for (const f of VALUES) if (f in p) next[f] = p[f];
  return next as unknown as Shared;
}

export const isEmpty = (p: Patch) => Object.keys(p).length === 0;

// Moves an undo snapshot along with changes made elsewhere, so undoing only
// reverts what was done here.
export function rebase<T extends Partial<Shared>>(snapshot: T, changes: Patch): T {
  const moved = apply(pick(snapshot), changes);
  return Object.fromEntries(Object.keys(snapshot).map((k) => [k, moved[k as Field]])) as T;
}

// First contact between a device and a household: keep everything from both,
// the server winning where they disagree.
function adopt(remote: Shared, local: Shared): Shared {
  return {
    staples: { ...local.staples, ...remote.staples },
    have: { ...local.have, ...remote.have },
    out: { ...local.out, ...remote.out },
    usage: { ...local.usage, ...remote.usage },
    life: { ...local.life, ...remote.life },
    extra: { ...local.extra, ...remote.extra },
    gone: { ...local.gone, ...remote.gone },
    bought: { ...local.bought, ...remote.bought },
    dismissed: { ...local.dismissed, ...remote.dismissed },
    added: { ...local.added, ...remote.added },
    picked: remote.picked ?? local.picked,
    onboarded: remote.onboarded || local.onboarded,
    shownF: remote.shownF ?? local.shownF,
  };
}

const fromRemote = (r: Remote) => pick({ ...r.household, shownF: r.user?.shownF ?? null });

export interface Device {
  local: Shared;
  base: Shared | null; // the server's state as this device last saw it
  owner: Owner | null;
}

// What this device has to send, given what the server has now.
export function outgoing({ local, base, owner }: Device, remote: Remote): Patch {
  const server = fromRemote(remote);
  let mine = pick(local);
  let seen = base && pick(base);
  // Data left over from another account must not leak into this one.
  if (owner && owner.householdId !== remote.householdId) {
    mine = pick({});
    seen = pick({});
  } else if (owner && owner.userId !== remote.userId) {
    mine = { ...mine, shownF: null };
    seen = seen && { ...seen, shownF: null };
  }
  // If the server lost the household's data, upload this device's copy again.
  if (seen && !remote.household) seen = { ...pick({}), shownF: seen.shownF };
  const target = seen ? apply(server, diff(seen, mine)) : adopt(server, mine);
  return diff(server, target);
}

// The device's new state once the server has answered. `sent` is the local state
// the patch was built from; edits made while waiting stay on top.
export function incoming(current: Shared, sent: Shared, remote: Remote): { next: Shared; base: Shared } {
  const base = fromRemote(remote);
  return { next: apply(base, diff(pick(sent), pick(current))), base };
}
