CREATE TABLE IF NOT EXISTS wx_scripts (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created INTEGER NOT NULL,
  published_version TEXT
);
CREATE TABLE IF NOT EXISTS wx_script_versions (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL REFERENCES wx_scripts(slug),
  version INTEGER NOT NULL,
  source TEXT NOT NULL,
  packed TEXT,
  created INTEGER NOT NULL,
  UNIQUE(slug, version)
);
CREATE INDEX IF NOT EXISTS wx_script_versions_slug ON wx_script_versions(slug, version DESC);
