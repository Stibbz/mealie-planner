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
];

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
