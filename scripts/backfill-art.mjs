// Fills in header and hero background (store appdetails) for real games that don't have
// the classic library_600x900.jpg cover (new games with hashed assets, e.g. You Know The Drill).
// Usage: node scripts/backfill-art.mjs   (safe to re-run; skips games that already have header and hero)
import { DatabaseSync } from 'node:sqlite';
import '../apps/api/src/db.ts';
import { ensureGameArt } from '../apps/api/src/art.ts';

const db = new DatabaseSync('apps/api/data/guire.db');
const users = db.prepare('SELECT id FROM users WHERE is_demo = 0').all();
const base = 'https://cdn.cloudflare.steamstatic.com/steam/apps';
async function hasCover(id) {
  try {
    const r = await fetch(`${base}/${id}/library_600x900.jpg`, { headers: { Range: 'bytes=0-1023' }, signal: AbortSignal.timeout(12000) });
    await r.arrayBuffer().catch(() => {});
    return r.status === 200 || r.status === 206;
  } catch { return true; } // on network error, don't spend a store query
}
const map = new Map();
for (const u of users) {
  for (const r of db.prepare('SELECT g.appid, g.name FROM user_games ug JOIN games g ON g.appid = ug.appid WHERE ug.user_id = ? AND g.appid < 900000000').all(u.id)) {
    map.set(Number(r.appid), r);
  }
}
const ids = [...map.keys()];
let idx = 0;
const missing = [];
await Promise.all(Array.from({ length: 10 }, async () => {
  while (true) {
    const i = idx++;
    if (i >= ids.length) return;
    if (!(await hasCover(ids[i]))) missing.push(ids[i]);
  }
}));
console.log(`Real games without classic cover: ${missing.length} of ${ids.length}`);
if (!missing.length) process.exit(0);
const t0 = Date.now();
await ensureGameArt(missing);
let ok = 0, withHeader = 0, withHero = 0;
for (const id of missing) {
  const g = db.prepare('SELECT name, header_image, hero_image FROM games WHERE appid = ?').get(id);
  if (g.header_image || g.hero_image) ok++;
  if (g.header_image) withHeader++;
  if (g.hero_image) withHero++;
}
console.log(`Art updated in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${ok}/${missing.length} with art · header ${withHeader} · hero ${withHero}`);
const still = missing.map((id) => db.prepare('SELECT name, header_image, hero_image FROM games WHERE appid = ?').get(id)).filter((g) => !g.header_image && !g.hero_image).map((g) => g.name);
console.log('No header or hero:', still.length ? still.join(' | ') : '(none)');
