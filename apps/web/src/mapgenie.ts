/**
 * Curated Map Genie maps (1.2.7-next.3: full catalog — 279 games / 849 maps).
 *
 * Each entry links a game in Güire (by Steam appid(s) and/or IGDB id(s), with a unique title/alias
 * fallback) to one or more maps on mapgenie.io. The interactive map is embedded with Map Genie's
 * official iframe (`?embed=light`). No scraping happens at runtime: mapgenie-data.ts is the source
 * of truth, generated from Map Genie's public sitemap + Güire catalog ids.
 */
import { MAPGENIE_MAP_OVERRIDES, MAPGENIE_RAW } from './mapgenie-data';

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
  /** Extra Steam appids for remasters/editions that share the same maps */
  steamAppids?: number[];
  /** Extra IGDB ids for remasters/editions that share the same maps */
  igdbIds?: number[];
  aliases?: string[];
  maps: MapGenieMap[];
};

const SMALL_WORDS = new Set(['of', 'the', 'and', 'in', 'to', 'on', 'for', 'at', 'by', 'or', 'with', 'from']);
const ACRONYMS: Record<string, string> = {
  dmz: 'DMZ', pvp: 'PvP', pve: 'PvE', hd: 'HD', dlc: 'DLC', '2d': '2D', '3d': '3D', wow: 'WoW', ff: 'FF',
  cod: 'CoD', gta: 'GTA', nfs: 'NFS', re: 'RE', mgs: 'MGS', ac: 'AC', fc: 'FC', tps: 'TPS', rng: 'RNG',
  ii: 'II', iii: 'III', iv: 'IV', vi: 'VI', vii: 'VII', viii: 'VIII', ix: 'IX', xi: 'XI', xii: 'XII',
  xiii: 'XIII', xiv: 'XIV', xv: 'XV', xvi: 'XVI', xvii: 'XVII', xviii: 'XVIII', xix: 'XIX', xx: 'XX',
};

/** Humanizes a Map Genie map slug: "zombies-liberty-falls" -> "Zombies Liberty Falls". */
export function prettyMapName(slug: string): string {
  const parts = String(slug || '').split('-').filter(Boolean);
  return parts.map((raw, i) => {
    const w = raw.toLowerCase();
    if (ACRONYMS[w]) return ACRONYMS[w];
    if (i > 0 && w.length > 1 && SMALL_WORDS.has(w)) return w;
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join(' ');
}

export const MAPGENIE_GAMES: MapGenieGame[] = MAPGENIE_RAW.map(([slug, name, steamAppid, igdbId, mapSlugs, extraSteam, extraIgdb, aliases]) => ({
  key: slug,
  name,
  slug,
  steamAppid: steamAppid ?? undefined,
  igdbId: igdbId ?? undefined,
  steamAppids: extraSteam,
  igdbIds: extraIgdb,
  aliases,
  maps: mapSlugs.map((mapSlug) => {
    const ov = MAPGENIE_MAP_OVERRIDES[`${slug}/${mapSlug}`];
    const map: MapGenieMap = { slug: mapSlug, name: ov?.name || prettyMapName(mapSlug) };
    if (ov?.dlc) map.dlc = ov.dlc;
    return map;
  }),
}));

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
    .replace(/\./g, '')
    .replace(/['\u2019]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const byAppid = new Map<number, MapGenieGame>();
const byIgdb = new Map<number, MapGenieGame>();
const byTitle = new Map<string, MapGenieGame | null>();

for (const game of MAPGENIE_GAMES) {
  for (const id of [game.steamAppid, ...(game.steamAppids || [])]) {
    if (id) byAppid.set(Number(id), game);
  }
  for (const id of [game.igdbId, ...(game.igdbIds || [])]) {
    if (id) byIgdb.set(Number(id), game);
  }
  for (const title of [game.name, game.slug.replace(/-/g, ' '), ...(game.aliases || [])]) {
    const key = normalizeGameTitle(title);
    if (!key) continue;
    if (byTitle.has(key) && byTitle.get(key) !== game) byTitle.set(key, null);
    else byTitle.set(key, game);
  }
}

/** Resolves a game to its curated Map Genie entry: Steam appid -> IGDB id -> unique title/alias. */
export function resolveMapGenieGame(lookup: MapGenieLookup): MapGenieGame | null {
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

export function mapGenieEmbedUrl(game: MapGenieGame, map: MapGenieMap): string {
  return `https://mapgenie.io/${game.slug}/maps/${map.slug}?embed=light`;
}

export function mapGenieMapUrl(game: MapGenieGame, map: MapGenieMap): string {
  return `https://mapgenie.io/${game.slug}/maps/${map.slug}`;
}
