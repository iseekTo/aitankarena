-- Names are 1–5 letters. Safe to run again: players is copied, then swapped back.
DROP TABLE IF EXISTS players__rename;
CREATE TABLE players__rename (
  id TEXT PRIMARY KEY CHECK(length(id) = 36),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 5),
  wins INTEGER NOT NULL CHECK(wins > 0 AND wins <= 1000000),
  streak INTEGER NOT NULL CHECK(streak >= 0 AND streak <= wins),
  updated_at INTEGER NOT NULL
);
INSERT INTO players__rename (id, name, wins, streak, updated_at)
SELECT id, substr(name, 1, 5), wins, streak, updated_at FROM players;
DROP TABLE players;
ALTER TABLE players__rename RENAME TO players;
CREATE INDEX IF NOT EXISTS players_rank ON players(wins DESC, id);
