// Fuerza un sync completo de un usuario real (repara catálogo de logros, rarezas, platinos y snapshot).
// Uso: node scripts/resync-user.mjs <userId>   (con el servidor detenido o encendido; no uses la web mientras corre)
import { startSync } from '../apps/api/src/sync.ts';
import { get } from '../apps/api/src/db.ts';

const userId = Number(process.argv[2] || 0);
if (!userId) { console.log('Uso: node scripts/resync-user.mjs <userId>'); process.exit(1); }
const ok = startSync(userId);
console.log('sync lanzado:', ok);
const t0 = Date.now();
const timer = setInterval(() => {
  const u = get('SELECT sync_status, sync_progress, sync_message, sync_error FROM users WHERE id = ?', userId);
  console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, u.sync_status, (u.sync_progress || 0) + '%', u.sync_message || '', u.sync_error || '');
  if (u.sync_status !== 'running') {
    clearInterval(timer);
    process.exit(u.sync_status === 'done' ? 0 : 1);
  }
}, 5000);
