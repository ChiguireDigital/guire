-- Güire Cloud · esquema D1 (base guire-sync)
CREATE TABLE IF NOT EXISTS users (
  steamid TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Solo se guarda el SHA-256 del token de sincronización (nunca el token en claro)
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY,
  steamid TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tokens_steamid ON tokens(steamid);

-- Último total de minutos por juego conocido para la cuenta (canónico entre dispositivos)
CREATE TABLE IF NOT EXISTS playtime_state (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  playtime INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid)
);

-- Minutos jugados por día y juego (agregado; una fila por steamid/appid/fecha)
CREATE TABLE IF NOT EXISTS play_events (
  steamid TEXT NOT NULL,
  appid INTEGER NOT NULL,
  date TEXT NOT NULL,
  minutes_delta INTEGER NOT NULL,
  PRIMARY KEY (steamid, appid, date)
);
CREATE INDEX IF NOT EXISTS idx_events_steamid_date ON play_events(steamid, date);

CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT
);

-- Solicitudes diarias al Worker (medidor del plan gratuito; día UTC)
CREATE TABLE IF NOT EXISTS usage_daily (
  day TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0
);

-- Configuración pública (por ejemplo k='donations' con JSON de medios de apoyo)
CREATE TABLE IF NOT EXISTS config (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- Reportes de problemas enviados desde la app (texto + captura opcional)
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  app_version TEXT,
  steamid TEXT,
  page TEXT,
  message TEXT NOT NULL,
  screenshot_mime TEXT,
  screenshot_b64 TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback(created_at);
