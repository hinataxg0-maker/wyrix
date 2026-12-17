-- Optional non-secret display suffix; existing hashes and licenses are untouched.
CREATE TABLE IF NOT EXISTS wx_desktop_license_hints (
  license_id TEXT PRIMARY KEY REFERENCES wx_desktop_licenses(id),
  suffix TEXT NOT NULL
);
