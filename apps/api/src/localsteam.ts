import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DATA_DIR } from './env.ts';
import { cacheGet, cacheSet } from './db.ts';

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
          personaName: get('PersonaName'),
          mostRecent: get('MostRecent') === '1',
          timestamp: Number(get('Timestamp') || 0),
          active: false,
        });
      }
    } catch (e) {
      console.warn('[localsteam] could not read loginusers.vdf', e);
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

/** Minimal Valve VDF parser (key/value pairs and brace-delimited blocks). */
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
      if (text[i] !== '"') throw new Error('unterminated quote');
      i++;
      return out;
    }
    const start = i;
    while (i < n && !/[\s{}]/.test(text[i])) i++;
    if (i === start) throw new Error('empty token');
    return text.slice(start, i);
  };
  const readBlock = (depth: number): Record<string, any> => {
    if (depth > 64) throw new Error('maximum depth exceeded');
    const obj: Record<string, any> = Object.create(null);
    skip();
    if (text[i] !== '{') throw new Error('expected {');
    i++;
    for (;;) {
      skip();
      if (i >= n) throw new Error('unexpected end');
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
    console.warn('[localsteam] could not parse the VDF', e);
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
  /** true if localconfig.vdf was read and parsed correctly (even if there is no family group). */
  configOk: boolean;
};

/**
 * Reads the account's localconfig.vdf once: local hours per appid and Steam family group
 * members (Steam Families stores the group and its accountids here).
 */
let localCtxCache: { file: string; mtimeMs: number; size: number; at: number; ctx: LocalSteamContext } | null = null;

export function getLocalSteamContext(steamid64: string): LocalSteamContext {
  const empty: LocalSteamContext = { playtime: null, family: null, configOk: false };
  try {
    if (!/^\d{17}$/.test(steamid64)) return empty;
    const steamPath = getSteamPath();
    if (!steamPath) return empty;
    const accountId = (BigInt(steamid64) - 76561197960265728n).toString();
    const file = path.join(steamPath, 'userdata', accountId, 'config', 'localconfig.vdf');
    if (!fs.existsSync(file)) return empty;
    let stat: fs.Stats | null = null;
    try { stat = fs.statSync(file); } catch { /* noop */ }
    if (stat && localCtxCache && localCtxCache.file === file && localCtxCache.mtimeMs === Math.floor(stat.mtimeMs)
      && localCtxCache.size === stat.size && Date.now() - localCtxCache.at < 120000) {
      return localCtxCache.ctx;
    }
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
    // In the current localconfig Steam stores FamilyGroup at the root of UserLocalConfigStore
    // (next to Software), not inside Software\Valve\Steam; it is searched across the whole tree.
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
    const ctx: LocalSteamContext = { playtime, family, configOk: true };
    if (stat) localCtxCache = { file, mtimeMs: Math.floor(stat.mtimeMs), size: stat.size, at: Date.now(), ctx };
    return ctx;
  } catch (e) {
    console.warn('[localsteam] could not read the local Steam configuration', e);
    return empty;
  }
}

/**
 * Hours that the Steam client stores on this PC for the given account (minutes per appid).
 * Used as a fallback when the API returns playtime_forever = 0 (private hours) and also
 * for the current user's hours in games shared by the family group.
 */
export function getLocalPlaytime(steamid64: string): Map<number, LocalAppPlaytime> | null {
  return getLocalSteamContext(steamid64).playtime;
}

/**
 * Running game. In the installed app the Rust process publishes it every 5 s in now-playing.json
 * (instant read); in development or if the file is missing, the Steam registry is queried.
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
  } catch { /* no engine file: use the registry */ }
  try {
    // Steam resets RunningAppID to 0 when the game exits; Apps\<id>\Running can stay stale after a crash.
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID'], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    const m = out.match(/RunningAppID\s+REG_\w+\s+(0x[0-9a-fA-F]+|\d+)/);
    if (m) {
      const appid = Number(m[1]);
      if (!Number.isFinite(appid) || appid <= 0) return null;
      if (isSteamAppBusy(appid)) return null; // downloading/updating: Steam can report it as RunningAppID
      return { appid, name: getGameName(appid) || `App ${appid}` };
    }
  } catch { /* fall back to Apps\<id>\Running scan */ }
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
          const name = appid > 0 ? getGameName(appid) : null;
          if (appid > 0 && name && !isSteamAppBusy(appid)) return { appid, name };
        }
      }
    }
  } catch { /* no games */ }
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
  try {
    const out = execFileSync('reg', ['query', `HKCU\\Software\\Valve\\Steam\\Apps\\${appid}`, '/v', 'Name'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const m = out.match(/Name\s+REG_\w+\s+(.+)/);
    if (m && m[1].trim()) return m[1].trim();
  } catch { /* noop */ }
  return null;
}

/** Steam helper apps that are reported as RunningAppID while a real game runs in another launcher. */
export const LAUNCHER_HELPER_APP_IDS = new Set<number>([1182480]); // EALink (EA app helper)

export function isLauncherHelperApp(appid: any, name?: any): boolean {
  const id = Math.trunc(Number(appid) || 0);
  if (LAUNCHER_HELPER_APP_IDS.has(id)) return true;
  return String(name || '').trim().toLowerCase() === 'ealink';
}

export type SteamInstalledGame = {
  appid: number;
  name: string;
  installDir: string;
  lastPlayed: number;
  lastOwner: string;
  stateFlags: number;
  bytesDownloaded: number;
  bytesToDownload: number;
  lastUpdated: number;
  /** Fully installed and idle: not downloading, updating, paused, queued or being verified. */
  idle: boolean;
};

/** appmanifest StateFlags bits that mean Steam is busy with the app (update/download/uninstall/backup). */
const STEAM_BUSY_FLAGS = 2 | 8 | 16 | 32 | 128 | 256 | 512 | 1024 | 2048 | 4096;

export function steamManifestIdle(stateFlags: number, bytesDownloaded: number, bytesToDownload: number): boolean {
  if ((stateFlags & 4) === 0) return false; // not fully installed
  if ((stateFlags & STEAM_BUSY_FLAGS) !== 0) return false;
  if (bytesToDownload > 0 && bytesDownloaded < bytesToDownload) return false;
  return true;
}

/**
 * Steam apps known to this account's local client that may be invisible to the public Web API:
 * games marked private in Steam, or family-shared games from members with private game details.
 * Uses account-specific sources only: localconfig playtime, recent librarycache entries (≤45 days)
 * and installed manifests whose LastOwner is this account.
 */
export function getLocalOnlySteamApps(steamid64: string): Map<number, { appid: number; name: string | null }> {
  const out = new Map<number, { appid: number; name: string | null }>();
  try {
    if (!/^\d{17}$/.test(steamid64)) return out;
    const sp = getSteamPath();
    if (!sp) return out;
    const add = (id: number, name?: string | null) => {
      if (!Number.isInteger(id) || id <= 0 || id >= 900000000) return;
      const prev = out.get(id);
      if (!prev) out.set(id, { appid: id, name: name || null });
      else if (!prev.name && name) prev.name = name;
    };
    const ctx = getLocalSteamContext(steamid64);
    if (ctx.playtime) for (const id of ctx.playtime.keys()) add(id, null);
    // Installed manifests are PC-wide: only take the ones last owned/installed by this account.
    // Skip Steam runtimes/tools that ship with the client (redistributables, Linux runtimes, Proton…).
    const NON_GAME_APPIDS = new Set([228980, 1070560, 1391110, 1628350, 2180100, 1826330, 250820, 1493710]);
    const NON_GAME_NAME_RE = /redistributables|steam linux runtime|steamvr|steamworks|proton |dedicated server|benchmark tool/i;
    for (const g of getSteamInstallState().values()) {
      if (g.lastOwner !== steamid64) continue;
      if (NON_GAME_APPIDS.has(g.appid) || NON_GAME_NAME_RE.test(g.name)) continue;
      add(g.appid, g.name);
    }
    const accountId = (BigInt(steamid64) - 76561197960265728n).toString();
    const cacheDir = path.join(sp, 'userdata', accountId, 'config', 'librarycache');
    try {
      const now = Date.now();
      for (const file of fs.readdirSync(cacheDir)) {
        const m = /^(\d+)\.json$/.exec(file);
        if (!m) continue;
        try {
          const st = fs.statSync(path.join(cacheDir, file));
          if (now - st.mtimeMs > 45 * 86400 * 1000) continue;
        } catch { continue; }
        add(Number(m[1]), null);
      }
    } catch { /* no library cache */ }
  } catch (e) {
    console.warn('[localsteam] local library supplement failed', e);
  }
  return out;
}

/**
 * Installed Steam games from every library's appmanifest files. Used for low-frequency
 * maintenance (repairing historical sessions recorded under a launcher helper like EALink) and to
 * tell real play sessions apart from Steam's download/update/install activity.
 */
export function getInstalledSteamGames(): SteamInstalledGame[] {
  const out: SteamInstalledGame[] = [];
  try {
    const sp = getSteamPath();
    if (!sp) return out;
    const roots = [sp];
    const libsFile = path.join(sp, 'steamapps', 'libraryfolders.vdf');
    if (fs.existsSync(libsFile)) {
      const txt = fs.readFileSync(libsFile, 'utf8');
      const re = /"path"\s+"([^"]+)"/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(txt))) {
        const p = m[1].replace(/\\\\/g, '\\');
        if (!roots.includes(p)) roots.push(p);
      }
    }
    for (const root of roots) {
      const steamapps = path.join(root, 'steamapps');
      let entries: fs.Dirent[];
      try { entries = fs.readdirSync(steamapps, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        if (!entry.isFile() || !/^appmanifest_\d+\.acf$/.test(entry.name)) continue;
        const appid = Number(entry.name.slice('appmanifest_'.length, -'.acf'.length)) || 0;
        if (!Number.isInteger(appid) || appid <= 0) continue;
        let txt = '';
        try { txt = fs.readFileSync(path.join(steamapps, entry.name), 'utf8'); } catch { continue; }
        const name = (txt.match(/"name"\s+"([^"]+)"/) || [])[1] || '';
        const installDir = (txt.match(/"installdir"\s+"([^"]+)"/) || [])[1] || '';
        const lastPlayed = Number((txt.match(/"LastPlayed"\s+"(\d+)"/) || [])[1] || 0) || 0;
        const lastOwner = (txt.match(/"LastOwner"\s+"(\d+)"/) || [])[1] || '';
        if (!name || !installDir) continue;
        const stateFlags = Number((txt.match(/"StateFlags"\s+"(\d+)"/) || [])[1] || 0) || 0;
        const bytesDownloaded = Number((txt.match(/"BytesDownloaded"\s+"(\d+)"/) || [])[1] || 0) || 0;
        const bytesToDownload = Number((txt.match(/"BytesToDownload"\s+"(\d+)"/) || [])[1] || 0) || 0;
        const lastUpdated = Number((txt.match(/"LastUpdated"\s+"(\d+)"/) || [])[1] || 0) || 0;
        out.push({
          appid, name, installDir: installDir.trim(), lastPlayed, lastOwner,
          stateFlags, bytesDownloaded, bytesToDownload, lastUpdated,
          idle: steamManifestIdle(stateFlags, bytesDownloaded, bytesToDownload),
        });
      }
    }
  } catch (e) {
    console.warn('[localsteam] could not scan installed Steam games', e);
  }
  return out;
}

let installStateCache: { at: number; map: Map<number, SteamInstalledGame> } | null = null;

/** Installed-state per appid (cached 3 s: read by the 2.5 s session tracker and syncs). */
export function getSteamInstallState(): Map<number, SteamInstalledGame> {
  if (installStateCache && Date.now() - installStateCache.at < 3000) return installStateCache.map;
  const map = new Map<number, SteamInstalledGame>();
  for (const g of getInstalledSteamGames()) {
    const prev = map.get(g.appid);
    // Duplicated manifests across libraries: a busy copy wins (never treat a download as idle).
    if (!prev || (!g.idle && prev.idle)) map.set(g.appid, g);
  }
  installStateCache = { at: Date.now(), map };
  return map;
}

/** True when Steam is downloading, updating, verifying or paused on this app right now. */
export function isSteamAppBusy(appid: number): boolean {
  const info = getSteamInstallState().get(Number(appid));
  return !!info && !info.idle;
}

/**
 * Remembers the period in which Steam reported an app as "running" while its manifest was busy
 * (downloading / updating / paused). Keeps the first and last observation so timestamps stamped by
 * Steam during that window can be ignored even after the download finishes.
 */
export function markBusyRun(appid: number, atSec = Math.floor(Date.now() / 1000)): void {
  const id = Number(appid);
  if (!Number.isInteger(id) || id <= 0) return;
  try {
    const prev = cacheGet(`busyRun:v1:${id}`, 14 * 86400);
    const first = Number(prev?.at || 0);
    const last = Number(prev?.last || first || 0);
    if (!first || atSec - first > 14 * 86400) { cacheSet(`busyRun:v1:${id}`, { at: atSec, last: atSec }); return; }
    if (atSec - last > 300) cacheSet(`busyRun:v1:${id}`, { at: first, last: atSec });
  } catch { /* best effort */ }
}

/**
 * True when a last-played timestamp looks like Steam download/install/update noise instead of a
 * real play session. Steam bumps LastPlayed/rtime_last_played while downloading, updating or
 * running first-time setup applets, which used to show unopened games as "Último jugado".
 * Real plays are timestamped from localconfig/Steam API, so everything else is accepted.
 */
export function isSuspiciousLastPlayed(appid: number, rtime: number, playtimeMinutes: number): boolean {
  const rt = Number(rtime || 0);
  if (!rt) return false;
  const id = Number(appid);
  const info = getSteamInstallState().get(id) || null;
  // Downloading / updating / paused right now: any timestamp came from the install activity.
  if (info && !info.idle) return true;
  try {
    const busy = cacheGet(`busyRun:v1:${id}`, 14 * 86400);
    const first = Number(busy?.at || 0);
    const last = Number(busy?.last || first || 0);
    // Timestamp stamped by Steam at some point during the observed busy (download/update) window.
    if (first && rt >= first - 600 && rt <= last + 900) return true;
  } catch { /* ignore */ }
  // First-run / bonus-content applets that Steam "plays" for a minute right after installing.
  if (info && info.lastUpdated > 0 && rt >= info.lastUpdated - 10 && rt <= info.lastUpdated + 900 && Number(playtimeMinutes || 0) <= 3) {
    return true;
  }
  return false;
}
