// Rellena cabecera y fondo hero (appdetails de la tienda) para los juegos reales que no tienen
// la portada clásica library_600x900.jpg (juegos nuevos con assets hasheados, p. ej. You Know The Drill).
// Uso: node scripts/backfill-art.mjs   (se puede repetir; omite juegos que ya tengan cabecera y hero)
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
  } catch { return true; } // ante error de red, no gastar una consulta a la tienda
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
console.log(`Juegos reales sin portada clásica: ${missing.length} de ${ids.length}`);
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
console.log(`Arte actualizado en ${((Date.now() - t0) / 1000).toFixed(1)} s: ${ok}/${missing.length} con arte · cabecera ${withHeader} · hero ${withHero}`);
const still = missing.map((id) => db.prepare('SELECT name, header_image, hero_image FROM games WHERE appid = ?').get(id)).filter((g) => !g.header_image && !g.hero_image).map((g) => g.name);
console.log('Sin cabecera ni hero:', still.length ? still.join(' | ') : '(ninguno)');
