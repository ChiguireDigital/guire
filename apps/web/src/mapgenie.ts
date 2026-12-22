/**
 * Curated Map Genie maps (test build 1.2.7-next.2: ELDEN RING, GTA VI and Hollow Knight: Silksong).
 *
 * Each entry links a game in Güire (by Steam appid and/or IGDB id, with a unique title fallback)
 * to one or more maps on mapgenie.io. The interactive map is embedded with Map Genie's official
 * iframe (`?embed=light`). No scraping happens at runtime: this table is the source of truth.
 */

export type MapGenieMap = {
  /** Map slug in https://mapgenie.io/<gameSlug>/maps/<slug> */
  slug: string;
  /** Display name (base game map or DLC map) */
  name: string;
  /** Optional DLC name; when present the map tab shows a DLC badge */
  dlc?: string;
};

export type MapGenieGame = {
  /** Stable key used for local preferences */
  key: string;
  name: string;
  /** Game slug in https://mapgenie.io/<slug> */
  slug: string;
  steamAppid?: number;
  igdbId?: number;
  aliases?: string[];
  maps: MapGenieMap[];
};

export const MAPGENIE_GAMES: MapGenieGame[] = [
  {
    key: 'elden-ring',
    name: 'ELDEN RING',
    slug: 'elden-ring',
    steamAppid: 1245620,
    igdbId: 119133,
    aliases: ['elden ring'],
    maps: [
      { slug: 'the-lands-between', name: 'The Lands Between' },
      { slug: 'the-shadow-realm', name: 'Realm of Shadow', dlc: 'Shadow of the Erdtree' },
    ],
  },
  {
    key: 'grand-theft-auto-6',
    name: 'Grand Theft Auto VI',
    slug: 'grand-theft-auto-6',
    igdbId: 52189,
    aliases: ['grand theft auto vi', 'grand theft auto 6', 'gta vi', 'gta 6'],
    maps: [{ slug: 'leonida', name: 'Leonida' }],
  },
  {
    key: 'hollow-knight-silksong',
    name: 'Hollow Knight: Silksong',
    slug: 'hollow-knight-silksong',
    steamAppid: 1030300,
    igdbId: 115289,
    aliases: ['hollow knight silksong', 'silksong'],
    maps: [{ slug: 'pharloom', name: 'Pharloom' }],
  },
];

export type MapGenieLookup = {
  steamAppid?: number | string | null;
  igdbId?: number | string | null;
  title?: string | null;
};

export function normalizeGameTitle(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2122\u00ae\u00a9]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Resolves a game to its curated Map Genie entry: Steam appid -> IGDB id -> unique title/alias. */
export function resolveMapGenieGame(lookup: MapGenieLookup): MapGenieGame | null {
  const appid = Number(lookup.steamAppid) || 0;
  const igdbId = Number(lookup.igdbId) || 0;
  if (appid) {
    const byAppid = MAPGENIE_GAMES.find((g) => g.steamAppid === appid);
    if (byAppid) return byAppid;
  }
  if (igdbId) {
    const byIgdb = MAPGENIE_GAMES.find((g) => g.igdbId === igdbId);
    if (byIgdb) return byIgdb;
  }
  const title = normalizeGameTitle(lookup.title || '');
  if (!title) return null;
  const byTitle = MAPGENIE_GAMES.filter(
    (g) => normalizeGameTitle(g.name) === title || (g.aliases || []).some((a) => normalizeGameTitle(a) === title),
  );
  return byTitle.length === 1 ? byTitle[0] : null;
}

export function mapGenieEmbedUrl(game: MapGenieGame, map: MapGenieMap): string {
  return `https://mapgenie.io/${game.slug}/maps/${map.slug}?embed=light`;
}

export function mapGenieMapUrl(game: MapGenieGame, map: MapGenieMap): string {
  return `https://mapgenie.io/${game.slug}/maps/${map.slug}`;
}
