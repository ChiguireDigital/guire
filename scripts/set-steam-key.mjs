// Sets STEAM_API_KEY in Güire Cloud (Worker) without exposing it in the app or the repo.
// Usage: GUIRE_CLOUD_URL=https://guire-cloud.chiguiredigital.workers.dev GUIRE_SETUP_TOKEN=<bootstrap> node scripts/set-steam-key.mjs
import fs from 'node:fs';
import path from 'node:path';

const cloudUrl = (process.env.GUIRE_CLOUD_URL || '').replace(/\/$/, '');
const setupToken = process.env.GUIRE_SETUP_TOKEN || '';
if (!cloudUrl || !setupToken) {
  console.error('Missing GUIRE_CLOUD_URL or GUIRE_SETUP_TOKEN');
  process.exit(1);
}
const envPath = process.env.GUIRE_ENV_FILE || path.resolve('.dev.vars');
const vars = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) vars[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const key = process.env.STEAM_API_KEY || vars.STEAM_API_KEY || '';
if (!key) { console.error('STEAM_API_KEY not found in .dev.vars or the environment'); process.exit(1); }

const res = await fetch(cloudUrl + '/admin/set-key', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${setupToken}` },
  body: JSON.stringify({ steam_api_key: key }),
});
const txt = await res.text();
console.log('set-steam-key:', res.status, txt.replace(key, '[hidden]'));
process.exit(res.ok ? 0 : 1);
