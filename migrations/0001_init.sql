-- Dreamy 3D Workstation — Cloudflare D1 Initial Schema

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  passcode TEXT UNIQUE NOT NULL,
  embed_id TEXT UNIQUE NOT NULL,
  report_token TEXT UNIQUE NOT NULL,
  avatar_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  width REAL NOT NULL,
  depth REAL NOT NULL,
  wall_color TEXT NOT NULL,
  floor_style TEXT NOT NULL,
  lighting_mode TEXT NOT NULL,
  art_style TEXT NOT NULL DEFAULT 'cozy_wood',
  window_wall TEXT NOT NULL,
  openings_json TEXT,
  ai_debug_json TEXT,
  source_note TEXT,
  layout_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rooms_user_updated ON rooms(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS furniture_collection (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  catalog_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  color_hex TEXT NOT NULL,
  rarity TEXT NOT NULL,
  cozy_score INTEGER NOT NULL,
  story TEXT NOT NULL,
  source_room_name TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  unlocked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collection_user_key ON furniture_collection(user_id, catalog_key, color_hex);

CREATE TABLE IF NOT EXISTS generation_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_cache (
  cache_key TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  raw_content TEXT NOT NULL,
  raw_reasoning TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_photos (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  wall TEXT NOT NULL,
  data_url TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_photos_room ON room_photos(room_id);

CREATE TABLE IF NOT EXISTS eval_logs (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  model TEXT NOT NULL,
  geometry_score INTEGER NOT NULL,
  item_recall_score INTEGER,
  position_score INTEGER,
  overall_score INTEGER NOT NULL,
  verdict TEXT NOT NULL,
  issues_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  render_snapshots_json TEXT,
  user_rating TEXT,
  user_reason TEXT,
  manual_edits_count INTEGER NOT NULL DEFAULT 0,
  exported_polaroid INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_eval_logs_room_created ON eval_logs(room_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_eval_logs_user ON eval_logs(user_id);

CREATE TABLE IF NOT EXISTS custom_assets (
  asset_key TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL,
  mount TEXT NOT NULL DEFAULT 'floor',
  parts_json TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_rooms (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  host_user_id TEXT NOT NULL,
  members_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_activity (
  embed_id TEXT PRIMARY KEY,
  activity TEXT NOT NULL,
  app_name TEXT NOT NULL,
  label_zh TEXT NOT NULL,
  emoji TEXT NOT NULL,
  idle_seconds INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'os',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
