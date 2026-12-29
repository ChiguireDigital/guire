let currentLocale = 'en-US';
let nf0 = new Intl.NumberFormat(currentLocale, { maximumFractionDigits: 0 });
let nf1 = new Intl.NumberFormat(currentLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
let nf2 = new Intl.NumberFormat(currentLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let nfPct = new Intl.NumberFormat(currentLocale, { maximumFractionDigits: 1 });
const unitFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();
let regionNames: Intl.DisplayNames | null = null;
/** Effective user time zone (set from /api/prefs; America/Lima until preferences load). */
let currentTimeZone = 'America/Lima';
const FALLBACK_TIME_ZONE = 'America/Lima';

/** Changes the language for numbers, dates and country names (called by I18nProvider). */
export function setFormatLocale(locale: string): void {
  if (!locale || locale === currentLocale) return;
  currentLocale = locale;
  nf0 = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  nf1 = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  nf2 = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  nfPct = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  unitFormats.clear();
  dateFormats.clear();
  regionNames = null;
}

export function getFormatLocale(): string {
  return currentLocale;
}

export function isValidTimeZone(tz: unknown): tz is string {
  const s = String(tz ?? '').trim();
  if (!s || s.length > 64 || !/^[A-Za-z0-9_+\-./]+$/.test(s)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: s }).format(new Date()); return true; } catch { return false; }
}

/** Time zone reported by the browser/OS, falling back to America/Lima. */
export function getSystemTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidTimeZone(tz)) return tz;
  } catch { /* noop */ }
  return FALLBACK_TIME_ZONE;
}

/** Sets the effective time zone used by fmtDate()/monthInTz() (called by I18nProvider after /api/prefs). */
export function setFormatTimeZone(tz: string | null | undefined): void {
  const next = isValidTimeZone(tz) ? tz : FALLBACK_TIME_ZONE;
  if (next === currentTimeZone) return;
  currentTimeZone = next;
  dateFormats.clear();
}

export function getFormatTimeZone(): string {
  return currentTimeZone;
}

/** YYYY-MM-DD of a date in the effective user time zone. */
export function dateInFormatTz(d: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: currentTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: FALLBACK_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }
}

/** YYYY-MM of a date in the effective user time zone (used by Metas so the current month matches the API). */
export function monthInFormatTz(d: Date = new Date()): string {
  return dateInFormatTz(d).slice(0, 7);
}

/** Calendar year in the effective user time zone (for "current year" highlights around New Year). */
export function currentYearInFormatTz(d: Date = new Date()): number {
  return Number(dateInFormatTz(d).slice(0, 4));
}

function unitFormat(unit: Intl.NumberFormatOptions['unit'], digits: number): Intl.NumberFormat {
  const key = `${unit}:${digits}`;
  let nf = unitFormats.get(key);
  if (!nf) {
    try {
      nf = new Intl.NumberFormat(currentLocale, { style: 'unit', unit, unitDisplay: 'short', minimumFractionDigits: 0, maximumFractionDigits: digits });
    } catch {
      nf = new Intl.NumberFormat(currentLocale, { maximumFractionDigits: digits });
    }
    unitFormats.set(key, nf);
  }
  return nf;
}

/** Localized decimal with a fixed number of fraction digits ("1,5" / "1.5"). */
export function fmtDecimal(n: number | null | undefined, digits = 1): string {
  const v = Number(n || 0);
  if (!Number.isFinite(v)) return '';
  try {
    return new Intl.NumberFormat(currentLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  } catch { return v.toFixed(digits); }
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
  if (v === null || v === undefined || v === ('' as any)) return '—';
  const raw = Number(v);
  if (!Number.isFinite(raw) || raw <= 0) return '—';
  const n = Math.max(1, Math.min(10, raw));
  try { return new Intl.NumberFormat(currentLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n); }
  catch { return n.toFixed(1); }
}

/** Playtime label with localized units and decimal separator: "42 min" / "1,5 h" / "1,5 Std.". */
export function fmtPlaytime(h: number | null | undefined): string {
  const v = Number(h || 0);
  if (!Number.isFinite(v) || v <= 0) return unitFormat('minute', 0).format(0);
  if (v < 1) return unitFormat('minute', 0).format(Math.max(1, Math.round(v * 60)));
  const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  return unitFormat('hour', rounded === Math.round(rounded) ? 0 : 1).format(rounded);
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

/**
 * Completion date stored as YYYY-MM-DD. Month-only dates (completed_month_only = 1) show
 * month + year; full dates (including an explicit day 1) show day + month + year.
 */
export function fmtCompletedDate(dateStr: string | null | undefined, monthOnly = false): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  const d = Number(dateStr.slice(8, 10));
  try {
    const dt = new Date(Date.UTC(y, m - 1, d, 12));
    if (Number.isNaN(dt.getTime())) return dateStr;
    const opts: Intl.DateTimeFormatOptions = !monthOnly
      ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }
      : { month: 'short', year: 'numeric', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(currentLocale, opts).format(dt);
  } catch {
    return dateStr;
  }
}

/** Known Steam genres translated to the current UI language (handles legacy Spanish stored values too). */
const GENRES: Record<string, Record<string, string>> = {
  action: { en: 'Action', es: 'Acción', pt: 'Ação', fr: 'Action', de: 'Action' },
  adventure: { en: 'Adventure', es: 'Aventura', pt: 'Aventura', fr: 'Aventure', de: 'Abenteuer' },
  indie: { en: 'Indie', es: 'Indie', pt: 'Indie', fr: 'Indépendant', de: 'Indie' },
  rpg: { en: 'RPG', es: 'Rol', pt: 'RPG', fr: 'RPG', de: 'RPG' },
  strategy: { en: 'Strategy', es: 'Estrategia', pt: 'Estratégia', fr: 'Stratégie', de: 'Strategie' },
  simulation: { en: 'Simulation', es: 'Simulación', pt: 'Simulação', fr: 'Simulation', de: 'Simulation' },
  sports: { en: 'Sports', es: 'Deportes', pt: 'Esportes', fr: 'Sport', de: 'Sport' },
  racing: { en: 'Racing', es: 'Carreras', pt: 'Corridas', fr: 'Course', de: 'Rennen' },
  casual: { en: 'Casual', es: 'Casual', pt: 'Casual', fr: 'Occasionnel', de: 'Gelegenheitsspiel' },
  freetoplay: { en: 'Free to Play', es: 'Gratis', pt: 'Gratuito', fr: 'Free-to-Play', de: 'Free-to-Play' },
  earlyaccess: { en: 'Early Access', es: 'Acceso anticipado', pt: 'Acesso antecipado', fr: 'Accès anticipé', de: 'Early Access' },
  massivelymultiplayer: { en: 'Massively Multiplayer', es: 'Multijugador masivo', pt: 'Multijogador massivo', fr: 'Multijoueur massif', de: 'Massive Multiplayer' },
  multiplayer: { en: 'Multiplayer', es: 'Multijugador', pt: 'Multijogador', fr: 'Multijoueur', de: 'Mehrspieler' },
  sexualcontent: { en: 'Sexual Content', es: 'Contenido sexual', pt: 'Conteúdo sexual', fr: 'Contenu sexuel', de: 'Sexuelle Inhalte' },
  nudity: { en: 'Nudity', es: 'Desnudos', pt: 'Nudez', fr: 'Nudité', de: 'Nacktheit' },
  violent: { en: 'Violent', es: 'Violento', pt: 'Violento', fr: 'Violent', de: 'Gewalt' },
  gore: { en: 'Gore', es: 'Sangriento', pt: 'Sangue', fr: 'Gore', de: 'Brutal' },
  horror: { en: 'Horror', es: 'Terror', pt: 'Terror', fr: 'Horreur', de: 'Horror' },
  puzzle: { en: 'Puzzle', es: 'Puzles', pt: 'Quebra-cabeça', fr: 'Puzzle', de: 'Puzzle' },
  platformer: { en: 'Platformer', es: 'Plataformas', pt: 'Plataforma', fr: 'Plateforme', de: 'Jump ’n’ Run' },
  shooter: { en: 'Shooter', es: 'Disparos', pt: 'Tiro', fr: 'Tir', de: 'Shooter' },
  fighting: { en: 'Fighting', es: 'Lucha', pt: 'Luta', fr: 'Combat', de: 'Kampfspiel' },
  hackandslashbeatemup: { en: 'Hack and slash', es: 'Hack and slash', pt: 'Hack and slash', fr: 'Hack and slash', de: 'Hack and slash' },
  realtimestrategyrts: { en: 'Real-time strategy', es: 'Estrategia en tiempo real', pt: 'Estratégia em tempo real', fr: 'Stratégie en temps réel', de: 'Echtzeitstrategie' },
  turnbasedstrategytbs: { en: 'Turn-based strategy', es: 'Estrategia por turnos', pt: 'Estratégia por turnos', fr: 'Stratégie au tour par tour', de: 'Rundenstrategie' },
  tactical: { en: 'Tactical', es: 'Táctico', pt: 'Tático', fr: 'Tactique', de: 'Taktik' },
  pointandclick: { en: 'Point & click', es: 'Point and click', pt: 'Point and click', fr: 'Point and click', de: 'Point & Click' },
  visualnovel: { en: 'Visual novel', es: 'Novela visual', pt: 'Visual novel', fr: 'Visual novel', de: 'Visual Novel' },
  quiztrivia: { en: 'Quiz/Trivia', es: 'Trivia', pt: 'Quiz', fr: 'Quiz', de: 'Quiz' },
  music: { en: 'Music', es: 'Música', pt: 'Música', fr: 'Musique', de: 'Musik' },
  arcade: { en: 'Arcade', es: 'Arcade', pt: 'Arcade', fr: 'Arcade', de: 'Arcade' },
  moba: { en: 'MOBA', es: 'MOBA', pt: 'MOBA', fr: 'MOBA', de: 'MOBA' },
  pinball: { en: 'Pinball', es: 'Pinball', pt: 'Pinball', fr: 'Flipper', de: 'Flipper' },
};
const GENRE_ALIASES: Record<string, string> = {
  accion: 'action', aventura: 'adventure', rol: 'rpg', estrategia: 'strategy', simulacion: 'simulation', simuladores: 'simulation',
  deportes: 'sports', carreras: 'racing', accesoanticipado: 'earlyaccess', multijugadormasivo: 'massivelymultiplayer',
  multijugador: 'multiplayer', disparos: 'shooter', puzles: 'puzzle', puzzle: 'puzzle', terror: 'horror', sangriento: 'gore',
  violento: 'violent', desnudos: 'nudity', contenidosexual: 'sexualcontent', gratuitos: 'freetoplay', gratuito: 'freetoplay',
  // IGDB genre names (English) → existing canonical entries.
  roleplayingrpg: 'rpg', platform: 'platformer', simulator: 'simulation', sport: 'sports',
};

export function localizeGenre(name: string): string {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const key = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const canonical = GENRE_ALIASES[key] || key;
  const entry = GENRES[canonical];
  if (!entry) return raw;
  const lang = (currentLocale.split('-')[0] || 'en').toLowerCase();
  return entry[lang] || entry.en;
}

export function fmtDate(ts: number | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!ts) return '—';
  const key = `${JSON.stringify(opts)}`;
  let dtf = dateFormats.get(key);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat(currentLocale, { ...opts, timeZone: currentTimeZone });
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
  return `${nfPct.format(r)}%`;
}

export function shortName(name: string, max = 2): string {
  const clean = String(name || '?').replace(/[^A-Za-z0-9ÁÉÍÓÚáéíóúñÑ ]/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2 || /^(cs|vr|gt|gta|hk|sv|er)$/i.test(w));
  if (clean.length === 1) return clean[0].slice(0, 2).toUpperCase();
  return clean.slice(0, max).map((w) => w[0]).join('').toUpperCase();
}

export const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
