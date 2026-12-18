const nf0 = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function fmtInt(n: number | null | undefined): string {
  return nf0.format(Number(n || 0));
}

export function fmtHours(h: number | null | undefined): string {
  const v = Number(h || 0);
  if (Math.abs(v) >= 100) return nf0.format(Math.round(v));
  return nf1.format(v).replace(/[.,]0$/, '');
}

export function fmtMoney(cents: number | null | undefined, currency = 'PEN'): string {
  const v = Number(cents || 0) / 100;
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : 'S/';
  const whole = Math.abs(v - Math.round(v)) < 0.005;
  return `${sym} ${whole ? nf0.format(Math.round(v)) : new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;
}

export function fmtDate(ts: number | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('es-PE', { ...opts, timeZone: 'America/Lima' }).format(new Date(ts * 1000));
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return 'nunca';
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (diff < 60) return 'hace un momento';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 30) return `hace ${Math.floor(diff / 86400)} d`;
  if (diff < 86400 * 365) return `hace ${Math.floor(diff / (86400 * 30))} meses`;
  return `hace ${Math.floor(diff / (86400 * 365))} años`;
}

export function daysSince(ts: number | null | undefined): number {
  if (!ts) return 0;
  return Math.max(0, Math.floor((Date.now() / 1000 - ts) / 86400));
}

export function initials(name: string): string {
  const parts = String(name || '?').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const TILE_GRADIENTS = [
  'linear-gradient(135deg,#f97316,#dc2626)',
  'linear-gradient(135deg,#ca8a04,#713f12)',
  'linear-gradient(135deg,#ef4444,#7f1d1d)',
  'linear-gradient(135deg,#22c55e,#15803d)',
  'linear-gradient(135deg,#38bdf8,#1e3a8a)',
  'linear-gradient(135deg,#a855f7,#581c87)',
  'linear-gradient(135deg,#14b8a6,#115e59)',
  'linear-gradient(135deg,#ec4899,#831843)',
  'linear-gradient(135deg,#6366f1,#312e81)',
  'linear-gradient(135deg,#f59e0b,#b45309)',
];

/** Portada vertical de alta calidad de la biblioteca de Steam (library_600x900). null para apps sintéticas de la demo. */
export function steamCoverUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null; // los juegos sintéticos de la demo usan appids 990000000+
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`;
}

/** Cabecera de la tienda (460x215), usada como respaldo de las portadas. */
export function steamHeaderUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
}

/** Fondo hero de la biblioteca en máxima calidad (3840×1240). Puede no existir en juegos con assets hasheados. */
export function steamHero2xUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero_2x.jpg`;
}

/** Fondo hero estándar (1920×620). Respaldo de steamHero2xUrl y de juegos como You Know The Drill. */
export function steamHeroUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`;
}

/** Portada vertical 2x (600×900 reales), para fondos grandes. */
export function steamCover2xUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900_2x.jpg`;
}

/** Nombre del país en español a partir del código ISO de 2 letras (loccountrycode de Steam). */
export function countryName(code?: string | null): string {
  if (!code) return '';
  try {
    return new Intl.DisplayNames(['es'], { type: 'region' }).of(code.toUpperCase()) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

/** URL de la banderita (PNG 40px de ancho) para el código de país. */
export function flagUrl(code?: string | null): string | null {
  if (!code || code.length !== 2) return null;
  return `https://flagcdn.com/w40/${code.toLowerCase()}.png`;
}

export function tileGradient(id: number | string): string {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILE_GRADIENTS[h % TILE_GRADIENTS.length];
}

export function pctLabel(p: number | null | undefined): string {
  if (p === null || p === undefined) return '—';
  const r = Math.round(Number(p) * 10) / 10;
  return `${r}%`;
}

export function shortName(name: string, max = 2): string {
  const clean = String(name || '?').replace(/[^A-Za-z0-9ÁÉÍÓÚáéíóúñÑ ]/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2 || /^(cs|vr|gt|gta|hk|sv|er)$/i.test(w));
  if (clean.length === 1) return clean[0].slice(0, 2).toUpperCase();
  return clean.slice(0, max).map((w) => w[0]).join('').toUpperCase();
}

export const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
