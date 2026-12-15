CREATE TABLE IF NOT EXISTS rounds (
  series TEXT NOT NULL,
  turn INTEGER NOT NULL CHECK(turn BETWEEN 1 AND 10),
  day TEXT NOT NULL DEFAULT (date('now')),
  player TEXT NOT NULL,
  winner TEXT,
  difficulty TEXT NOT NULL,
  speed INTEGER NOT NULL,
  version TEXT NOT NULL,
  tanks TEXT NOT NULL,
  PRIMARY KEY (series, turn)
);
CREATE INDEX IF NOT EXISTS rounds_day ON rounds(day);
CREATE TABLE IF NOT EXISTS highlights (day TEXT PRIMARY KEY, slot INTEGER NOT NULL, choice INTEGER);
