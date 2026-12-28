// Builds a small foods.db the way production got its schema: schema.sql, then the two migrations.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const nut = join(here, '..', 'nutrition');

export function buildFoods(path) {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(join(nut, 'schema.sql'), 'utf8'));
  db.close();
  for (const m of ['migrate-merge.mjs', 'migrate-approve.mjs']) execFileSync(process.execPath, [join(nut, m), path], { stdio: 'ignore' });
  const d = new DatabaseSync(path);
  const cols = new Set(d.prepare('PRAGMA table_info(food_source)').all().map((c) => c.name));
  if (!cols.has('favorite')) d.exec('ALTER TABLE food_source ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('brand')) d.exec('ALTER TABLE food_source ADD COLUMN brand TEXT');
  d.exec(`
    INSERT INTO food (id, slug, name, brand, class, base_unit, times_logged, default_grams) VALUES
      (1, 'kwark', 'Magere kwark', NULL, 'generic', 'g', 30, 150),
      (2, 'banaan', 'Banaan', NULL, 'generic', 'g', 10, 120);
    INSERT INTO food_source (food_id, source, source_ref, source_name, brand, basis_unit, kcal, protein, carb, fat, approved) VALUES
      (1, 'ah', '7601', 'AH Magere kwark', 'AH', 'g', 59, 9.2, 4, 0.2, 1),
      (1, 'yazio', NULL, 'Kwark mager', NULL, 'g', 58, 9, 4, 0.2, 0),
      (2, 'nevo', '201', 'Banaan', NULL, 'g', 95, 1.2, 20.4, 0.3, 1);
    INSERT INTO nevo_food (nevocode, name, basis_unit, kcal, protein, carb, fat) VALUES
      ('120', 'Ei kippen- gekookt', 'g', 139, 12.5, 0.3, 9.9),
      ('640', 'Rijst witte ongekookt', 'g', 350, 7, 78, 0.6),
      ('1400', 'Water kraan-', 'g', 0, 0, 0, 0);
  `);
  d.close();
}
