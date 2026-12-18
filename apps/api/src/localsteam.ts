import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DATA_DIR } from './env.ts';

function regQuery(args: string[]): string | null {
  try {
    return execFileSync('reg', ['query', ...args], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
  } catch {
    return null;
  }
}

export function getSteamPath(): string | null {
  const override = process.env.GUIRE_STEAM_PATH;
  if (override) return override.replace(/\//g, '\\');
  const out = regQuery(['HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
  if (!out) return null;
  const m = out.match(/SteamPath\s+REG_\w+\s+(.+)/);
  return m ? m[1].trim().replace(/\//g, '\\') : null;
}

export type LocalSteamAccount = {
  steamid64: string;
  accountName: string | null;
  personaName: string | null;
  mostRecent: boolean;
  timestamp: number;
  active: boolean;
};

export function getLocalSteamAccounts(): { steamPath: string | null; accounts: LocalSteamAccount[]; activeSteamId: string | null } {
  const steamPath = getSteamPath();
  const accounts: LocalSteamAccount[] = [];
  let file: string | null = null;
  if (steamPath) {
    for (const c of [path.join(steamPath, 'config', 'loginusers.vdf'), path.join(steamPath, 'loginusers.vdf')]) {
      if (fs.existsSync(c)) { file = c; break; }
    }
  }
  if (file) {
    try {
      const txt = fs.readFileSync(file, 'utf8');
      const re = /"(\d{17})"\s*\{([^{}]*)\}/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(txt))) {
        const body = m[2];
        const get = (k: string) => {
          const r = body.match(new RegExp('"' + k + '"\\s+"([^"]*)"'));
          return r ? r[1] : null;
        };
        accounts.push({
          steamid64: m[1],
          accountName: get('AccountName'),
          personaName: get('PersonaName'),
          mostRecent: get('MostRecent') === '1',
          timestamp: Number(get('Timestamp') || 0),
          active: false,
        });
      }
    } catch (e) {
      console.warn('[localsteam] no se pudo leer loginusers.vdf', e);
    }
  }
  let activeAccountId = 0;
  const a = regQuery(['HKCU\\Software\\Valve\\Steam\\ActiveProcess', '/v', 'ActiveUser']);
  if (a) {
    const m = a.match(/ActiveUser\s+REG_\w+\s+(0x[0-9a-fA-F]+|\d+)/);
    if (m) activeAccountId = Number(m[1]);
  }
  const activeSteamId = activeAccountId > 0 ? (76561197960265728n + BigInt(activeAccountId)).toString() : null;
  accounts.sort((x, y) => Number(y.mostRecent) - Number(x.mostRecent) || y.timestamp - x.timestamp);
  for (const ac of accounts) ac.active = ac.steamid64 === activeSteamId;
  return { steamPath, accounts, activeSteamId };
}

export type LocalAppPlaytime = { minutes: number; twoWeeks: number; lastPlayed: number };

/** Parser mínimo de Valve VDF (pares clave/valor y bloques entre llaves). */
function parseVdf(text: string): Record<string, any> | null {
  let i = 0;
  const n = text.length;
  const skip = () => {
    for (;;) {
      while (i < n && /\s/.test(text[i])) i++;
      if (text[i] === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      break;
    }
  };
  const readToken = (): string => {
    skip();
    if (text[i] === '"') {
      i++;
      let out = '';
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) {
          const c = text[i + 1];
          out += c === 'n' ? '\n' : c === 't' ? '\t' : c;
          i += 2;
        } else out += text[i++];
      }
      if (text[i] !== '"') throw new Error('comilla sin cerrar');
      i++;
      return out;
    }
    const start = i;
    while (i < n && !/[\s{}]/.test(text[i])) i++;
    if (i === start) throw new Error('token vacío');
    return text.slice(start, i);
  };
  const readBlock = (depth: number): Record<string, any> => {
    if (depth > 64) throw new Error('demasiada profundidad');
    const obj: Record<string, any> = Object.create(null);
    skip();
    if (text[i] !== '{') throw new Error('se esperaba {');
    i++;
    for (;;) {
      skip();
      if (i >= n) throw new Error('fin inesperado');
      if (text[i] === '}') { i++; return obj; }
      const key = readToken();
      skip();
      if (text[i] === '{') obj[key] = readBlock(depth + 1);
      else obj[key] = readToken();
    }
  };
  try {
    skip();
    const rootKey = readToken();
    return { [rootKey]: readBlock(0) };
  } catch (e) {
    console.warn('[localsteam] no se pudo interpretar el VDF', e);
    return null;
  }
}

function findSteamNode(node: any, depth = 0): any | null {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (node.Software?.Valve?.Steam && typeof node.Software.Valve.Steam === 'object') return node.Software.Valve.Steam;
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') {
      const hit = findSteamNode(v, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

function findKeyNode(node: any, key: string, depth = 0): any | null {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (node[key] && typeof node[key] === 'object') return node[key];
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') {
      const hit = findKeyNode(v, key, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export type LocalFamilyMember = { steamid64: string; personaName: string | null };
export type LocalFamilyGroup = { groupId: string | null; name: string | null; members: LocalFamilyMember[] };
export type LocalSteamContext = {
  playtime: Map<number, LocalAppPlaytime> | null;
  family: LocalFamilyGroup | null;
  /** true si localconfig.vdf se leyó e interpretó correctamente (aunque no haya grupo familiar). */
  configOk: boolean;
};

/**
 * Lee una sola vez el localconfig.vdf de la cuenta: horas locales por appid y miembros del grupo
 * familiar de Steam (Steam Families guarda aquí el grupo y sus accountid).
 */
export function getLocalSteamContext(steamid64: string): LocalSteamContext {
  const empty: LocalSteamContext = { playtime: null, family: null, configOk: false };
  try {
    if (!/^\d{17}$/.test(steamid64)) return empty;
    const steamPath = getSteamPath();
    if (!steamPath) return empty;
    const accountId = (BigInt(steamid64) - 76561197960265728n).toString();
    const file = path.join(steamPath, 'userdata', accountId, 'config', 'localconfig.vdf');
    if (!fs.existsSync(file)) return empty;
    const root = parseVdf(fs.readFileSync(file, 'utf8'));
    if (!root) return empty;
    const steam = findSteamNode(root);
    if (!steam) return empty;

    let playtime: Map<number, LocalAppPlaytime> | null = null;
    const apps = steam.apps;
    if (apps && typeof apps === 'object') {
      playtime = new Map<number, LocalAppPlaytime>();
      for (const [key, raw] of Object.entries(apps)) {
        if (!/^\d+$/.test(key) || !raw || typeof raw !== 'object') continue;
        const appid = Number(key);
        if (!Number.isFinite(appid) || appid <= 0) continue;
        const node = raw as Record<string, any>;
        const minutes = Math.max(0, Math.trunc(Number(node.Playtime || 0))) || 0;
        const twoWeeks = Math.max(0, Math.trunc(Number(node.Playtime2wks || 0))) || 0;
        const lastPlayed = Math.max(0, Math.trunc(Number(node.LastPlayed || 0))) || 0;
        if (minutes > 0 || twoWeeks > 0 || lastPlayed > 0) playtime.set(appid, { minutes, twoWeeks, lastPlayed });
      }
    }

    let family: LocalFamilyGroup | null = null;
    // En el localconfig actual Steam guarda FamilyGroup en la raíz de UserLocalConfigStore
    // (junto a Software), no dentro de Software\Valve\Steam; se busca en todo el árbol.
    const fg = steam.FamilyGroup || findKeyNode(root, 'FamilyGroup');
    if (fg && typeof fg === 'object') {
      const members: LocalFamilyMember[] = [];
      const rawMembers = fg.members && typeof fg.members === 'object' ? fg.members : {};
      for (const raw of Object.values(rawMembers)) {
        const acct = String((raw as any)?.accountid || '');
        if (!/^\d+$/.test(acct)) continue;
        const sid = (76561197960265728n + BigInt(acct)).toString();
        if (!/^\d{17}$/.test(sid)) continue;
        members.push({ steamid64: sid, personaName: (raw as any)?.name ? String((raw as any).name) : null });
      }
      if (members.length) {
        family = {
          groupId: fg.groupid != null ? String(fg.groupid) : null,
          name: fg.name != null ? String(fg.name) : null,
          members,
        };
      }
    }
    return { playtime, family, configOk: true };
  } catch (e) {
    console.warn('[localsteam] no se pudo leer la configuración local de Steam', e);
    return empty;
  }
}

/**
 * Horas que el cliente de Steam guarda en este PC para la cuenta indicada (minutos por appid).
 * Se usa como respaldo cuando la API devuelve playtime_forever = 0 (horas privadas) y también
 * para las horas del usuario actual en juegos compartidos por el grupo familiar.
 */
export function getLocalPlaytime(steamid64: string): Map<number, LocalAppPlaytime> | null {
  return getLocalSteamContext(steamid64).playtime;
}

/**
 * Juego en ejecución. En la app instalada lo publica el proceso Rust cada 5 s en now-playing.json
 * (lectura instantánea); en desarrollo o si el archivo falta, se consulta el registro de Steam.
 */
export function getRunningGame(): { appid: number; name: string } | null {
  try {
    const fp = path.join(DATA_DIR, 'now-playing.json');
    const st = fs.statSync(fp);
    if ((Date.now() - st.mtimeMs) / 1000 <= 30) {
      const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const age = Date.now() / 1000 - Number(j?.at || 0);
      if (age >= 0 && age <= 30) {
        if (!j?.game) return null;
        const appid = Number(j.game.appid);
        if (Number.isInteger(appid) && appid > 0) {
          return { appid, name: String(j.game.name || `App ${appid}`) };
        }
      }
    }
  } catch { /* sin archivo del motor: usar el registro */ }
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam\\Apps', '/s', '/v', 'Running'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    const lines = out.split(/\r?\n/);
    let currentKey = '';
    for (const line of lines) {
      const km = line.match(/HKEY_CURRENT_USER\\(.+)$/);
      if (km) { currentKey = km[1]; continue; }
      const vm = line.match(/Running\s+REG_\w+\s+(0x[0-9a-fA-F]+|\d+)/);
      if (vm && Number(vm[1]) === 1) {
        const am = currentKey.match(/Apps\\([^\\]+)$/);
        if (am) {
          const appid = Number(am[1]);
          if (appid > 0) return { appid, name: getGameName(appid) || `App ${appid}` };
        }
      }
    }
  } catch { /* sin juegos */ }
  return null;
}

function getGameName(appid: number): string | null {
  const steamPath = getSteamPath();
  if (!steamPath) return null;
  const manifests = [path.join(steamPath, 'steamapps', `appmanifest_${appid}.acf`)];
  try {
    const libsFile = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(libsFile)) {
      const txt = fs.readFileSync(libsFile, 'utf8');
      const re = /"path"\s+"([^"]+)"/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(txt))) manifests.push(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps', `appmanifest_${appid}.acf`));
    }
  } catch { /* noop */ }
  for (const f of manifests) {
    if (fs.existsSync(f)) {
      try {
        const txt = fs.readFileSync(f, 'utf8');
        const m = txt.match(/"name"\s+"([^"]+)"/);
        if (m) return m[1];
      } catch { /* noop */ }
    }
  }
  return null;
}
