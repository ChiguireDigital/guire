import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function regQuery(args: string[]): string | null {
  try {
    return execFileSync('reg', ['query', ...args], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
  } catch {
    return null;
  }
}

export function getSteamPath(): string | null {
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

/** Juego en ejecución según el registro de Steam (HKCU\Software\Valve\Steam\Apps\<appid>\Running) */
export function getRunningGame(): { appid: number; name: string } | null {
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
