// Fills user_games.is_free for existing real users (free games/demos that only appear because they were played).
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const raw = fs.readFileSync('.dev.vars', 'utf8');
const key = (raw.match(/STEAM_API_KEY\s*=\s*(\S*)/) || [])[1] || '';
if (!key) { console.error('Missing STEAM_API_KEY in .dev.vars'); process.exit(1); }
const db = new DatabaseSync('apps/api/data/guire.db');
const users = db.prepare('SELECT id, steamid64 FROM users WHERE is_demo = 0').all();
for (const u of users) {
  const get = async (free) => {
    const r = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${key}&steamid=${u.steamid64}&include_appinfo=0&include_played_free_games=${free}`);
    const j = await r.json().catch(() => null);
    return j?.response?.games || null;
  };
  const all = await get(1);
  if (!all) { console.log(`user ${u.id}: private profile or no data, skipping`); continue; }
  const paid = await get(0);
  const paidIds = new Set((paid || all).map((g) => Number(g.appid)));
  const upd = db.prepare('UPDATE user_games SET is_free = ? WHERE user_id = ? AND appid = ?');
  let free = 0, owned = 0;
  db.exec('BEGIN');
  for (const g of all) {
    const f = paidIds.has(Number(g.appid)) ? 0 : 1;
    upd.run(f, u.id, Number(g.appid));
    if (f) free++; else owned++;
  }
  db.exec('COMMIT');
  console.log(`user ${u.id}: API total ${all.length} · owned ${owned} · free played ${free}`);
}
