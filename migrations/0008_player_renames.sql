-- Keep the cooldown across score resets. Only the player ID and expiry are needed.
CREATE TABLE IF NOT EXISTS player_renames (
  player_id TEXT PRIMARY KEY,
  available_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS player_renames_expiry ON player_renames(available_at);
CREATE TRIGGER IF NOT EXISTS player_rename_clock
AFTER UPDATE OF name ON players WHEN NEW.name <> OLD.name
BEGIN
  DELETE FROM player_renames WHERE available_at <= unixepoch();
  INSERT OR REPLACE INTO player_renames(player_id, available_at)
  VALUES (NEW.id, unixepoch() + 14 * 86400);
END;
