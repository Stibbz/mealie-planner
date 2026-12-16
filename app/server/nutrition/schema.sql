PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS food (
  id            INTEGER PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  brand         TEXT,
  class         TEXT NOT NULL CHECK (class IN
                  ('ah_own','national_brand','other_retailer','foodservice','generic')),
  base_unit     TEXT NOT NULL CHECK (base_unit IN ('g','ml')),
  times_logged  INTEGER NOT NULL DEFAULT 0,
  default_grams REAL,
  review_state  TEXT NOT NULL DEFAULT 'pending'
                  CHECK (review_state IN ('pending','confirmed','rejected')),
  merged_into   INTEGER REFERENCES food(id),
  note          TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS food_source (
  id              INTEGER PRIMARY KEY,
  food_id         INTEGER NOT NULL REFERENCES food(id) ON DELETE CASCADE,
  source          TEXT NOT NULL CHECK (source IN ('manual','ah','nevo','yazio')),
  source_ref      TEXT,
  source_name     TEXT,
  basis_unit      TEXT CHECK (basis_unit IN ('g','ml')),
  kcal            REAL,
  protein         REAL,
  carb            REAL,
  fat             REAL,
  satfat          REAL,
  sugar           REAL,
  fiber           REAL,
  salt            REAL,
  sales_unit_size TEXT,
  gtin            TEXT,
  match_status    TEXT,
  match_score     REAL,
  macro_delta     REAL,
  is_substitute   INTEGER NOT NULL DEFAULT 0,
  approved        INTEGER NOT NULL DEFAULT 0,
  fetched_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (food_id, source, source_ref)
);

CREATE INDEX IF NOT EXISTS food_source_food ON food_source(food_id);

CREATE TABLE IF NOT EXISTS food_portion (
  id            INTEGER PRIMARY KEY,
  food_id       INTEGER NOT NULL REFERENCES food(id) ON DELETE CASCADE,
  source        TEXT NOT NULL CHECK (source IN ('manual','ah','nevo','yazio','logged')),
  name          TEXT NOT NULL,
  grams         REAL,
  is_usda_shape INTEGER NOT NULL DEFAULT 0,
  is_suspect    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (food_id, source, name)
);

CREATE INDEX IF NOT EXISTS food_portion_food ON food_portion(food_id);

CREATE TABLE IF NOT EXISTS food_candidate (
  id         INTEGER PRIMARY KEY,
  food_id    INTEGER NOT NULL REFERENCES food(id) ON DELETE CASCADE,
  source     TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  title      TEXT NOT NULL,
  category   TEXT,
  score      REAL,
  UNIQUE (food_id, source, source_ref)
);

CREATE VIEW IF NOT EXISTS source_rank AS
SELECT 'manual' AS source, 0 AS rank
UNION ALL SELECT 'ah', 1
UNION ALL SELECT 'nevo', 2
UNION ALL SELECT 'yazio', 3;

CREATE VIEW IF NOT EXISTS resolved_macro AS
SELECT food_id, source, source_ref, source_name, basis_unit,
       kcal, protein, carb, fat, satfat, sugar, fiber, salt,
       is_substitute, match_status, match_score, macro_delta
FROM (
  SELECT s.*, ROW_NUMBER() OVER (
           PARTITION BY s.food_id ORDER BY s.is_substitute, r.rank, s.fetched_at DESC
         ) AS pick
  FROM food_source s JOIN source_rank r ON r.source = s.source
  WHERE s.kcal IS NOT NULL
)
WHERE pick = 1;

CREATE VIEW IF NOT EXISTS resolved_portion AS
SELECT food_id, source, name, grams
FROM (
  SELECT p.*, ROW_NUMBER() OVER (
           PARTITION BY p.food_id, p.name
           ORDER BY CASE p.source WHEN 'manual' THEN 0 WHEN 'ah' THEN 1
                                  WHEN 'nevo' THEN 2 WHEN 'logged' THEN 3 ELSE 4 END
         ) AS pick
  FROM food_portion p
  WHERE p.grams IS NOT NULL AND p.is_suspect = 0
)
WHERE pick = 1;

CREATE VIEW IF NOT EXISTS portion_conflict AS
SELECT a.food_id, f.name AS food_name, a.name AS portion,
       a.source AS source_a, a.grams AS grams_a,
       b.source AS source_b, b.grams AS grams_b,
       ROUND(ABS(a.grams - b.grams) / NULLIF(MIN(a.grams, b.grams), 0), 3) AS rel_delta
FROM food_portion a
JOIN food_portion b
  ON b.food_id = a.food_id AND b.name = a.name AND b.source > a.source
JOIN food f ON f.id = a.food_id
WHERE a.grams IS NOT NULL AND b.grams IS NOT NULL
  AND ABS(a.grams - b.grams) / NULLIF(MIN(a.grams, b.grams), 0) > 0.20;

CREATE VIEW IF NOT EXISTS review_queue AS
SELECT f.id, f.name, f.brand, f.class, f.times_logged, f.review_state,
       m.source AS macro_source, m.source_name AS matched_as,
       m.match_status, m.match_score, m.macro_delta, m.is_substitute,
       CASE
         WHEN m.food_id IS NULL   THEN 'no_macros'
         WHEN m.source = 'yazio'  THEN 'yazio_only'
         WHEN m.is_substitute = 1 THEN 'substitute_macros'
         ELSE 'unconfirmed_match'
       END AS reason,
       CASE
         WHEN m.food_id IS NULL   THEN 0
         WHEN m.source = 'yazio'  THEN 1
         WHEN m.is_substitute = 1 THEN 2
         ELSE 3
       END AS priority,
       (SELECT COUNT(*) FROM food_candidate c WHERE c.food_id = f.id) AS candidates
FROM food f
LEFT JOIN resolved_macro m ON m.food_id = f.id
WHERE f.review_state = 'pending';

CREATE VIEW IF NOT EXISTS needs_review AS
SELECT * FROM review_queue WHERE priority < 3;

CREATE TABLE IF NOT EXISTS nevo_food (
  nevocode   TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  name_en    TEXT,
  food_group TEXT,
  basis_unit TEXT NOT NULL DEFAULT 'g',
  kcal       REAL,
  protein    REAL,
  carb       REAL,
  fat        REAL,
  satfat     REAL,
  sugar      REAL,
  fiber      REAL,
  sodium_mg  REAL,
  salt       REAL,
  version    TEXT
);

CREATE TABLE IF NOT EXISTS portie_measure (
  id         INTEGER PRIMARY KEY,
  nevocode   TEXT,
  name       TEXT NOT NULL,
  measure    TEXT NOT NULL,
  grams      REAL,
  version    TEXT,
  UNIQUE (nevocode, measure)
);

-- Views that depend on merging and approval are created by the migrations, so
-- one definition serves both a fresh build and an existing database:
--   node migrate-merge.mjs <db>     -- food_root, resolved_macro, resolved_portion
--   node migrate-approve.mjs <db>   -- approved column, review_queue, needs_review
