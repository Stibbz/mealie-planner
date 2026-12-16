import { DatabaseSync } from 'node:sqlite';

const dbPath = process.argv[2] ?? '../../../data/foods.db';
const db = new DatabaseSync(dbPath);

const cols = db.prepare(`PRAGMA table_info(food_source)`).all().map((c) => c.name);
if (!cols.includes('approved')) {
  db.exec(`ALTER TABLE food_source ADD COLUMN approved INTEGER NOT NULL DEFAULT 0`);
  console.log('added food_source.approved');
}

// AH, NEVO and hand-entered label values are trusted sources: their numbers are
// right for the product they describe. Yazio is the user's own unverified log.
const r = db.prepare(`UPDATE food_source SET approved = 1
                      WHERE source IN ('ah','nevo','manual') AND kcal IS NOT NULL`).run();
console.log(`approved ${r.changes} ah/nevo/manual rows`);
db.prepare(`UPDATE food_source SET approved = 0 WHERE source = 'yazio'`).run();

db.exec(`
DROP VIEW IF EXISTS needs_review;
DROP VIEW IF EXISTS review_queue;
DROP VIEW IF EXISTS resolved_macro;

CREATE VIEW resolved_macro AS
SELECT root_id AS food_id, member_id, source, source_ref, source_name, basis_unit,
       kcal, protein, carb, fat, satfat, sugar, fiber, salt,
       is_substitute, approved, match_status, match_score, macro_delta
FROM (
  SELECT r.root_id, s.food_id AS member_id, s.source, s.source_ref, s.source_name, s.basis_unit,
         s.kcal, s.protein, s.carb, s.fat, s.satfat, s.sugar, s.fiber, s.salt,
         s.is_substitute, s.approved, s.match_status, s.match_score, s.macro_delta,
         ROW_NUMBER() OVER (
           PARTITION BY r.root_id ORDER BY s.is_substitute, rk.rank, s.fetched_at DESC
         ) AS pick
  FROM food_source s
  JOIN food_root r ON r.food_id = s.food_id
  JOIN source_rank rk ON rk.source = s.source
  WHERE s.kcal IS NOT NULL
)
WHERE pick = 1;

CREATE VIEW review_queue AS
SELECT f.id, f.name, f.brand, f.class, f.review_state, f.default_grams,
       (SELECT SUM(g.times_logged) FROM food g
         WHERE g.id = f.id OR g.merged_into = f.id) AS times_logged,
       (SELECT COUNT(*) FROM food g WHERE g.merged_into = f.id) AS merged_count,
       m.source AS macro_source, m.source_name AS matched_as,
       m.kcal, m.protein, m.carb, m.fat,
       m.match_status, m.match_score, m.macro_delta, m.is_substitute, m.approved,
       (SELECT COUNT(*) FROM food_source s2
          JOIN food_root sr ON sr.food_id = s2.food_id
         WHERE sr.root_id = f.id AND s2.kcal IS NOT NULL) AS variants,
       CASE WHEN m.food_id IS NULL     THEN 'no_macros'
            WHEN m.approved = 1        THEN 'approved'
            ELSE 'unverified' END AS reason,
       CASE WHEN m.food_id IS NULL THEN 0
            WHEN m.approved = 1 THEN 2
            ELSE 1 END AS priority,
       (SELECT COUNT(*) FROM food_candidate c
          JOIN food_root cr ON cr.food_id = c.food_id
         WHERE cr.root_id = f.id) AS candidates
FROM food f
LEFT JOIN resolved_macro m ON m.food_id = f.id
WHERE f.merged_into IS NULL;

CREATE VIEW needs_review AS SELECT * FROM review_queue WHERE priority < 2;
`);

console.log('views rebuilt');
for (const row of db.prepare(`SELECT reason, COUNT(*) n, SUM(times_logged) logs
                              FROM review_queue GROUP BY reason ORDER BY MIN(priority)`).all())
  console.log(`  ${String(row.reason).padEnd(12)} ${String(row.n).padStart(4)} foods  ${row.logs} logged`);
db.close();
