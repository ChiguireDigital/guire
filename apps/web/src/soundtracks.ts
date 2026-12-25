/**
 * Soundtrack search links (all games).
 *
 * Curated entries normalize canonical names/aliases for well-known titles; any other game
 * falls back to its own title. No APIs or keys, just ready-made search links for Spotify,
 * Apple Music and YouTube Music.
 */
import { normalizeGameTitle } from './mapgenie';

export type SoundtrackGame = {
  key: string;
  name: string;
  steamAppid?: number;
  igdbId?: number;
  aliases?: string[];
};

export const SOUNDTRACK_GAMES: SoundtrackGame[] = [
  { key: 'elden-ring', name: 'ELDEN RING', steamAppid: 1245620, igdbId: 119133, aliases: ['elden ring'] },
  { key: 'hollow-knight-silksong', name: 'Hollow Knight: Silksong', steamAppid: 1030300, igdbId: 115289, aliases: ['hollow knight silksong', 'silksong'] },
  { key: 'cyberpunk-2077', name: 'Cyberpunk 2077', steamAppid: 1091500, igdbId: 1877, aliases: ['cyberpunk 2077'] },
  { key: 'clair-obscur-expedition-33', name: 'Clair Obscur: Expedition 33', steamAppid: 1903340, igdbId: 305152, aliases: ['clair obscur expedition 33'] },
  { key: 'grand-theft-auto-6', name: 'Grand Theft Auto VI', igdbId: 52189, aliases: ['grand theft auto vi', 'grand theft auto 6', 'gta vi', 'gta 6'] },
];

export type SoundtrackLookup = {
  steamAppid?: number | string | null;
  igdbId?: number | string | null;
  title?: string | null;
};

const byAppid = new Map<number, SoundtrackGame>();
const byIgdb = new Map<number, SoundtrackGame>();
const byTitle = new Map<string, SoundtrackGame | null>();

for (const game of SOUNDTRACK_GAMES) {
  if (game.steamAppid) byAppid.set(game.steamAppid, game);
  if (game.igdbId) byIgdb.set(game.igdbId, game);
  for (const title of [game.name, game.key.replace(/-/g, ' '), ...(game.aliases || [])]) {
    const key = normalizeGameTitle(title);
    if (!key) continue;
    if (byTitle.has(key) && byTitle.get(key) !== game) byTitle.set(key, null);
    else byTitle.set(key, game);
  }
}

export function resolveSoundtrackGame(lookup: SoundtrackLookup): SoundtrackGame | null {
  const appid = Number(lookup.steamAppid) || 0;
  const igdbId = Number(lookup.igdbId) || 0;
  if (appid) {
    const hit = byAppid.get(appid);
    if (hit) return hit;
  }
  if (igdbId) {
    const hit = byIgdb.get(igdbId);
    if (hit) return hit;
  }
  const title = normalizeGameTitle(lookup.title || '');
  if (!title) return null;
  return byTitle.get(title) || null;
}

/** Resolves the canonical name for curated games, or the cleaned game title for any other game. */
export function resolveSoundtrackName(lookup: SoundtrackLookup): string | null {
  const curated = resolveSoundtrackGame(lookup);
  if (curated) return curated.name;
  const title = String(lookup.title || '').replace(/\s+/g, ' ').trim();
  return title || null;
}

export type SoundtrackSearchLinks = {
  spotify: string;
  appleMusic: string;
  youtubeMusic: string;
};

/** Search URLs with "<game> Original Soundtrack" prefilled (no API keys, no runtime calls). */
export function soundtrackSearchLinks(game: Pick<SoundtrackGame, 'name'>): SoundtrackSearchLinks {
  const name = String(game?.name || '').replace(/\s+/g, ' ').trim();
  const query = `${name || 'Original Soundtrack'} Original Soundtrack`;
  const encoded = encodeURIComponent(query);
  return {
    spotify: `https://open.spotify.com/search/${encoded}`,
    appleMusic: `https://music.apple.com/search?term=${encoded}`,
    youtubeMusic: `https://music.youtube.com/search?q=${encoded}`,
  };
}
