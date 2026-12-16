import { DatabaseSync } from 'node:sqlite';

const dbPath = process.argv[2] ?? '../../../data/foods.db';
const db = new DatabaseSync(dbPath);

const cols = db.prepare(`PRAGMA table_info(food)`).all().map((c) => c.name);
if (!cols.includes('merged_into')) {
  db.exec(`ALTER TABLE food ADD COLUMN merged_into INTEGER REFERENCES food(id)`);
  console.log('added food.merged_into');
} else {
  console.log('food.merged_into already present');
}

db.exec(`
DROP VIEW IF EXISTS needs_review;
DROP VIEW IF EXISTS review_queue;
DROP VIEW IF EXISTS resolved_macro;
DROP VIEW IF EXISTS resolved_portion;
DROP VIEW IF EXISTS food_root;

CREATE VIEW food_root AS
SELECT id AS food_id, COALESCE(merged_into, id) AS root_id FROM food;

CREATE VIEW resolved_macro AS
SELECT root_id AS food_id, member_id, source, source_ref, source_name, basis_unit,
       kcal, protein, carb, fat, satfat, sugar, fiber, salt,
       is_substitute, match_status, match_score, macro_delta
FROM (
  SELECT r.root_id, s.food_id AS member_id, s.source, s.source_ref, s.source_name, s.basis_unit,
         s.kcal, s.protein, s.carb, s.fat, s.satfat, s.sugar, s.fiber, s.salt,
         s.is_substitute, s.match_status, s.match_score, s.macro_delta,
         ROW_NUMBER() OVER (
           PARTITION BY r.root_id ORDER BY s.is_substitute, rk.rank, s.fetched_at DESC
         ) AS pick
  FROM food_source s
  JOIN food_root r ON r.food_id = s.food_id
  JOIN source_rank rk ON rk.source = s.source
  WHERE s.kcal IS NOT NULL
)
WHERE pick = 1;

CREATE VIEW resolved_portion AS
SELECT root_id AS food_id, source, name, grams
FROM (
  SELECT r.root_id, p.source, p.name, p.grams, ROW_NUMBER() OVER (
           PARTITION BY r.root_id, p.name
           ORDER BY CASE p.source WHEN 'manual' THEN 0 WHEN 'ah' THEN 1
                                  WHEN 'nevo' THEN 2 WHEN 'logged' THEN 3 ELSE 4 END
         ) AS pick
  FROM food_portion p
  JOIN food_root r ON r.food_id = p.food_id
  WHERE p.grams IS NOT NULL AND p.is_suspect = 0
)
WHERE pick = 1;

CREATE VIEW review_queue AS
SELECT f.id, f.name, f.brand, f.class, f.review_state, f.default_grams,
       (SELECT SUM(g.times_logged) FROM food g
         WHERE g.id = f.id OR g.merged_into = f.id) AS times_logged,
       (SELECT COUNT(*) FROM food g WHERE g.merged_into = f.id) AS merged_count,
       m.source AS macro_source, m.source_name AS matched_as,
       m.kcal, m.protein, m.carb, m.fat,
       m.match_status, m.match_score, m.macro_delta, m.is_substitute,
       CASE WHEN m.food_id IS NULL THEN 'no_macros'
            WHEN m.source = 'yazio' THEN 'yazio_only'
            WHEN m.is_substitute = 1 THEN 'substitute_macros'
            ELSE 'unconfirmed_match' END AS reason,
       CASE WHEN m.food_id IS NULL THEN 0
            WHEN m.source = 'yazio' THEN 1
            WHEN m.is_substitute = 1 THEN 2
            ELSE 3 END AS priority,
       (SELECT COUNT(*) FROM food_candidate c
         JOIN food_root cr ON cr.food_id = c.food_id
        WHERE cr.root_id = f.id) AS candidates
FROM food f
LEFT JOIN resolved_macro m ON m.food_id = f.id
WHERE f.merged_into IS NULL;

CREATE VIEW needs_review AS SELECT * FROM review_queue WHERE priority < 3;
`);
console.log('views rebuilt for merge support');

const check = db.prepare(`SELECT COUNT(*) n FROM review_queue`).get().n;
console.log(`review_queue rows: ${check}`);
db.close();
