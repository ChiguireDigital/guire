#!/usr/bin/env node
// Applies cloudflare/migrations/*.sql in order to a local SQLite file and records them in
// schema_migrations. Idempotent: already-applied versions are skipped, and an ALTER TABLE ADD COLUMN
// that fails with "duplicate column name" (databases like production where the column was added
// manually before migrations existed) is treated as already applied.
//
// Usage:
//   node cloudflare/migrate.mjs <path-to.sqlite> [--dir cloudflare/migrations]
//   node cloudflare/migrate.mjs <path-to.sqlite> --status
//   node cloudflare/migrate.mjs <path-to.sqlite> --print-pending
//
// For Cloudflare D1, apply the pending files with:
//   npx wrangler d1 execute guire-sync --remote --file cloudflare/migrations/<file>.sql
// (see cloudflare/README.md; production already has tokens.expires_at, so 0002 is a no-op there).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export function listMigrations(dir = DEFAULT_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort()
    .map((name) => ({ version: name.replace(/\.sql$/, ''), name, file: path.join(dir, name) }));
}

function ensureTrackingTable(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
}

export function appliedVersions(db) {
  ensureTrackingTable(db);
  return new Set(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((r) => String(r.version)));
}

/**
 * Applies pending migrations to an open DatabaseSync. Returns { applied, skipped, alreadyApplied }.
 * Each migration runs in its own transaction; a failure rolls that migration back completely.
 */
export function applyMigrations(db, dir = DEFAULT_DIR) {
  const migrations = listMigrations(dir);
  const done = appliedVersions(db);
  const applied = [];
  const skipped = [];
  for (const m of migrations) {
    if (done.has(m.version)) continue;
    const sql = fs.readFileSync(m.file, 'utf8');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, Math.floor(Date.now() / 1000));
      db.exec('COMMIT');
      applied.push(m.version);
    } catch (e) {
      const msg = String(e?.message || e);
      try { db.exec('ROLLBACK'); } catch { /* noop */ }
      const statements = sql.replace(/--[^\n]*/g, '').split(';').map((s) => s.trim()).filter(Boolean);
      const singleAddColumn = statements.length === 1 && /^ALTER\s+TABLE\s+\w+\s+ADD\s+COLUMN\s+\w+/i.test(statements[0]);
      if (/duplicate column name/i.test(msg) && singleAddColumn) {
        // Column already exists (for example tokens.expires_at added manually in production).
        db.exec('BEGIN IMMEDIATE');
        db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, Math.floor(Date.now() / 1000));
        db.exec('COMMIT');
        skipped.push(m.version);
      } else {
        throw new Error(`Migration ${m.name} failed: ${msg}`);
      }
    }
  }
  return { applied, skipped, alreadyApplied: [...done] };
}

function main(argv) {
  const args = argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const dirIdx = args.indexOf('--dir');
  const dir = dirIdx >= 0 && args[dirIdx + 1] ? path.resolve(args[dirIdx + 1]) : DEFAULT_DIR;
  const positional = args.filter((a, i) => !a.startsWith('--') && !(dirIdx >= 0 && i === dirIdx + 1));
  const dbPath = positional[0];
  if (!dbPath) {
    console.error('Usage: node cloudflare/migrate.mjs <path-to.sqlite> [--dir <migrations>] [--status|--print-pending]');
    process.exit(2);
  }
  const migrations = listMigrations(dir);
  if (flags.has('--print-pending')) {
    const db = new DatabaseSync(dbPath);
    try {
      const done = appliedVersions(db);
      const pending = migrations.filter((m) => !done.has(m.version));
      if (!pending.length) { console.log('No pending migrations.'); return; }
      for (const m of pending) {
        console.log(`-- ${m.name}`);
        console.log(fs.readFileSync(m.file, 'utf8').trim());
        console.log('');
      }
    } finally { db.close(); }
    return;
  }
  const db = new DatabaseSync(dbPath);
  try {
    if (flags.has('--status')) {
      const done = appliedVersions(db);
      for (const m of migrations) console.log(`${done.has(m.version) ? 'applied' : 'pending'} ${m.name}`);
      return;
    }
    const res = applyMigrations(db, dir);
    if (res.applied.length) console.log(`Applied: ${res.applied.join(', ')}`);
    if (res.skipped.length) console.log(`Already present (duplicate column skipped): ${res.skipped.join(', ')}`);
    if (!res.applied.length && !res.skipped.length) console.log('Database is up to date.');
  } finally { db.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv); } catch (e) { console.error(String(e?.message || e)); process.exit(1); }
}
