// Schema changes for the app's own tables in the shared SQLite database
// (foods.db). Each migration runs once, in order, inside a transaction, and is
// recorded in app_migration. Never edit a migration that has shipped: add a new one.

export const MIGRATIONS = [
  {
    id: '001_counter',
    sql: `
      -- Caloriënteller: everything is per Mealie user, so phone and desktop share it.
      CREATE TABLE counter_target (
        user_id    TEXT PRIMARY KEY,
        kcal       REAL NOT NULL,
        carb       REAL NOT NULL,
        protein    REAL NOT NULL,
        fat        REAL NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      -- One planned item in a meal: a recipe (recipe_id) or a loose product (food_key).
      CREATE TABLE counter_entry (
        id         TEXT PRIMARY KEY,
        user_id    TEXT NOT NULL,
        day        TEXT NOT NULL,              -- YYYY-MM-DD
        meal       TEXT NOT NULL CHECK (meal IN ('ontbijt','lunch','diner','snack')),
        pos        REAL NOT NULL DEFAULT 0,
        recipe_id  TEXT,
        food_key   TEXT,
        food_label TEXT,
        made       REAL,                       -- portions the amounts are for
        eaten      REAL,                       -- portions eaten
        grams      REAL,                       -- loose product
        amounts    TEXT,                       -- JSON: ingredient key -> amount in recipe units
        variants   TEXT NOT NULL DEFAULT '{}', -- JSON: ingredient key -> variant key
        from_week  INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((recipe_id IS NULL) <> (food_key IS NULL))
      );
      CREATE INDEX counter_entry_day ON counter_entry(user_id, day);

      -- Which Weekplanner dinner a day last followed, so removing it from the
      -- day sticks until the week plan changes.
      CREATE TABLE counter_day (
        user_id     TEXT NOT NULL,
        day         TEXT NOT NULL,
        week_recipe TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (user_id, day)
      );

      -- A recipe as it was made the last time it was planned.
      CREATE TABLE counter_recipe_use (
        user_id    TEXT NOT NULL,
        recipe_id  TEXT NOT NULL,
        amounts    TEXT NOT NULL,
        made       REAL NOT NULL,
        eaten      REAL NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, recipe_id)
      );

      -- Per ingredient, shared across recipes: the product picked last and, for a
      -- loose product, the grams last used.
      CREATE TABLE counter_ingredient (
        user_id    TEXT NOT NULL,
        ing_key    TEXT NOT NULL,
        variant    TEXT,
        grams      REAL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (user_id, ing_key)
      );
    `,
  },
  {
    // Products can record unsaturated fat, and remember that someone changed the
    // values by hand (an AH product then shows "Aangepast"). food_source belongs
    // to the nutrition import, so this only applies where that table exists.
    id: '002_product_fields',
    run(db) {
      const has = db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='food_source'`).get().n;
      if (!has) return;
      const cols = new Set(db.prepare('PRAGMA table_info(food_source)').all().map((c) => c.name));
      if (!cols.has('unsatfat')) db.exec('ALTER TABLE food_source ADD COLUMN unsatfat REAL');
      if (!cols.has('edited')) db.exec('ALTER TABLE food_source ADD COLUMN edited INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    // Recipes you compose yourself in the Caloriënteller: a few ingredients with amounts (in grams), per user.
    id: '003_counter_recipe',
    sql: `
      CREATE TABLE counter_recipe (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        made REAL NOT NULL DEFAULT 1,
        meal TEXT,
        ings TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX counter_recipe_user ON counter_recipe (user_id);
    `,
  },
  {
    // Loose products were put under any ingredient whose letters occur in their name: "Pasteitjes" under
    // "Ei". Those get a food of their own, meals that count them follow, and the ingredient forgets them.
    id: '004_stray_products',
    run: (db) => giveOwnFood(db, insideWordOnly),
  },
  {
    // What one serving of a product weighs ("Portiegrootte" on ah.nl). NULL: not looked up yet, 0: the shop has none.
    id: '005_serving',
    run(db) {
      const cols = new Set(db.prepare('PRAGMA table_info(food_source)').all().map((c) => c.name));
      if (cols.size && !cols.has('serving_g')) db.exec('ALTER TABLE food_source ADD COLUMN serving_g REAL');
    },
  },
  {
    // Ingredients of a recipe left out of one meal: a JSON list of ingredient keys.
    id: '006_left_out',
    sql: 'ALTER TABLE counter_entry ADD COLUMN left_out TEXT',
  },
  {
    // An own recipe you removed or changed stays for the meals it is in, so what you ate keeps its numbers.
    // counter_hidden is not used (Mealie recipes can't be removed here); it stays because this ran already.
    id: '007_recipe_gone',
    sql: `ALTER TABLE counter_recipe ADD COLUMN gone_at TEXT;
      CREATE TABLE counter_hidden (user_id TEXT NOT NULL, recipe_id TEXT NOT NULL, PRIMARY KEY (user_id, recipe_id));`,
  },
  {
    // A product you removed, as it was (`data` is its food_source row): meals that have it keep its numbers.
    id: '008_product_gone',
    sql: `CREATE TABLE food_source_gone (
      food_id INTEGER NOT NULL, source TEXT NOT NULL, source_ref TEXT NOT NULL, data TEXT NOT NULL,
      gone_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (food_id, source, source_ref));`,
  },
  {
    // Loose products were also put under an ingredient they only taste of: "Optimel Drinkyoghurt Peer" under "Peer".
    id: '009_taste_products',
    run: (db) => giveOwnFood(db, tasteOnly),
  },
  {
    // You said that a product belongs where it is filed, so the product page stops asking.
    id: '010_product_fits',
    run(db) {
      const cols = new Set(db.prepare('PRAGMA table_info(food_source)').all().map((c) => c.name));
      if (cols.size && !cols.has('fits')) db.exec('ALTER TABLE food_source ADD COLUMN fits INTEGER NOT NULL DEFAULT 0');
    },
  },
];

/**
 * Meals and picks of every user go along with a product that moved from variant `from` to `to`. A loose product
 * in a meal becomes `key` (shown as `name`). A recipe that used it forgets it, or with `keep` has it under its new key.
 */
export function follow(db, { from, to, key, name, keep = false }) {
  for (const e of db.prepare('SELECT id, food_key, variants FROM counter_entry WHERE instr(variants, ?) > 0').all(JSON.stringify(from))) {
    const v = JSON.parse(e.variants);
    if (e.food_key && v[e.food_key] === from) db.prepare('UPDATE counter_entry SET food_key = ?, food_label = ?, variants = ? WHERE id = ?').run(key, name, JSON.stringify({ [key]: to }), e.id);
    else {
      for (const k of Object.keys(v)) if (v[k] === from) { if (keep) v[k] = to; else delete v[k]; }
      db.prepare('UPDATE counter_entry SET variants = ? WHERE id = ?').run(JSON.stringify(v), e.id);
    }
  }
  for (const u of db.prepare('SELECT user_id FROM counter_ingredient WHERE variant = ?').all(from))
    db.prepare(`INSERT INTO counter_ingredient (user_id, ing_key, variant) VALUES (?,?,?) ON CONFLICT(user_id, ing_key) DO UPDATE SET variant = excluded.variant`).run(u.user_id, key, to);
  db.prepare('UPDATE counter_ingredient SET variant = ? WHERE variant = ?').run(keep ? to : null, from);
}

/** Products for which `stray(product, food)` holds get a food of their own; meals that count them follow, and the ingredient forgets them. */
function giveOwnFood(db, stray) {
  const has = db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='food_source'`).get().n;
  if (!has) return;
  const rows = db.prepare(`SELECT s.id, s.source, s.source_ref, s.source_name, s.brand, s.basis_unit, f.name, COALESCE(f.merged_into, f.id) AS root
    FROM food_source s JOIN food f ON f.id = s.food_id WHERE s.source IN ('ah', 'manual') AND s.source_name IS NOT NULL`).all();
  const taken = db.prepare('SELECT 1 FROM food WHERE slug = ?');
  const addFood = db.prepare(`INSERT INTO food (slug, name, class, base_unit, review_state) VALUES (?, ?, 'generic', ?, 'confirmed')`);
  for (const s of rows) {
    if (!stray(s.source_name, s.name)) continue;
    const name = s.source_name.replace(/^AH\s+/i, '').trim();
    const base = `keukenkast-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}`;
    let slug = base;
    for (let i = 2; taken.get(slug); i++) slug = `${base}-${i}`;
    const food = Number(addFood.run(slug, name, s.basis_unit === 'ml' ? 'ml' : 'g').lastInsertRowid);
    db.prepare('UPDATE food_source SET food_id = ? WHERE id = ?').run(food, s.id);
    const from = `${s.root}:${s.source}:${s.source_ref ?? ''}`;
    const to = `${food}:${s.source}:${s.source_ref ?? ''}`;
    const key = name.toLowerCase();
    follow(db, { from, to, key, name });
  }
}

/** The name ends with the food, but something made stands before it: drinkyoghurt with the taste of pear (as `matchIngredient` in src/lib/ingmatch.ts). */
export function tasteOnly(product, food) {
  const words = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w && !/^\d/.test(w));
  const stem = (w) => w.replace(/([aeou])\1/g, '$1');
  const same = (x, y) => x === y || ['s', 'n', 'en', 'eren'].some((e) => x === y + e || y === x + e);
  const [p, f] = [words(product), words(food)];
  if (!f.length || p.length <= f.length || p.some((w) => ['en', 'met', 'zonder', 'in', 'op', 'van', 'voor', 'smaak'].includes(w))) return false;
  if (!f.every((w, i) => same(stem(p[p.length - f.length + i]), stem(w)))) return false;
  return p.slice(0, -f.length).some((w) => /(yog?hurt|kwark|skyr|kefir|drink|drank|limonade|siroop|sap|nectar|smoothie|shake|thee|frisdrank|vla|pudding|mousse|toetje|dessert|roomijs|waterijs|koek|koeken|koekjes?|biscuits?|wafels?|reep|repen|chips|crackers?|snoep|taart|cake|muffins?|jam|confiture|knijpfruit|soep|saus|dressing|muesli|granola|cruesli)$|^ijs$/.test(w));
}

/** The food's name occurs in the product's name, but only in the middle of a word ("ei" in "Pasteitjes"). */
export function insideWordOnly(product, food) {
  const f = food.trim().toLowerCase();
  const p = product.toLowerCase();
  if (!f || !p.includes(f)) return false;
  const letter = /[\p{L}\p{N}]/u;
  for (let i = p.indexOf(f); i >= 0; i = p.indexOf(f, i + 1)) {
    const rest = /^[\p{L}\p{N}]*/u.exec(p.slice(i + f.length))[0];
    if (i === 0 || !letter.test(p[i - 1]) || ['', 's', 'n', 'en', 'eren'].includes(rest)) return false;
  }
  return true;
}

export function migrate(db, list = MIGRATIONS) {
  db.exec(`CREATE TABLE IF NOT EXISTS app_migration (
    id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const done = new Set(db.prepare('SELECT id FROM app_migration').all().map((r) => r.id));
  const applied = [];
  for (const m of list) {
    if (done.has(m.id)) continue;
    db.exec('BEGIN');
    try {
      if (m.sql) db.exec(m.sql);
      if (m.run) m.run(db);
      db.prepare('INSERT INTO app_migration (id) VALUES (?)').run(m.id);
      db.exec('COMMIT');
      applied.push(m.id);
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`migration ${m.id} failed: ${e.message}`);
    }
  }
  return applied;
}
