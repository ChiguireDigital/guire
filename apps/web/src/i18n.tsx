import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getSystemTimeZone, isValidTimeZone, setFormatLocale, setFormatTimeZone } from './format';
import { LANGS, LOCALE_LOADERS, MESSAGES_EN } from './locales';
import type { Lang } from './locales';
import { prefetchApi } from './api';

export { LANGS };
export type { Lang };

type TFunc = (key: string, vars?: Record<string, string | number>) => string;
type TPFunc = (key: string, n: number, vars?: Record<string, string | number>) => string;

type I18nValue = {
  lang: Lang;
  locale: string;
  setLang: (lang: Lang) => void;
  t: TFunc;
  /** Plural-aware translation: uses `key.one` / `key.other` (and `.zero`/`.few`/`.many` if present). */
  tp: TPFunc;
  langLabel: string;
  /** Effective time zone used by the API and by fmtDate() (saved preference or the system zone). */
  timezone: string;
  systemTimezone: string;
  timezoneCustom: boolean;
  /** Saves the time zone preference; pass '' to go back to the detected system zone. */
  setTimezone: (tz: string) => Promise<void>;
};

type PrefsResponse = {
  language?: string;
  timezone?: string;
  systemTimezone?: string;
  timezoneCustom?: boolean;
};

const Ctx = createContext<I18nValue | null>(null);
const tables = new Map<Lang, Record<string, string>>([['en', MESSAGES_EN]]);

function isValidLang(value: unknown): value is Lang {
  return typeof value === 'string' && LANGS.some((l) => l.code === value);
}

function localLang(): Lang {
  try {
    const saved = window.localStorage.getItem('guire_lang');
    if (isValidLang(saved)) return saved;
  } catch { /* noop */ }
  return 'en';
}

/** The backend stores the language and time zone preferences independently of the random localhost port. */
async function fetchPrefs(): Promise<PrefsResponse | null> {
  try {
    const r = await fetch('/api/prefs', { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

function persistLang(next: Lang): void {
  try { window.localStorage.setItem('guire_lang', next); } catch { /* noop */ }
  try {
    void fetch('/api/prefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: next }),
    }).catch(() => {});
  } catch { /* noop */ }
}

async function loadTable(lang: Lang): Promise<Record<string, string>> {
  const cached = tables.get(lang);
  if (cached) return cached;
  try {
    const mod = await LOCALE_LOADERS[lang as Exclude<Lang, 'en'>]();
    tables.set(lang, mod.default);
    return mod.default;
  } catch {
    return MESSAGES_EN;
  }
}

function applyVars(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  const [table, setTable] = useState<Record<string, string>>(MESSAGES_EN);
  const [ready, setReady] = useState(false);
  const [timezone, setTimezoneState] = useState<string>(() => getSystemTimeZone());
  const [systemTimezone, setSystemTimezone] = useState<string>(() => getSystemTimeZone());
  const [timezoneCustom, setTimezoneCustom] = useState(false);
  const info = LANGS.find((l) => l.code === lang) || LANGS[0];
  const pluralRules = useMemo(() => {
    try { return new Intl.PluralRules(info.locale); } catch { return null; }
  }, [info.locale]);

  useEffect(() => {
    let alive = true;
    // The session check does not depend on translations: start /api/me in parallel with /api/prefs
    // so the app boots one network round trip faster (AppProvider reuses this in-flight request).
    prefetchApi('/api/me');
    (async () => {
      // Saved preference (default English for fresh installs; existing installs keep Spanish) wins over localStorage.
      const prefs = await fetchPrefs();
      const serverLang = isValidLang(prefs?.language) ? prefs?.language : null;
      const next = serverLang || localLang();
      const tab = await loadTable(next);
      if (!alive) return;
      const found = LANGS.find((l) => l.code === next) || LANGS[0];
      setFormatLocale(found.locale);
      const sys = isValidTimeZone(prefs?.systemTimezone) ? prefs.systemTimezone : getSystemTimeZone();
      const tz = isValidTimeZone(prefs?.timezone) ? prefs.timezone : sys;
      setFormatTimeZone(tz);
      setTable(tab);
      setLangState(next);
      setTimezoneState(tz);
      setSystemTimezone(sys);
      setTimezoneCustom(!!prefs?.timezoneCustom);
      setReady(true);
      try { window.localStorage.setItem('guire_lang', next); } catch { /* noop */ }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    const found = LANGS.find((l) => l.code === next);
    if (!found) return;
    setFormatLocale(found.locale);
    persistLang(next);
    const cached = tables.get(next);
    if (cached) {
      setTable(cached);
      setLangState(next);
      return;
    }
    void loadTable(next).then((tab) => {
      setTable(tab);
      setLangState(next);
    });
  }, []);

  const setTimezone = useCallback(async (next: string) => {
    const value = String(next || '').trim();
    const res = await fetch('/api/prefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: value }),
    });
    const data: PrefsResponse | null = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data ? 'timezone' : `Error ${res.status}`);
    const sys = isValidTimeZone(data?.systemTimezone) ? data!.systemTimezone! : getSystemTimeZone();
    const tz = isValidTimeZone(data?.timezone) ? data!.timezone! : sys;
    setFormatTimeZone(tz);
    setTimezoneState(tz);
    setSystemTimezone(sys);
    setTimezoneCustom(!!data?.timezoneCustom);
  }, []);

  const t = useCallback<TFunc>((key, vars) => {
    const template = table[key] ?? MESSAGES_EN[key] ?? key;
    return applyVars(template, vars);
  }, [table]);

  const tp = useCallback<TPFunc>((key, n, vars) => {
    const count = Number(n) || 0;
    let rule = 'other';
    try { rule = pluralRules ? pluralRules.select(count) : 'other'; } catch { rule = 'other'; }
    const withN = vars ? { ...vars, n: vars.n ?? count } : { n: count };
    // Exact plural form first, then the generic "other" form, then the legacy unsuffixed counter key.
    const candidates = [`${key}.${rule}`, `${key}.other`, key];
    for (const k of candidates) {
      const template = table[k] ?? MESSAGES_EN[k];
      if (template !== undefined) return applyVars(template, withN);
    }
    return key;
  }, [table, pluralRules]);

  const value = useMemo<I18nValue>(() => ({
    lang, locale: info.locale, setLang, t, tp, langLabel: info.label,
    timezone, systemTimezone, timezoneCustom, setTimezone,
  }), [lang, info.locale, info.label, setLang, t, tp, timezone, systemTimezone, timezoneCustom, setTimezone]);

  if (!ready) {
    return <div className="full-loader" role="status" aria-live="polite"><span className="spinner" /></div>;
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useI18n used outside I18nProvider');
  return ctx;
}
