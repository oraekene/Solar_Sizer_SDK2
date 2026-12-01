-- The semantic merge decisions. A cluster of ids that the identity rules
-- call possible duplicates is put to the model on the host, and the decision
-- is stored so every later run keeps the merge instead of re-splitting the
-- product.
--
-- The loss of a key is the winner, because the merge only ever folds a member
-- into the reference. A key that is not named keeps its own id, so a cluster
-- the model refused stays flagged exactly as the design asks.

CREATE TABLE IF NOT EXISTS dedupe_merges (
  loser_key TEXT PRIMARY KEY,
  survivor_key TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  decided_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dedupe_survivor ON dedupe_merges(survivor_key);
