-- Cloudflare D1 schema for Travel Moods precomputed recommendation snapshots
-- Bind database `travel-moods-reco` as `RECO_DB` in Cloudflare Pages Settings -> Functions -> D1 bindings.

CREATE TABLE IF NOT EXISTS user_recommendation_snapshots (
  cache_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'home',
  snapshot_json TEXT NOT NULL,
  generated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  taste_signature TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_reco_expires ON user_recommendation_snapshots(expires_at);
CREATE INDEX IF NOT EXISTS idx_reco_user ON user_recommendation_snapshots(user_id);
CREATE INDEX IF NOT EXISTS idx_reco_sig ON user_recommendation_snapshots(taste_signature);
