import type { Lang } from './i18n';

export function formatHours(minutes: number, lang: Lang): string {
  const h = (Number(minutes) || 0) / 60;
  const locale = lang === 'en' ? 'en-US' : 'es-PE';
  if (h > 0 && h < 0.1) return lang === 'en' ? '<0.1 h' : '<0,1 h';
  const digits = h > 0 && h < 10 ? 1 : 0;
  return `${new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(h)} h`;
}

export function formatHoursNumber(hours: number, lang: Lang): string {
  const locale = lang === 'en' ? 'en-US' : 'es-PE';
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Number(hours) || 0);
}

export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-PE').format(Number(n) || 0);
}

export function formatDate(unixSec: number | null | undefined, lang: Lang): string {
  if (!unixSec || unixSec <= 0) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-PE', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(unixSec * 1000));
  } catch {
    return '—';
  }
}

export function formatShortDate(unixSec: number | null | undefined, lang: Lang): string {
  if (!unixSec || unixSec <= 0) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-PE', { day: 'numeric', month: 'short' }).format(new Date(unixSec * 1000));
  } catch {
    return '—';
  }
}

export function relativeTime(unixSec: number | null | undefined, lang: Lang): string {
  if (!unixSec || unixSec <= 0) return '';
  const diffSec = Math.round(unixSec - Date.now() / 1000);
  const abs = Math.abs(diffSec);
  try {
    const rtf = new Intl.RelativeTimeFormat(lang === 'en' ? 'en' : 'es', { numeric: 'auto' });
    if (abs < 60) return rtf.format(Math.round(diffSec / 60), 'minute');
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), 'day');
    if (abs < 86400 * 365) return rtf.format(Math.round(diffSec / (86400 * 30)), 'month');
    return rtf.format(Math.round(diffSec / (86400 * 365)), 'year');
  } catch {
    return '';
  }
}

export function personaStateKey(state: number, game: string | null): 'playing' | 'online' | 'away' | 'offline' {
  if (game) return 'playing';
  if (state === 1) return 'online';
  if (state === 2 || state === 3 || state === 4) return 'away';
  return 'offline';
}
