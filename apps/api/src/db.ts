import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DB_PATH, TZ } from './env.ts';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

/** Schema version (PRAGMA user_version). Bump it whenever a migration is added so a backup is made before upgrading. */
const SCHEMA_VERSION = 16;
const BACKUP_DIR = path.join(path.dirname(DB_PATH), 'backups');
const AUTO_BACKUPS_KEPT = 7;
const PRE_BACKUPS_KEPT = 5;

function backupDir(): string {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  return BACKUP_DIR;
}

/** Local sessions are stored as SHA-256 hashes with a version prefix (issue #74). */
export function hashSessionToken(token: string): string {
  return 'sha256:' + crypto.createHash('sha256').update(String(token)).digest('hex');
}

/**
 * Removes auth sessions, Cloud bearer tokens and legacy device tokens from a backup database
 * and rewrites it with secure_delete + VACUUM so no token bytes remain in free pages (issue #74).
 * Returns true when the file is readable/sanitized (even if it had nothing to remove).
 */
function sanitizeBackupDatabase(file: string): boolean {
  let database: DatabaseSync | null = null;
  try {
    database = new DatabaseSync(file);
    database.exec('PRAGMA secure_delete = ON;');
    const tables = new Set((database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as any[]).map((r) => String(r.name)));
    let changed = false;
    for (const table of ['auth_sessions', 'cloud_sync', 'devices']) {
      if (!tables.has(table)) continue;
      try {
        const res = database.prepare(`DELETE FROM ${table}`).run();
        if (Number((res as any)?.changes || 0) > 0) changed = true;
      } catch { /* table schema from an older backup: skip */ }
    }
    if (changed) {
      try { database.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* no WAL */ }
      database.exec('VACUUM;');
      try { database.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* no WAL */ }
    }
    database.close();
    database = null;
    return true;
  } catch (e) {
    try { database?.close(); } catch { /* noop */ }
    console.warn('[db] could not sanitize backup', path.basename(file), e);
    return false;
  }
}

/** Extra safety on every startup: scrub any older backup that still contains tokens. */
function sanitizeExistingBackups(): void {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return;
    for (const name of fs.readdirSync(BACKUP_DIR)) {
      if (!name.endsWith('.db')) continue;
      sanitizeBackupDatabase(path.join(BACKUP_DIR, name));
    }
  } catch (e) {
    console.warn('[db] backup sanitization scan failed', e);
  }
}

/** Removes one deleted account's rows from all local backups (issue #74). */
function purgeUserFromBackupFile(file: string, userId: number, steamid: string): void {
  let database: DatabaseSync | null = null;
  try {
    database = new DatabaseSync(file);
    database.exec('PRAGMA secure_delete = ON;');
    const tables = (database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as any[]).map((r) => String(r.name));
    let changed = false;
    for (const table of tables) {
      const quoted = `"${table.replace(/"/g, '""')}"`;
      let cols: Set<string>;
      try {
        cols = new Set((database.prepare(`PRAGMA table_info(${quoted})`).all() as any[]).map((r) => String(r.name)));
      } catch { continue; }
      const clauses: string[] = [];
      const params: any[] = [];
      if (cols.has('user_id')) { clauses.push('user_id = ?'); params.push(userId); }
      if (steamid && cols.has('steamid')) { clauses.push('steamid = ?'); params.push(steamid); }
      if (steamid && cols.has('steamid64')) { clauses.push('steamid64 = ?'); params.push(steamid); }
      if (!clauses.length) continue;
      try {
        const res = database.prepare(`DELETE FROM ${quoted} WHERE ${clauses.join(' OR ')}`).run(...params);
        if (Number((res as any)?.changes || 0) > 0) changed = true;
      } catch { /* skip incompatible table */ }
    }
    if (changed) {
      try { database.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* no WAL */ }
      database.exec('VACUUM;');
    }
    database.close();
    database = null;
  } catch (e) {
    try { database?.close(); } catch { /* noop */ }
    console.warn('[db] could not purge deleted account from backup', path.basename(file), e);
  }
}

export function purgeUserFromBackups(userId: number, steamid: string): void {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return;
    for (const name of fs.readdirSync(BACKUP_DIR)) {
      if (!name.endsWith('.db')) continue;
      purgeUserFromBackupFile(path.join(BACKUP_DIR, name), Number(userId), String(steamid || ''));
    }
  } catch (e) {
    console.warn('[db] backup user purge scan failed', e);
  }
}

/** Writes a consistent, token-free copy of the database with VACUUM INTO + sanitization. */
function createSanitizedCopy(database: DatabaseSync, dest: string): boolean {
  const tmp = `${dest}.tmp-${process.pid}-${Date.now()}`;
  try {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* noop */ }
    database.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    database.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    if (!sanitizeBackupDatabase(tmp)) throw new Error('sanitize failed');
    fs.renameSync(tmp, dest);
    return true;
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* noop */ }
    console.warn('[db] could not create sanitized backup', path.basename(dest), e);
    return false;
  }
}

function backupStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function checkIntegrity(database: DatabaseSync, label = 'database'): boolean {
  try {
    const rows = database.prepare('PRAGMA integrity_check').all() as any[];
    if (rows.length === 1 && Object.values(rows[0] || {})[0] === 'ok') return true;
    console.error(`[db] integrity_check failed (${label}):`, JSON.stringify(rows).slice(0, 800));
  } catch (e) {
    console.error(`[db] integrity_check error (${label}):`, e);
  }
  return false;
}

function userTableCount(database: DatabaseSync): number {
  try {
    const tables = database.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get() as any;
    return Number(tables?.c || 0);
  } catch { return 0; }
}

function backupBeforeUpgrade(database: DatabaseSync): void {
  try {
    if (!fs.existsSync(DB_PATH) || fs.statSync(DB_PATH).size === 0) return;
    // A brand-new database file has no user tables yet: nothing to back up.
    if (userTableCount(database) === 0) return;
    const dir = backupDir();
    const dest = path.join(dir, `guire-pre-v${SCHEMA_VERSION}-${backupStamp()}.db`);
    // Pre-upgrade backups are sanitized too: no local session hashes, Cloud bearer tokens or devices.
    if (!createSanitizedCopy(database, dest)) return;
    // Rotate by numeric schema version first (v10 is newer than v9 even though "1" < "9" as text), then name.
    const preVersion = (name: string) => Number(/^guire-pre-v(\d+)-/.exec(name)?.[1] || 0);
    const backups = fs.readdirSync(dir)
      .filter((f) => /^guire-pre-v\d+-.*\.db$/.test(f))
      .sort((a, b) => (preVersion(a) - preVersion(b)) || a.localeCompare(b));
    while (backups.length > PRE_BACKUPS_KEPT) {
      const old = backups.shift();
      if (old) {
        for (const suffix of ['', '-wal', '-shm']) {
          try { fs.unlinkSync(path.join(dir, old + suffix)); } catch { /* noop */ }
        }
      }
    }
    console.log(`[db] backup created before schema v${SCHEMA_VERSION}: ${path.basename(dest)}`);
  } catch (e) {
    console.warn('[db] could not create the pre-migration backup', e);
  }
}

/**
 * Daily rotating copy of the local database (kept for AUTO_BACKUPS_KEPT days). Uses VACUUM INTO
 * so the copy is consistent even while WAL mode is active.
 */
function runAutoBackupOn(database: DatabaseSync): string | null {
  try {
    if (!fs.existsSync(DB_PATH) || fs.statSync(DB_PATH).size === 0) return null;
    if (userTableCount(database) === 0) return null;
    const users = database.prepare('SELECT COUNT(*) AS c FROM users').get() as any;
    if (Number(users?.c || 0) === 0) return null;
    const dir = backupDir();
    const day = new Date().toISOString().slice(0, 10);
    const dest = path.join(dir, `guire-auto-${day}.db`);
    if (fs.existsSync(dest)) return dest;
    const tmp = `${dest}.tmp`;
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* noop */ }
    // VACUUM INTO + sanitize (auth_sessions, cloud_sync and devices are excluded from backups).
    if (!createSanitizedCopy(database, dest)) return null;
    const autos = fs.readdirSync(dir).filter((f) => /^guire-auto-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    while (autos.length > AUTO_BACKUPS_KEPT) {
      const old = autos.shift();
      if (old) { try { fs.unlinkSync(path.join(dir, old)); } catch { /* noop */ } }
    }
    console.log(`[db] daily backup created: ${path.basename(dest)}`);
    return dest;
  } catch (e) {
    console.warn('[db] daily backup failed', e);
    return null;
  }
}

/** Validates a backup file before restoring it (integrity check + must contain user tables). */
function isValidBackupFile(file: string): boolean {
  let probe: DatabaseSync | null = null;
  try {
    probe = new DatabaseSync(file);
    if (!checkIntegrity(probe, path.basename(file))) return false;
    return userTableCount(probe) > 0;
  } catch {
    return false;
  } finally {
    try { probe?.close(); } catch { /* noop */ }
  }
}

function removeSidecars(file: string): void {
  for (const suffix of ['-wal', '-shm']) {
    try { fs.unlinkSync(file + suffix); } catch { /* noop */ }
  }
}

/** Moves a damaged database (and its WAL/SHM sidecars) aside without deleting anything. */
function moveCorruptDatabaseAside(): string | null {
  try {
    const dest = path.join(path.dirname(DB_PATH), `guire.corrupt-${backupStamp()}.db`);
    fs.renameSync(DB_PATH, dest);
    for (const suffix of ['-wal', '-shm']) {
      try { if (fs.existsSync(DB_PATH + suffix)) fs.renameSync(DB_PATH + suffix, dest + suffix); } catch { /* noop */ }
    }
    return dest;
  } catch (e) {
    console.warn('[db] could not move the damaged database aside', e);
    return null;
  }
}

function restoreLatestValidBackup(): string | null {
  try {
    if (!fs.existsSync(BACKUP_DIR)) return null;
    const candidates = fs.readdirSync(BACKUP_DIR)
      .filter((f) => /^guire-(pre-v\d+-.*|auto-\d{4}-\d{2}-\d{2})\.db$/.test(f))
      .sort()
      .reverse();
    for (const name of candidates) {
      const src = path.join(BACKUP_DIR, name);
      if (!isValidBackupFile(src)) continue;
      try {
        fs.copyFileSync(src, DB_PATH);
        removeSidecars(DB_PATH);
        console.warn(`[db] restored local database from backup ${name}`);
        return name;
      } catch (e) {
        console.warn('[db] could not restore backup', name, e);
      }
    }
  } catch (e) {
    console.warn('[db] backup scan failed', e);
  }
  return null;
}

function configureDatabase(database: DatabaseSync): void {
  database.exec('PRAGMA journal_mode = WAL;');
  database.exec('PRAGMA synchronous = NORMAL;');
  database.exec('PRAGMA cache_size = -8000;');
  database.exec('PRAGMA temp_store = MEMORY;');
  database.exec('PRAGMA foreign_keys = ON;');
}

/** Opens SQLite, verifies integrity on startup and restores the newest valid backup if damaged. */
function openDatabase(): DatabaseSync {
  const existed = fs.existsSync(DB_PATH) && fs.statSync(DB_PATH).size > 0;
  let database = new DatabaseSync(DB_PATH);
  let healthy = true;
  let prevVersion = 0;
  const readVersion = (): number => {
    try { return Number((database.prepare('PRAGMA user_version').get() as any)?.user_version || 0); } catch { return 0; }
  };
  if (existed) {
    prevVersion = readVersion();
    healthy = checkIntegrity(database);
    if (!healthy) {
      console.error('[db] local database failed integrity_check; trying to restore the newest valid backup');
      try { database.close(); } catch { /* noop */ }
      const corrupt = moveCorruptDatabaseAside();
      if (corrupt) console.error(`[db] damaged database kept at ${path.basename(corrupt)}`);
      const restored = restoreLatestValidBackup();
      if (!restored) console.error('[db] no valid backup found; starting with a fresh database (the damaged copy was kept)');
      database = new DatabaseSync(DB_PATH);
      // The restored copy may be from an older schema: migrate it from its real version (so data
      // migrations such as the play_events consolidation still run).
      prevVersion = readVersion();
    }
  }
  configureDatabase(database);
  if (existed && healthy && prevVersion < SCHEMA_VERSION) backupBeforeUpgrade(database);
  migrateDatabase(database, prevVersion);
  sanitizeExistingBackups();
  return database;
}

/** Checkpoints WAL and closes SQLite cleanly (used on sidecar shutdown). */
export function closeDb(): void {
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* noop */ }
  try { db.close(); } catch { /* already closed */ }
}

/** Runs the daily automatic backup (no-op if today's copy already exists). */
export function runAutoBackup(): string | null {
  return runAutoBackupOn(db);
}

// ---------- named backups, listing and guided restore (issue #39) ----------
const NAMED_BACKUPS_KEPT = 5;
const BACKUP_NAME_RE = /^guire-(auto-\d{4}-\d{2}-\d{2}|pre-v\d+-[A-Za-z0-9-]+|pre-import-[A-Za-z0-9-]+|pre-restore-[A-Za-z0-9-]+|manual-[A-Za-z0-9-]+)\.db$/;

export type BackupKind = 'auto' | 'pre-upgrade' | 'pre-import' | 'pre-restore' | 'manual';
export type BackupInfo = {
  name: string;
  kind: BackupKind;
  date: string | null;
  size: number;
  modifiedAt: number;
};

function backupKindOf(name: string): BackupKind {
  if (name.startsWith('guire-auto-')) return 'auto';
  if (name.startsWith('guire-pre-v')) return 'pre-upgrade';
  if (name.startsWith('guire-pre-import-')) return 'pre-import';
  if (name.startsWith('guire-pre-restore-')) return 'pre-restore';
  return 'manual';
}

/** Creates a consistent copy of the open database (VACUUM INTO) and rotates older copies of that purpose. */
function createNamedBackupOn(database: DatabaseSync, purpose: 'pre-import' | 'pre-restore'): string | null {
  try {
    if (!fs.existsSync(DB_PATH) || fs.statSync(DB_PATH).size === 0) return null;
    if (userTableCount(database) === 0) return null;
    const dir = backupDir();
    const dest = path.join(dir, `guire-${purpose}-${backupStamp()}.db`);
    if (!createSanitizedCopy(database, dest)) return null;
    const pattern = new RegExp(`^guire-${purpose}-[A-Za-z0-9-]+\\.db$`);
    const copies = fs.readdirSync(dir).filter((f) => pattern.test(f)).sort();
    while (copies.length > NAMED_BACKUPS_KEPT) {
      const old = copies.shift();
      if (old) { try { fs.unlinkSync(path.join(dir, old)); } catch { /* noop */ } }
    }
    return dest;
  } catch (e) {
    console.warn(`[db] ${purpose} backup failed`, e);
    return null;
  }
}

/** Backup taken before applying an import or restoring another backup (kept 5 per purpose). */
export function createBackup(purpose: 'pre-import' | 'pre-restore'): string | null {
  return createNamedBackupOn(db, purpose);
}

export function backupsDirectory(): string {
  return BACKUP_DIR;
}

/** Automatic and safety backups available for a guided restore, newest first. */
export function listBackups(): BackupInfo[] {
  const dir = backupDir();
  const out: BackupInfo[] = [];
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter((f) => BACKUP_NAME_RE.test(f)); } catch { return out; }
  for (const name of names) {
    try {
      const stat = fs.statSync(path.join(dir, name));
      if (!stat.isFile()) continue;
      const kind = backupKindOf(name);
      const auto = /^guire-auto-(\d{4}-\d{2}-\d{2})\.db$/.exec(name);
      out.push({
        name, kind,
        date: auto ? auto[1] : stat.mtime.toISOString().slice(0, 10),
        size: stat.size,
        modifiedAt: Math.floor(stat.mtimeMs / 1000),
      });
    } catch { /* skip unreadable file */ }
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt || b.name.localeCompare(a.name));
}

/** Validates a backup file name + contents before it is offered for restore. */
export function validateBackup(name: string): { ok: boolean; error?: string } {
  const clean = String(name || '');
  if (!BACKUP_NAME_RE.test(clean) || !/^[A-Za-z0-9._-]+$/.test(clean)) return { ok: false, error: 'invalid_name' };
  const file = path.join(BACKUP_DIR, clean);
  if (!fs.existsSync(file)) return { ok: false, error: 'not_found' };
  if (!isValidBackupFile(file)) return { ok: false, error: 'invalid_backup' };
  return { ok: true };
}

/**
 * Restores the local database from a validated backup. A safety copy of the current database is
 * written first (guire-pre-restore-*.db); the backup is copied to a temporary file, verified again,
 * swapped in while SQLite is closed and then reopened + migrated if it is an older schema.
 */
export function restoreBackup(name: string): { ok: boolean; error?: string; safetyBackup?: string; restored?: string } {
  const check = validateBackup(name);
  if (!check.ok) return check;
  const src = path.join(BACKUP_DIR, String(name));
  const safety = createNamedBackupOn(db, 'pre-restore');
  if (!safety) return { ok: false, error: 'safety_backup_failed' };
  const safetyName = path.basename(safety);
  const tmp = `${DB_PATH}.restore-${Date.now()}.tmp`;
  try {
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* noop */ }
    try { db.close(); } catch { /* noop */ }
    fs.copyFileSync(src, tmp);
    // Whatever backup is restored, sessions and Cloud tokens are never brought back to life.
    if (!sanitizeBackupDatabase(tmp) || !isValidBackupFile(tmp)) {
      try { fs.unlinkSync(tmp); } catch { /* noop */ }
      db = new DatabaseSync(DB_PATH);
      configureDatabase(db);
      return { ok: false, error: 'invalid_backup', safetyBackup: safetyName };
    }
    removeSidecars(DB_PATH);
    try {
      fs.renameSync(tmp, DB_PATH);
    } catch {
      try { fs.unlinkSync(DB_PATH); } catch { /* noop */ }
      fs.renameSync(tmp, DB_PATH);
    }
    removeSidecars(DB_PATH);
    db = new DatabaseSync(DB_PATH);
    let restoredVersion = 0;
    try { restoredVersion = Number((db.prepare('PRAGMA user_version').get() as any)?.user_version || 0); } catch { /* noop */ }
    configureDatabase(db);
    if (restoredVersion < SCHEMA_VERSION) migrateDatabase(db, restoredVersion);
    console.log(`[db] restored local database from ${name} (safety copy: ${safetyName})`);
    return { ok: true, safetyBackup: safetyName, restored: String(name) };
  } catch (e) {
    console.error('[db] restore failed', e);
    try { fs.rmSync(tmp, { force: true }); } catch { /* noop */ }
    try {
      db = new DatabaseSync(DB_PATH);
      configureDatabase(db);
    } catch { /* keep the error response; startup recovery handles a damaged file */ }
    return { ok: false, error: 'restore_failed', safetyBackup: safetyName };
  }
}

export let db: DatabaseSync = openDatabase();

function migrateDatabase(database: DatabaseSync, prevVersion: number): void {
  // All schema creation and migrations run in one transaction: an interrupted upgrade rolls back
  // completely instead of leaving a half-migrated schema behind (the pre-upgrade backup stays intact).
  database.exec('BEGIN IMMEDIATE');
  try {
  database.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    steamid64 TEXT UNIQUE NOT NULL,
    persona_name TEXT,
    avatar_url TEXT,
    profile_url TEXT,
    country TEXT,
    pricing_country TEXT,
    pricing_currency TEXT,
    account_created INTEGER,
    visibility_state INTEGER,
    is_private INTEGER DEFAULT 0,
    playtime_hidden INTEGER DEFAULT 0,
    playtime_baseline_pending INTEGER DEFAULT 0,
    playtime_zero_baseline INTEGER DEFAULT 0,
    plus INTEGER DEFAULT 0,
    plus_since INTEGER,
    plus_plan TEXT,
    supporter INTEGER DEFAULT 0,
    is_demo INTEGER DEFAULT 0,
    steam_level INTEGER,
    steam_xp INTEGER,
    created_at INTEGER NOT NULL,
    last_sync_at INTEGER,
    sync_status TEXT DEFAULT 'idle',
    sync_progress INTEGER DEFAULT 0,
    sync_message TEXT,
    sync_error TEXT
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS games (
    appid INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    icon_url TEXT,
    cover_image TEXT,
    card_image TEXT,
    header_image TEXT,
    genres TEXT,
    categories TEXT,
    price_cents INTEGER,
    price_currency TEXT DEFAULT 'PEN',
    price_initial_cents INTEGER,
    discount_percent INTEGER DEFAULT 0,
    release_date TEXT,
    short_description TEXT,
    achievements_total INTEGER,
    details_fetched_at INTEGER,
    hero_image TEXT,
    art_fetched_at INTEGER,
    art_version INTEGER DEFAULT 0,
    details_lang TEXT,
    is_demo INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS game_prices (
    appid INTEGER NOT NULL,
    country TEXT NOT NULL,
    currency TEXT NOT NULL,
    price_cents INTEGER,
    price_initial_cents INTEGER,
    discount_percent INTEGER DEFAULT 0,
    fetched_at INTEGER NOT NULL,
    PRIMARY KEY (appid, country)
  );
  CREATE INDEX IF NOT EXISTS idx_game_prices_country ON game_prices(country);
  CREATE TABLE IF NOT EXISTS user_games (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appid INTEGER NOT NULL,
    playtime_forever INTEGER DEFAULT 0,
    playtime_2weeks INTEGER,
    playtime_windows INTEGER,
    playtime_mac INTEGER,
    playtime_linux INTEGER,
    playtime_deck INTEGER,
    rtime_last_played INTEGER,
    has_stats INTEGER DEFAULT 0,
    is_free INTEGER DEFAULT 0,
    is_family INTEGER DEFAULT 0,
    first_seen_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, appid)
  );
  CREATE INDEX IF NOT EXISTS idx_user_games_user ON user_games(user_id);
  CREATE INDEX IF NOT EXISTS idx_user_games_user_hours ON user_games(user_id, playtime_forever DESC);
  CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    total_minutes INTEGER NOT NULL,
    game_count INTEGER NOT NULL,
    achievements_unlocked INTEGER DEFAULT 0,
    library_value_cents INTEGER DEFAULT 0,
    UNIQUE(user_id, date)
  );
  CREATE TABLE IF NOT EXISTS play_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appid INTEGER NOT NULL,
    date TEXT NOT NULL,
    minutes_delta INTEGER NOT NULL,
    UNIQUE(user_id, appid, date)
  );
  CREATE INDEX IF NOT EXISTS idx_play_events_user ON play_events(user_id, date);
  CREATE TABLE IF NOT EXISTS achievements_catalog (
    appid INTEGER NOT NULL,
    apiname TEXT NOT NULL,
    display_name TEXT,
    description TEXT,
    hidden INTEGER DEFAULT 0,
    icon_url TEXT,
    icongray_url TEXT,
    global_percent REAL,
    group_id INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (appid, apiname)
  );
  CREATE TABLE IF NOT EXISTS achievement_groups (
    appid INTEGER NOT NULL,
    group_id INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    dlc_appid INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (appid, group_id)
  );
  CREATE TABLE IF NOT EXISTS achievement_groups_i18n (
    appid INTEGER NOT NULL,
    group_id INTEGER NOT NULL,
    lang TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (appid, group_id, lang)
  );
  CREATE TABLE IF NOT EXISTS achievements_i18n (
    appid INTEGER NOT NULL,
    apiname TEXT NOT NULL,
    lang TEXT NOT NULL,
    display_name TEXT,
    description TEXT,
    PRIMARY KEY (appid, apiname, lang)
  );
  CREATE TABLE IF NOT EXISTS user_achievements (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appid INTEGER NOT NULL,
    apiname TEXT NOT NULL,
    unlocktime INTEGER NOT NULL,
    PRIMARY KEY (user_id, appid, apiname)
  );
  CREATE INDEX IF NOT EXISTS idx_user_ach_user ON user_achievements(user_id);
  CREATE TABLE IF NOT EXISTS game_sync_state (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appid INTEGER NOT NULL,
    synced_at INTEGER NOT NULL,
    total INTEGER DEFAULT 0,
    earned INTEGER DEFAULT 0,
    skipped_reason TEXT,
    PRIMARY KEY (user_id, appid)
  );
  CREATE TABLE IF NOT EXISTS badges (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    badgeid INTEGER NOT NULL,
    level INTEGER DEFAULT 0,
    xp INTEGER DEFAULT 0,
    completion_time INTEGER,
    scarcity INTEGER,
    PRIMARY KEY (user_id, badgeid)
  );
  CREATE TABLE IF NOT EXISTS friends (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_steamid TEXT NOT NULL,
    persona_name TEXT,
    avatar_url TEXT,
    friend_since INTEGER,
    profile_url TEXT,
    persona_state INTEGER,
    game_id TEXT,
    game_name TEXT,
    last_logoff INTEGER,
    visibility INTEGER,
    PRIMARY KEY (user_id, friend_steamid)
  );
  CREATE TABLE IF NOT EXISTS backlog (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appid INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'backlog',
    priority TEXT NOT NULL DEFAULT 'media',
    notes TEXT DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, appid)
  );
  CREATE TABLE IF NOT EXISTS devices (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS desktop_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    appid INTEGER,
    game_name TEXT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    minutes INTEGER,
    source TEXT DEFAULT 'desktop',
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS app_cache (
    key TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS supports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL,
    method TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cloud_sync (
    user_id INTEGER PRIMARY KEY,
    steamid TEXT,
    token TEXT,
    linked_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS collection_entries (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    steam_appid INTEGER,
    igdb_id INTEGER,
    name TEXT NOT NULL,
    cover_url TEXT,
    header_url TEXT,
    icon_url TEXT,
    release_year INTEGER,
    genres TEXT,
    platforms TEXT,
    summary TEXT,
    source_url TEXT,
    external INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'played',
    rating REAL,
    review TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    platform TEXT,
    hours REAL,
    hours_offset REAL,
    completed_date TEXT,
    completed_month_only INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, source, source_id, external)
  );
  CREATE INDEX IF NOT EXISTS idx_collection_user_external ON collection_entries(user_id, external);
  CREATE TABLE IF NOT EXISTS collection_tombstones (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    external INTEGER NOT NULL DEFAULT 1,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, source, source_id, external)
  );
  CREATE TABLE IF NOT EXISTS profile_favorites (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL DEFAULT '[]',
    favorite_key TEXT,
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS goal_tombstones (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sync_id TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, sync_id)
  );
  CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sync_id TEXT,
    title TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    target_count INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_goals_user ON goals(user_id);
  CREATE TABLE IF NOT EXISTS user_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sync_id TEXT,
    name TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_lists_user_sync ON user_lists(user_id, sync_id);
  CREATE INDEX IF NOT EXISTS idx_lists_user_created ON user_lists(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS list_tombstones (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sync_id TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, sync_id)
  );
  CREATE TABLE IF NOT EXISTS playground_goty (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, year)
  );
  CREATE TABLE IF NOT EXISTS playground_favorites (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, year)
  );
  CREATE TABLE IF NOT EXISTS playground_gotys (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, year)
  );
  CREATE TABLE IF NOT EXISTS playground_versus (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    uid TEXT NOT NULL,
    size INTEGER NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    champion TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, uid)
  );
  CREATE INDEX IF NOT EXISTS idx_playground_versus_user ON playground_versus(user_id, updated_at DESC);
  CREATE TABLE IF NOT EXISTS playground_tierlists (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    uid TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, uid)
  );
  CREATE INDEX IF NOT EXISTS idx_playground_tierlists_user ON playground_tierlists(user_id, updated_at DESC);
  CREATE TABLE IF NOT EXISTS playground_ost (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    uid TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 16,
    data TEXT NOT NULL DEFAULT '{}',
    champion TEXT,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, uid)
  );
  CREATE INDEX IF NOT EXISTS idx_playground_ost_user ON playground_ost(user_id, updated_at DESC);
  CREATE TABLE IF NOT EXISTS playground_deletes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind, ref)
  );
  CREATE TABLE IF NOT EXISTS releases_agenda (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL,
    added_at INTEGER NOT NULL DEFAULT 0,
    removed_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, game_id)
  );
  CREATE INDEX IF NOT EXISTS idx_releases_agenda_user ON releases_agenda(user_id, updated_at);
  CREATE INDEX IF NOT EXISTS idx_desktop_sessions_user ON desktop_sessions(user_id, started_at DESC);
  CREATE INDEX IF NOT EXISTS idx_user_ach_user_app ON user_achievements(user_id, appid);
  `);

  // Lightweight migrations for databases created by earlier versions
  {
    const cols = (database.prepare('PRAGMA table_info(users)').all() as any[]).map((r) => r.name);
    if (!cols.includes('supporter')) database.exec('ALTER TABLE users ADD COLUMN supporter INTEGER DEFAULT 0');
    if (!cols.includes('playtime_hidden')) database.exec('ALTER TABLE users ADD COLUMN playtime_hidden INTEGER DEFAULT 0');
    if (!cols.includes('playtime_baseline_pending')) database.exec('ALTER TABLE users ADD COLUMN playtime_baseline_pending INTEGER DEFAULT 0');
    if (!cols.includes('playtime_zero_baseline')) database.exec('ALTER TABLE users ADD COLUMN playtime_zero_baseline INTEGER DEFAULT 0');
    if (!cols.includes('pricing_country')) database.exec('ALTER TABLE users ADD COLUMN pricing_country TEXT');
    if (!cols.includes('pricing_currency')) database.exec('ALTER TABLE users ADD COLUMN pricing_currency TEXT');
    const ugCols = (database.prepare('PRAGMA table_info(user_games)').all() as any[]).map((r) => r.name);
    if (!ugCols.includes('is_free')) database.exec('ALTER TABLE user_games ADD COLUMN is_free INTEGER DEFAULT 0');
    if (!ugCols.includes('is_family')) database.exec('ALTER TABLE user_games ADD COLUMN is_family INTEGER DEFAULT 0');
    const gameCols = (database.prepare('PRAGMA table_info(games)').all() as any[]).map((r) => r.name);
    if (!gameCols.includes('cover_image')) database.exec('ALTER TABLE games ADD COLUMN cover_image TEXT');
    if (!gameCols.includes('card_image')) database.exec('ALTER TABLE games ADD COLUMN card_image TEXT');
    if (!gameCols.includes('hero_image')) database.exec('ALTER TABLE games ADD COLUMN hero_image TEXT');
    if (!gameCols.includes('art_fetched_at')) database.exec('ALTER TABLE games ADD COLUMN art_fetched_at INTEGER');
    if (!gameCols.includes('art_version')) database.exec('ALTER TABLE games ADD COLUMN art_version INTEGER DEFAULT 0');
    if (!gameCols.includes('details_lang')) database.exec('ALTER TABLE games ADD COLUMN details_lang TEXT');
    const friendsCols = (database.prepare('PRAGMA table_info(friends)').all() as any[]).map((r) => r.name);
    if (!friendsCols.includes('profile_url')) database.exec('ALTER TABLE friends ADD COLUMN profile_url TEXT');
    if (!friendsCols.includes('persona_state')) database.exec('ALTER TABLE friends ADD COLUMN persona_state INTEGER');
    if (!friendsCols.includes('game_id')) database.exec('ALTER TABLE friends ADD COLUMN game_id TEXT');
    if (!friendsCols.includes('game_name')) database.exec('ALTER TABLE friends ADD COLUMN game_name TEXT');
    if (!friendsCols.includes('last_logoff')) database.exec('ALTER TABLE friends ADD COLUMN last_logoff INTEGER');
    if (!friendsCols.includes('visibility')) database.exec('ALTER TABLE friends ADD COLUMN visibility INTEGER');
    const colCols = (database.prepare('PRAGMA table_info(collection_entries)').all() as any[]).map((r) => r.name);
    if (!colCols.includes('completed_date')) database.exec('ALTER TABLE collection_entries ADD COLUMN completed_date TEXT');
    if (!colCols.includes('completed_month_only')) {
      database.exec('ALTER TABLE collection_entries ADD COLUMN completed_month_only INTEGER NOT NULL DEFAULT 0');
      // Before 0.16.0 the UI stored month-only dates as day 01 and showed them as month/year.
      database.exec("UPDATE collection_entries SET completed_month_only = 1 WHERE completed_date IS NOT NULL AND completed_date != '' AND substr(completed_date, 9, 2) = '01'");
    }
    // Schema v8: extra hours for owned Steam games with custom hours (custom total = Steam hours + offset),
    // so custom hours keep growing with new Steam playtime instead of staying fixed.
    let addedHoursOffset = false;
    if (!colCols.includes('hours_offset')) {
      database.exec('ALTER TABLE collection_entries ADD COLUMN hours_offset REAL');
      addedHoursOffset = true;
    }
    database.exec('CREATE INDEX IF NOT EXISTS idx_collection_user_completed ON collection_entries(user_id, completed_date)');
    // Schema v4: an external copy of a Steam-owned game (external = 1) can coexist with its
    // personal Steam entry (external = 0). Rebuild the table so the primary key includes external.
    const colSql = String((database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'collection_entries'").get() as any)?.sql || '');
    if (!/PRIMARY KEY\s*\(\s*user_id\s*,\s*source\s*,\s*source_id\s*,\s*external\s*\)/i.test(colSql)) {
      // Rebuilt inside the migration transaction: collection_entries is a child table, so dropping
      // and renaming it does not break any foreign keys.
      database.exec(`
        CREATE TABLE collection_entries_v4 (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source TEXT NOT NULL,
          source_id TEXT NOT NULL,
          steam_appid INTEGER,
          igdb_id INTEGER,
          name TEXT NOT NULL,
          cover_url TEXT,
          header_url TEXT,
          icon_url TEXT,
          release_year INTEGER,
          genres TEXT,
          platforms TEXT,
          summary TEXT,
          source_url TEXT,
          external INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'played',
          rating REAL,
          review TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          platform TEXT,
          hours REAL,
          hours_offset REAL,
          completed_date TEXT,
          completed_month_only INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, source, source_id, external)
        )
      `);
      const cols = 'user_id, source, source_id, steam_appid, igdb_id, name, cover_url, header_url, icon_url, release_year, genres, platforms, summary, source_url, external, status, rating, review, notes, platform, hours, hours_offset, completed_date, completed_month_only, created_at, updated_at';
      database.exec(`INSERT INTO collection_entries_v4 (${cols}) SELECT ${cols} FROM collection_entries`);
      database.exec('DROP TABLE collection_entries');
      database.exec('ALTER TABLE collection_entries_v4 RENAME TO collection_entries');
      database.exec('CREATE INDEX IF NOT EXISTS idx_collection_user_external ON collection_entries(user_id, external)');
      database.exec('CREATE INDEX IF NOT EXISTS idx_collection_user_completed ON collection_entries(user_id, completed_date)');
      console.log('[db] migrated collection_entries to schema v4 (external copies can coexist with owned entries)');
    }
    if (addedHoursOffset) {
      // Existing devices convert legacy fixed custom hours into an offset using their last known Steam
      // playtime, so the displayed total stays the same today and grows with future Steam playtime.
      // Users without any Steam library yet (fresh device) are left untouched; their legacy rows are
      // converted after the first Steam sync (migrateLegacyOwnedCustomHours), when playtime is available.
      const migrated = database.prepare(`UPDATE collection_entries
        SET hours_offset = ROUND(hours - COALESCE((
          SELECT ROUND(playtime_forever / 60.0, 1) FROM user_games ug
          WHERE ug.user_id = collection_entries.user_id AND ug.appid = CAST(collection_entries.source_id AS INTEGER)
        ), 0), 1)
        WHERE source = 'steam' AND external = 0 AND hours IS NOT NULL AND hours_offset IS NULL
          AND EXISTS (SELECT 1 FROM user_games ug2 WHERE ug2.user_id = collection_entries.user_id)`).run();
      if (Number((migrated as any)?.changes || 0) > 0) {
        console.log(`[db] migrated ${Number((migrated as any).changes)} legacy custom-hours row(s) to growing offsets`);
      }
    }
    const achCols = (database.prepare('PRAGMA table_info(achievements_catalog)').all() as any[]).map((r) => r.name);
    if (!achCols.includes('group_id')) database.exec('ALTER TABLE achievements_catalog ADD COLUMN group_id INTEGER NOT NULL DEFAULT 0');
    if (!achCols.includes('archived')) database.exec('ALTER TABLE achievements_catalog ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');

    // Schema v7: goals and recent desktop sessions sync across devices (LWW + goal tombstones).
    {
      const goalCols = (database.prepare('PRAGMA table_info(goals)').all() as any[]).map((r) => r.name);
      if (!goalCols.includes('sync_id')) database.exec('ALTER TABLE goals ADD COLUMN sync_id TEXT');
      database.exec("UPDATE goals SET sync_id = lower(hex(randomblob(16))) WHERE sync_id IS NULL OR sync_id = ''");
      database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_goals_user_sync ON goals(user_id, sync_id)');
      database.exec(`CREATE TABLE IF NOT EXISTS goal_tombstones (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sync_id TEXT NOT NULL,
        deleted_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, sync_id)
      )`);
      const dsCols = (database.prepare('PRAGMA table_info(desktop_sessions)').all() as any[]).map((r) => r.name);
      if (!dsCols.includes('updated_at')) database.exec('ALTER TABLE desktop_sessions ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0');
      database.exec('UPDATE desktop_sessions SET updated_at = COALESCE(ended_at, started_at, 0) WHERE updated_at = 0');
      database.exec('CREATE INDEX IF NOT EXISTS idx_desktop_sessions_user_started ON desktop_sessions(user_id, started_at DESC)');
    }

    // Per-country/store prices in their own table. Old prices (always cc=pe) are preserved for PE/PEN.
    database.exec(`
      INSERT OR IGNORE INTO game_prices (appid, country, currency, price_cents, price_initial_cents, discount_percent, fetched_at)
      SELECT appid, 'PE', COALESCE(price_currency, 'PEN'), price_cents, price_initial_cents,
             COALESCE(discount_percent, 0),
             CASE WHEN is_demo = 1 THEN 1 ELSE COALESCE(details_fetched_at, art_fetched_at, CAST(strftime('%s','now') AS INTEGER)) END
      FROM games WHERE price_cents IS NOT NULL
    `);
    // The Peru store always uses soles; this way old data and the demo do not depend on a network query.
    database.exec(`INSERT OR IGNORE INTO app_cache (key, payload, fetched_at) VALUES ('pricecur:v2:PE', '{"currency":"PEN"}', CAST(strftime('%s','now') AS INTEGER))`);
  }
    // Schema v9: one row per (user, appid, date) in play_events so a day total is the day total (same key the cloud uses).
    // Existing duplicates are consolidated by summing their minutes (totals are unchanged).
    if (prevVersion > 0 && prevVersion < 9) {
      database.exec(`
        UPDATE play_events SET minutes_delta = COALESCE((
          SELECT SUM(p2.minutes_delta) FROM play_events p2
          WHERE p2.user_id = play_events.user_id AND p2.appid = play_events.appid AND p2.date = play_events.date
        ), minutes_delta)
        WHERE id IN (SELECT MIN(id) FROM play_events GROUP BY user_id, appid, date)
      `);
      database.exec('DELETE FROM play_events WHERE id NOT IN (SELECT MIN(id) FROM play_events GROUP BY user_id, appid, date)');
    }
    database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_play_events_user_app_date ON play_events(user_id, appid, date)');
    // Schema v16: hash any legacy plaintext auth_sessions tokens (issue #74). New sessions are stored hashed.
    {
      const sessionRows = database.prepare('SELECT rowid, token FROM auth_sessions').all() as any[];
      const updateSession = database.prepare('UPDATE auth_sessions SET token = ? WHERE rowid = ?');
      for (const row of sessionRows) {
        const token = String(row?.token || '');
        if (!token || token.startsWith('sha256:')) continue;
        updateSession.run(hashSessionToken(token), row.rowid);
      }
    }
    database.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    database.exec('COMMIT');
  } catch (e) {
    try { database.exec('ROLLBACK'); } catch { /* noop */ }
    throw e;
  }
}

export type Row = Record<string, any>;

export function all<T = Row>(sql: string, ...params: any[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}
export function get<T = Row>(sql: string, ...params: any[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}
export function run(sql: string, ...params: any[]) {
  return db.prepare(sql).run(...params);
}
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export const FALLBACK_TZ = TZ;

export function isValidTimeZone(tz: unknown): tz is string {
  const s = String(tz ?? '').trim();
  if (!s || s.length > 64 || !/^[A-Za-z0-9_+\-./]+$/.test(s)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: s }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

let cachedSystemTz: string | null = null;

/** Time zone reported by the operating system, falling back to America/Lima. */
export function systemTimeZone(): string {
  if (cachedSystemTz) return cachedSystemTz;
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* noop */ }
  cachedSystemTz = isValidTimeZone(tz) ? tz : FALLBACK_TZ;
  return cachedSystemTz;
}

/** YYYY-MM-DD for a timestamp/date in an explicit IANA time zone (invalid zones fall back to America/Lima). */
export function dateInTz(tz: string | null | undefined, d: Date = new Date()): string {
  const zone = isValidTimeZone(tz) ? tz : FALLBACK_TZ;
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** YYYY-MM-DD "today" in an explicit IANA time zone. */
export function todayInTz(tz: string | null | undefined, d: Date = new Date()): string {
  return dateInTz(tz, d);
}

/** Calendar year of a unix timestamp (seconds) in an explicit IANA time zone. */
export function yearInTz(tz: string | null | undefined, tsSec: number): number {
  return Number(dateInTz(tz, new Date(Math.max(0, Number(tsSec) || 0) * 1000)).slice(0, 4));
}

const TZ_PREF_KEY = 'ui_tz:v1';

/** Saved time zone preference (null when the user has never chosen one). */
export function timezonePreference(): string | null {
  try {
    const cached = cacheGet(TZ_PREF_KEY, 20 * 365 * 86400);
    if (cached && isValidTimeZone(cached.timezone)) return String(cached.timezone);
  } catch { /* noop */ }
  return null;
}

export function setTimezonePreference(tz: string): boolean {
  if (!isValidTimeZone(tz)) return false;
  cacheSet(TZ_PREF_KEY, { timezone: tz });
  return true;
}

export function clearTimezonePreference(): void {
  try { run('DELETE FROM app_cache WHERE key = ?', TZ_PREF_KEY); } catch { /* noop */ }
}

/** Effective user time zone: saved preference, else the OS zone (default on first launch), else America/Lima. */
export function effectiveTz(): string {
  return timezonePreference() || systemTimeZone() || FALLBACK_TZ;
}

/** YYYY-MM-DD today in the effective user time zone. */
export function todayUser(d: Date = new Date()): string {
  return dateInTz(effectiveTz(), d);
}

/**
 * Legacy name kept for compatibility: now "today" in the effective user time zone (which defaults
 * to the system zone, with America/Lima as fallback).
 */
export function todayLima(d: Date = new Date()): string {
  return todayUser(d);
}

export function cacheGet(key: string, maxAgeSec = 86400): any | null {
  const row = get('SELECT payload, fetched_at FROM app_cache WHERE key = ?', key);
  if (!row) return null;
  if (nowSec() - row.fetched_at > maxAgeSec) return null;
  try { return JSON.parse(row.payload); } catch { return null; }
}
export function cacheSet(key: string, value: any) {
  run(
    'INSERT INTO app_cache (key, payload, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at',
    key, JSON.stringify(value), nowSec()
  );
}

/** Removes old rows from the shared cache so it does not grow forever (keeps user-independent API caches bounded). */
export function pruneAppCache(): number {
  const now = nowSec();
  // Every expiring app_cache prefix must be listed here (persistent keys such as ui_lang or
  // playtimeCursor are intentionally omitted). Kept slightly above the TTL used by cacheGet().
  const rules: [string, number][] = [
    ['cataloggame:%', 30 * 86400],
    ['steamsearch:%', 7 * 86400],
    ['steamfeatured:%', 2 * 86400],
    ['steamapp:%', 30 * 86400],
    ['compare:%', 30 * 86400],
    ['gameart:%', 14 * 86400],
    ['steamreviews:%', 14 * 86400],
    ['chaltarget:%', 14 * 86400],
    ['chalschema:%', 14 * 86400],
    ['challengepct:%', 14 * 86400],
    ['revcache:%', 14 * 86400],
    ['feedcache:%', 7 * 86400],
    ['profilecache:%', 7 * 86400],
    ['revkeys:%', 7 * 86400],
    ['livecache:%', 7 * 86400],
    ['reviewgame:%', 30 * 86400],
    ['revsearch:%', 7 * 86400],
    ['profilebg:%', 30 * 86400],
    ['profilebgTry:%', 2 * 86400],
    ['friendsPresence:%', 7 * 86400],
    ['steamcards:%', 30 * 86400],
    ['paidids:%', 30 * 86400],
    ['achloc:%', 30 * 86400],
    ['achgrp:%', 30 * 86400],
    ['achgrpcanon:%', 365 * 86400],
    ['friendsSync:%', 7 * 86400],
    ['friendsSyncFail:%', 86400],
    ['friendverify:%', 86400],
    ['friendcommon:%', 7 * 86400],
    ['pgshots:%', 8 * 86400],
    ['pgratings:%', 86400],
    ['ostsongs:%', 21 * 86400],
    ['syncmark:%', 90 * 86400],
    ['pricecur:%', 30 * 86400],
    ['pricefail:%', 7 * 86400],
    ['igdbstatus:%', 86400],
  ];
  let removed = 0;
  for (const [pat, maxAge] of rules) {
    try {
      const res: any = run('DELETE FROM app_cache WHERE key LIKE ? AND fetched_at < ?', pat, now - maxAge);
      removed += Number(res?.changes || 0);
    } catch { /* noop */ }
  }
  return removed;
}

export function getUserBySteamId(steamid64: string): Row | undefined {
  return get('SELECT * FROM users WHERE steamid64 = ?', steamid64);
}
export function getUserById(id: number): Row | undefined {
  return get('SELECT * FROM users WHERE id = ?', id);
}
