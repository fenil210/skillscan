CREATE TABLE IF NOT EXISTS public_scans (
  canonical_url TEXT PRIMARY KEY,
  display_url TEXT NOT NULL,
  name TEXT NOT NULL,
  owner TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('skill', 'mcp')),
  score INTEGER NOT NULL,
  grade TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('clean', 'flagged')),
  findings_count INTEGER NOT NULL DEFAULT 0,
  findings_json TEXT NOT NULL,
  files_scanned INTEGER NOT NULL DEFAULT 1,
  scanned_at TEXT NOT NULL,
  scan_count INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_public_scans_type_scanned
  ON public_scans (target_type, scanned_at DESC);
