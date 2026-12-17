CREATE TABLE IF NOT EXISTS wx_script_access (slug TEXT PRIMARY KEY REFERENCES wx_scripts(slug), mode TEXT NOT NULL CHECK(mode IN ('public','restricted')));
CREATE TABLE IF NOT EXISTS wx_script_keys (id TEXT PRIMARY KEY, slug TEXT NOT NULL REFERENCES wx_scripts(slug), key_hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, days INTEGER NOT NULL, created INTEGER NOT NULL, claimed_by TEXT, expires INTEGER, revoked INTEGER);
CREATE INDEX IF NOT EXISTS wx_script_keys_user ON wx_script_keys(claimed_by,slug);
CREATE INDEX IF NOT EXISTS wx_script_keys_project ON wx_script_keys(slug,created DESC);
CREATE TABLE IF NOT EXISTS wx_script_blocks (slug TEXT NOT NULL REFERENCES wx_scripts(slug), user_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(slug,user_id));
