-- VZ Convert (convert.vz.gay) — Cloudflare D1 SQLite Schema
-- Auto-migrated safely via CREATE TABLE IF NOT EXISTS inside worker-convert.ts

CREATE TABLE IF NOT EXISTS conversion_jobs (
  id TEXT PRIMARY KEY,
  source_app TEXT NOT NULL DEFAULT 'portal',
  actor_email TEXT,
  input_file_name TEXT NOT NULL,
  source_format TEXT NOT NULL,
  target_format TEXT NOT NULL,
  input_bytes INTEGER NOT NULL DEFAULT 0,
  output_bytes INTEGER,
  execution_tier TEXT NOT NULL DEFAULT 'browser_edge',
  status TEXT NOT NULL DEFAULT 'queued',
  r2_input_key TEXT,
  r2_output_key TEXT,
  duration_ms INTEGER,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_created
  ON conversion_jobs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conversion_jobs_source_status
  ON conversion_jobs (source_app, status);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  reporter_email TEXT NOT NULL,
  reference_url TEXT,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
);
