CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY CHECK(length(id) = 36),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 5),
  wins INTEGER NOT NULL CHECK(wins > 0 AND wins <= 1000000),
  streak INTEGER NOT NULL CHECK(streak >= 0 AND streak <= wins),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS players_rank ON players(wins DESC, id);
