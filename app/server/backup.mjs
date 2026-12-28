// A copy of everything the app stores, made once a day while it runs. The database can't be copied as a
// file: recent changes sit in foods.db-wal beside it. VACUUM INTO writes one complete file.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = 7;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Makes today's backup in `dir`/<day>, unless it is there. Returns its path, or null when there was nothing to do. */
export function backup(db, dataDir, dir, now = new Date()) {
  const to = join(dir, day(now));
  if (existsSync(to)) return null;
  // Under another name until it is complete, so a folder with a day as its name can always be restored.
  const part = `${to}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(part, { recursive: true });
  if (db) db.prepare('VACUUM INTO ?').run(join(part, 'foods.db'));
  for (const f of readdirSync(dataDir)) if (/^(household|user)-[\w-]+\.json$/.test(f)) copyFileSync(join(dataDir, f), join(part, f));
  renameSync(part, to);
  for (const old of readdirSync(dir).filter((f) => DAY.test(f)).sort().slice(0, -KEEP)) rmSync(join(dir, old), { recursive: true, force: true });
  return to;
}
