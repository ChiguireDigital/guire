// Forces a full sync of a real user (repairs achievement catalog, rarities, platinums and snapshot).
// Usage: node scripts/resync-user.mjs <userId>   (with the server stopped or running; don't use the web app while it runs)
import { startSync } from '../apps/api/src/sync.ts';
import { get } from '../apps/api/src/db.ts';

const userId = Number(process.argv[2] || 0);
if (!userId) { console.log('Usage: node scripts/resync-user.mjs <userId>'); process.exit(1); }
const ok = startSync(userId);
console.log('sync started:', ok);
const t0 = Date.now();
const timer = setInterval(() => {
  const u = get('SELECT sync_status, sync_progress, sync_message, sync_error FROM users WHERE id = ?', userId);
  console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, u.sync_status, (u.sync_progress || 0) + '%', u.sync_message || '', u.sync_error || '');
  if (u.sync_status !== 'running') {
    clearInterval(timer);
    process.exit(u.sync_status === 'done' ? 0 : 1);
  }
}, 5000);
