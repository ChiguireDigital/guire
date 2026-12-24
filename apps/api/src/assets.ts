/**
 * Shared allowlist for game artwork URLs stored locally (collection entries, favorites, backups).
 * Only official Steam / IGDB image hosts over HTTPS are accepted so an imported or cloud-supplied
 * URL can never point the app (or other consumers of the local API) at a third-party tracker.
 */
const ALLOWED_ASSET_HOSTS = new Set([
  'images.igdb.com',
  'cdn.cloudflare.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'shared.akamai.steamstatic.com',
  'shared.akamaihd.net',
  'store.steampowered.com',
  'steamcommunity.com',
]);
const ALLOWED_ASSET_SUFFIXES = ['.steamstatic.com', '.steampowered.com', '.akamaihd.net'];

export function isAllowedAssetHost(hostname: string): boolean {
  const host = String(hostname || '').toLowerCase();
  if (!host) return false;
  return ALLOWED_ASSET_HOSTS.has(host) || ALLOWED_ASSET_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function safeAssetUrl(value: any): string | null {
  const s = String(value ?? '').replace(/\u0000/g, '').trim().slice(0, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return isAllowedAssetHost(u.hostname) ? u.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}
