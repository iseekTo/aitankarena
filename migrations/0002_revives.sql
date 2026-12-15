CREATE TABLE IF NOT EXISTS revive_invites (
  token_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  series_id TEXT,
  round INTEGER NOT NULL CHECK(round BETWEEN 1 AND 10),
  player TEXT NOT NULL CHECK(player IN ('gpt', 'claude', 'deepseek', 'gemini', 'grok')),
  defeated_by TEXT NOT NULL CHECK(defeated_by IN ('gpt', 'claude', 'deepseek', 'gemini', 'grok')),
  seed INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  claimed_at INTEGER
);

CREATE INDEX IF NOT EXISTS revive_invites_owner ON revive_invites(owner_id, created_at);

CREATE TABLE IF NOT EXISTS revive_claims (
  invite_hash TEXT PRIMARY KEY REFERENCES revive_invites(token_hash) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  claimant_id TEXT NOT NULL,
  claimed_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE INDEX IF NOT EXISTS revive_claims_pending ON revive_claims(owner_id, used_at, claimed_at);
