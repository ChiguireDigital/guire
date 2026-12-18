// Repara URLs de iconos de logros duplicadas por el sync antiguo:
// https://steamcdn-a.akamaihd.net/.../apps/<id>/https://steamcdn-a.akamaihd.net/.../apps/<id>/<hash>.jpg
// → https://media.steampowered.com/steamcommunity/public/images/apps/<id>/<hash>.jpg
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('apps/api/data/guire.db');
const rows = db.prepare("SELECT appid, apiname, icon_url, icongray_url FROM achievements_catalog WHERE icon_url LIKE '%/http%' OR icongray_url LIKE '%/http%'").all();
function fix(url, appid) {
  if (!url) return url;
  const m = String(url).match(/\/apps\/(\d+)\/(https?:\/\/\S+)$/);
  if (!m) return url;
  const tail = m[2].replace(/^https?:\/\/[^/]+\/steamcommunity\/public\/images\/apps\/\d+\//, '');
  return `https://media.steampowered.com/steamcommunity/public/images/apps/${m[1]}/${tail}`;
}
let fixed = 0;
const up = db.prepare('UPDATE achievements_catalog SET icon_url = ?, icongray_url = ? WHERE appid = ? AND apiname = ?');
db.exec('BEGIN');
try {
  for (const r of rows) {
    const ni = fix(r.icon_url, r.appid), ng = fix(r.icongray_url, r.appid);
    if (ni !== r.icon_url || ng !== r.icongray_url) { up.run(ni, ng, r.appid, r.apiname); fixed++; }
  }
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); throw e; }
const left = db.prepare("SELECT COUNT(*) c FROM achievements_catalog WHERE icon_url LIKE '%/http%' OR icongray_url LIKE '%/http%'").get().c;
console.log('Iconos reparados:', fixed, '| URLs duplicadas restantes:', left);
console.log('Muestra:', JSON.stringify(db.prepare("SELECT icon_url FROM achievements_catalog WHERE appid = 1808500 LIMIT 1").get()));
