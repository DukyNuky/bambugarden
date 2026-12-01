/**
 * Schema wird bei jedem Start idempotent angewendet. Für spätere echte
 * Migrationen ist `user_version` in db/index.ts vorgesehen.
 */
export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',   -- 'admin' | 'user'
  changelog_seen TEXT,                          -- zuletzt gesehene Version der Neuigkeiten
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS extension_keys (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  digest TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS invites (
  code       TEXT PRIMARY KEY,
  role       TEXT NOT NULL DEFAULT 'user',
  note       TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  used_at    TEXT
);

-- Ein "Model" bündelt zusammengehörige Dateien (z.B. STL + fertig geslicte 3MF).
CREATE TABLE IF NOT EXISTS models (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_url  TEXT,
  designer    TEXT,
  license     TEXT,
  notes       TEXT NOT NULL DEFAULT '',
  thumb       TEXT,                             -- Dateiname in thumbs/
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS files (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  model_id   INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  filename   TEXT NOT NULL,                     -- Name auf der Platte in files/
  orig_name  TEXT NOT NULL,
  kind       TEXT NOT NULL,                     -- 'stl' | '3mf' | 'gcode' | 'image' | 'other'
  size       INTEGER NOT NULL,
  sha256     TEXT NOT NULL,
  thumb      TEXT,
  meta       TEXT NOT NULL DEFAULT '{}',        -- JSON: Druckzeit, Filament, Bounding-Box ...
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_files_hash ON files(sha256);
CREATE INDEX IF NOT EXISTS idx_files_model ON files(model_id);
-- MakerWorld-Design einer Datei: Profile und Fassungen desselben Designs gehören in ein Model.
CREATE INDEX IF NOT EXISTS idx_files_design ON files(json_extract(meta, '$.makerworld.designModelId'));
CREATE INDEX IF NOT EXISTS idx_files_geometry ON files(json_extract(meta, '$.geometry'));

CREATE TABLE IF NOT EXISTS tags (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);

CREATE TABLE IF NOT EXISTS model_tags (
  model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (model_id, tag_id)
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  model_id INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, model_id)
);

CREATE TABLE IF NOT EXISTS collections (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color      TEXT NOT NULL DEFAULT '#00ae42',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS collection_models (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  model_id      INTEGER NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  added_at      TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (collection_id, model_id)
);
CREATE INDEX IF NOT EXISTS idx_collection_models_model ON collection_models(model_id);

CREATE TABLE IF NOT EXISTS wishlist (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  url        TEXT NOT NULL,
  title      TEXT NOT NULL,
  image_url  TEXT,
  designer   TEXT,
  notes      TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'open',      -- 'open' | 'planned' | 'printed' | 'rejected'
  model_id   INTEGER REFERENCES models(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wishlist_votes (
  wishlist_id INTEGER NOT NULL REFERENCES wishlist(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (wishlist_id, user_id)
);

CREATE TABLE IF NOT EXISTS printers (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  model        TEXT NOT NULL DEFAULT 'P1P',
  mode         TEXT NOT NULL DEFAULT 'lan',     -- 'lan' | 'cloud'
  host         TEXT,                            -- IP im LAN-Modus
  serial       TEXT NOT NULL,
  access_code  TEXT,                            -- LAN-Modus
  cloud_region TEXT NOT NULL DEFAULT 'eu',      -- 'eu' | 'cn'
  cloud_email  TEXT,
  cloud_token  TEXT,
  cloud_uid    TEXT,                            -- MQTT-Benutzername "u_<uid>"
  enabled      INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Letzter bekannter Zustand, damit die UI nach einem Reload sofort etwas zeigt.
CREATE TABLE IF NOT EXISTS printer_state (
  printer_id INTEGER PRIMARY KEY REFERENCES printers(id) ON DELETE CASCADE,
  online     INTEGER NOT NULL DEFAULT 0,
  state      TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS prints (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  printer_id   INTEGER REFERENCES printers(id) ON DELETE SET NULL,
  task_name    TEXT NOT NULL,
  gcode_file   TEXT,
  subtask_id   TEXT,                            -- Task-ID des Druckers, zum Deduplizieren
  model_id     INTEGER REFERENCES models(id) ON DELETE SET NULL,
  file_id      INTEGER REFERENCES files(id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'running', -- 'running' | 'finished' | 'failed' | 'cancelled'
  started_at   TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at  TEXT,
  duration_s   INTEGER,
  layers_total INTEGER,
  weight_g     REAL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_prints_printer ON prints(printer_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prints_subtask ON prints(printer_id, subtask_id)
  WHERE subtask_id IS NOT NULL;
`;
