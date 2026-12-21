CREATE TABLE IF NOT EXISTS replays (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  created INTEGER NOT NULL,
  bucket TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS replay_age ON replays(created);
CREATE INDEX IF NOT EXISTS replay_rate ON replays(bucket,created);
