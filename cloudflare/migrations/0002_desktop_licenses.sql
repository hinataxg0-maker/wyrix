CREATE TABLE IF NOT EXISTS wx_desktop_flows (
  id TEXT PRIMARY KEY, secret_hash TEXT NOT NULL, port INTEGER NOT NULL,
  expires INTEGER NOT NULL, state_hash TEXT UNIQUE, receipt_hash TEXT,
  user_id TEXT, username TEXT
);
CREATE INDEX IF NOT EXISTS wx_desktop_flows_expiry ON wx_desktop_flows(expires);
CREATE TABLE IF NOT EXISTS wx_desktop_sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, username TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wx_desktop_licenses (
  id TEXT PRIMARY KEY, key_hash TEXT UNIQUE NOT NULL, label TEXT NOT NULL,
  days INTEGER NOT NULL, created INTEGER NOT NULL, claimed_by TEXT,
  expires INTEGER, revoked INTEGER
);
CREATE INDEX IF NOT EXISTS wx_desktop_licenses_user ON wx_desktop_licenses(claimed_by);
CREATE TABLE IF NOT EXISTS wx_desktop_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL,
  action TEXT NOT NULL, target TEXT, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wx_desktop_limits (
  id TEXT PRIMARY KEY, minute INTEGER NOT NULL, hits INTEGER NOT NULL
);
