import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './env.ts';
import { get } from './db.ts';
import { getRunningGame } from './localsteam.ts';

export type NowPlayingInfo = {
  appid: number;
  name: string;
  startedAt: number | null;
  coverImage: string | null;
  cardImage: string | null;
  headerImage: string | null;
  iconUrl: string | null;
};

/**
 * Running game plus the art cached in the local library and the session start timestamp
 * published by the desktop process in now-playing.json. Used by the small game widget.
 */
export function getNowPlayingInfo(): NowPlayingInfo | null {
  let game: { appid: number; name: string } | null = null;
  let startedAt: number | null = null;
  try {
    const fp = path.join(DATA_DIR, 'now-playing.json');
    const st = fs.statSync(fp);
    if ((Date.now() - st.mtimeMs) / 1000 <= 30) {
      const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const age = Date.now() / 1000 - Number(j?.at || 0);
      if (age >= 0 && age <= 30 && j?.game && Number(j.game.appid) > 0) {
        game = { appid: Number(j.game.appid), name: String(j.game.name || `App ${j.game.appid}`) };
        const started = Number(j.startedAt);
        if (Number.isFinite(started) && started > 0) startedAt = Math.floor(started);
      }
    }
  } catch { /* fall back to the registry */ }
  if (!game) game = getRunningGame();
  if (!game) return null;

  const row: any = get('SELECT name, cover_image, card_image, header_image, icon_url FROM games WHERE appid = ?', game.appid);
  return {
    appid: game.appid,
    name: row?.name || game.name,
    startedAt,
    coverImage: row?.cover_image || null,
    cardImage: row?.card_image || null,
    headerImage: row?.header_image || null,
    iconUrl: row?.icon_url || null,
  };
}
