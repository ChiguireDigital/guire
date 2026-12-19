let currentLocale = 'en-US';
let nf0 = new Intl.NumberFormat(currentLocale, { maximumFractionDigits: 0 });
let nf1 = new Intl.NumberFormat(currentLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
let nf2 = new Intl.NumberFormat(currentLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormats = new Map<string, Intl.DateTimeFormat>();
let regionNames: Intl.DisplayNames | null = null;

/** Changes the language for numbers, dates and country names (called by I18nProvider). */
export function setFormatLocale(locale: string): void {
  if (!locale || locale === currentLocale) return;
  currentLocale = locale;
  nf0 = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  nf1 = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  nf2 = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  dateFormats.clear();
  regionNames = null;
}

export function getFormatLocale(): string {
  return currentLocale;
}

export function fmtInt(n: number | null | undefined): string {
  return nf0.format(Number(n || 0));
}

export function fmtHours(h: number | null | undefined): string {
  const v = Number(h || 0);
  if (Math.abs(v) >= 100) return nf0.format(Math.round(v));
  return nf1.format(v).replace(/[.,]0$/, '');
}

/** Friend review rating 1-10 with one decimal, using the current UI locale ("8.5" / "8,5"). */
export function fmtRating(v: number | null | undefined): string {
  const n = Math.max(1, Math.min(10, Number(v || 0)));
  try { return new Intl.NumberFormat(currentLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n); }
  catch { return n.toFixed(1); }
}

/** Playtime label: minutes below one hour ("42 min"), hours otherwise ("1.5 h"). */
export function fmtPlaytime(h: number | null | undefined): string {
  const v = Number(h || 0);
  if (!Number.isFinite(v) || v <= 0) return '0 min';
  if (v < 1) return `${Math.max(1, Math.round(v * 60))} min`;
  return `${fmtHours(v)} h`;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  PEN: 'S/', USD: '$', EUR: '€', GBP: '£', BRL: 'R$', MXN: 'MX$', ARS: 'AR$', CLP: 'CLP$', COP: 'COL$',
  CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', TWD: 'NT$', JPY: '¥', CNY: '¥', KRW: '₩',
  INR: '₹', IDR: 'Rp', MYR: 'RM', PHP: '₱', THB: '฿', VND: '₫', TRY: '₺', UAH: '₴', ILS: '₪',
  PLN: 'zł', NOK: 'kr', SEK: 'kr', DKK: 'kr', CZK: 'Kč', HUF: 'Ft', RON: 'lei', RUB: '₽', KZT: '₸',
  AED: 'AED', SAR: 'SAR', QAR: 'QAR', KWD: 'KWD', BHD: 'BHD', OMR: 'OMR', ZAR: 'R', CHF: 'CHF',
  CRC: '₡', UYU: '$U', PYG: '₲', BOB: 'Bs', VES: 'Bs', NIO: 'C$', HNL: 'L', GTQ: 'Q', DOP: 'RD$', PAB: 'B/.',
};

export function fmtMoney(cents: number | null | undefined, currency = 'PEN'): string {
  const v = Number(cents || 0) / 100;
  const cur = String(currency || 'PEN').toUpperCase();
  const sym = CURRENCY_SYMBOLS[cur] || cur;
  const whole = Math.abs(v - Math.round(v)) < 0.005;
  return `${sym} ${whole ? nf0.format(Math.round(v)) : nf2.format(v)}`;
}

/** Completion date stored as YYYY-MM-DD: shows month/year when only the month is known (day = 1), otherwise day + month + year. */
export function fmtCompletedDate(dateStr: string | null | undefined): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  try {
    const dt = new Date(Date.UTC(y, m - 1, d, 12));
    if (Number.isNaN(dt.getTime())) return dateStr;
    const opts: Intl.DateTimeFormatOptions = d > 1
      ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }
      : { month: 'short', year: 'numeric', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(currentLocale, opts).format(dt);
  } catch {
    return dateStr;
  }
}

export function fmtDate(ts: number | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!ts) return '—';
  const key = `${JSON.stringify(opts)}`;
  let dtf = dateFormats.get(key);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat(currentLocale, { ...opts, timeZone: 'America/Lima' });
    dateFormats.set(key, dtf);
  }
  return dtf.format(new Date(ts * 1000));
}

type TFunc = (key: string, vars?: Record<string, string | number>) => string;

export function timeAgo(ts: number | null | undefined, t?: TFunc): string {
  const tr: TFunc = t || ((key, vars) => {
    const en: Record<string, string> = {
      'time.never': 'never', 'time.justNow': 'just now', 'time.minAgo': '{n} min ago', 'time.hAgo': '{n} h ago',
      'time.dAgo': '{n} d ago', 'time.monthsAgo': '{n} months ago', 'time.yearsAgo': '{n} years ago',
    };
    return (en[key] || key).replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? ''));
  });
  if (!ts) return tr('time.never');
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  if (diff < 60) return tr('time.justNow');
  if (diff < 3600) return tr('time.minAgo', { n: Math.floor(diff / 60) });
  if (diff < 86400) return tr('time.hAgo', { n: Math.floor(diff / 3600) });
  if (diff < 86400 * 30) return tr('time.dAgo', { n: Math.floor(diff / 86400) });
  if (diff < 86400 * 365) return tr('time.monthsAgo', { n: Math.floor(diff / (86400 * 30)) });
  return tr('time.yearsAgo', { n: Math.floor(diff / (86400 * 365)) });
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

/** Lightweight vertical Steam library cover (600×900). null for synthetic demo apps. */
export function steamCoverUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null; // synthetic demo games use appids 990000000+
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`;
}

/** Store header (460x215), used as a fallback for covers. */
export function steamHeaderUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
}

/** 2x hero background (3840×1240). Last resort only: it's very heavy. */
export function steamHero2xUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero_2x.jpg`;
}

/** Standard hero background (1920×620), lightweight and sufficient for the UI. */
export function steamHeroUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`;
}

/** 2x vertical cover (actual 1200×1800), only as a fallback if the 600×900 one is missing. */
export function steamCover2xUrl(appid: number | string): string | null {
  const id = Number(appid);
  if (!id || id >= 900000000) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900_2x.jpg`;
}

/** Country name in the current language from the 2-letter ISO code (Steam's loccountrycode). */
export function countryName(code?: string | null): string {
  if (!code) return '';
  try {
    if (!regionNames) regionNames = new Intl.DisplayNames([currentLocale.split('-')[0] || currentLocale], { type: 'region' });
    return regionNames.of(code.toUpperCase()) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

/** Little flag URL (PNG 40px wide) for the country code. */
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
