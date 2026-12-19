-- A lifetime total has no reliable win dates. Only new, dated wins go here.
CREATE TABLE IF NOT EXISTS player_daily_wins (
  player_id TEXT NOT NULL,
  day TEXT NOT NULL,
  wins INTEGER NOT NULL CHECK (wins BETWEEN 1 AND 1000000),
  PRIMARY KEY (player_id, day)
);
CREATE INDEX IF NOT EXISTS player_daily_wins_day ON player_daily_wins(day, player_id, wins);
