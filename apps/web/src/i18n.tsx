import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { getSystemTimeZone, isValidTimeZone, setFormatLocale, setFormatTimeZone } from './format';
import { LANGS, LOCALE_LOADERS } from './locales';
import type { Lang } from './locales';
import { PUBLIC_MESSAGES } from './locales/public';
import { csrfHeader } from './csrf';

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
  /** Loads the full locale table for the active language (public screens only need the small subset). */
  ensureFull: () => Promise<void>;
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
const tables = new Map<Lang, Record<string, string>>();
const fullLoaded = new Set<Lang>();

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

function publicTable(lang: Lang): Record<string, string> {
  return PUBLIC_MESSAGES[lang] || PUBLIC_MESSAGES.en;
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

function setLangCookie(next: Lang): void {
  try { document.cookie = `guire_lang=${next}; Path=/; Max-Age=31536000; SameSite=Lax`; } catch { /* noop */ }
}

function persistLang(next: Lang): void {
  try { window.localStorage.setItem('guire_lang', next); } catch { /* noop */ }
  setLangCookie(next);
  try {
    void (async () => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(await csrfHeader()) };
        await fetch('/api/prefs', { method: 'POST', headers, body: JSON.stringify({ language: next }) });
      } catch { /* noop */ }
    })();
  } catch { /* noop */ }
}

function applyVars(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const initialLang = localLang();
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [table, setTable] = useState<Record<string, string>>(() => publicTable(initialLang));
  const [ready, setReady] = useState(false);
  const [timezone, setTimezoneState] = useState<string>(() => getSystemTimeZone());
  const [systemTimezone, setSystemTimezone] = useState<string>(() => getSystemTimeZone());
  const [timezoneCustom, setTimezoneCustom] = useState(false);
  const langRef = useRef<Lang>(initialLang);
  langRef.current = lang;
  const sessionActiveRef = useRef(false);
  const info = LANGS.find((l) => l.code === lang) || LANGS[0];
  const pluralRules = useMemo(() => {
    try { return new Intl.PluralRules(info.locale); } catch { return null; }
  }, [info.locale]);

  const loadFullTable = useCallback(async (target: Lang): Promise<void> => {
    if (fullLoaded.has(target)) {
      const cached = tables.get(target);
      if (cached && langRef.current === target) setTable(cached);
      return;
    }
    try {
      const mod = await LOCALE_LOADERS[target]();
      const full = mod.default;
      tables.set(target, full);
      fullLoaded.add(target);
      if (langRef.current === target) setTable(full);
    } catch { /* keep the public subset */ }
  }, []);

  const ensureFull = useCallback(async () => {
    await loadFullTable(langRef.current);
  }, [loadFullTable]);

  useEffect(() => {
    let alive = true;
    (async () => {
      // Saved preference (default English for fresh installs; existing installs keep Spanish) wins over localStorage.
      const prefs = await fetchPrefs();
      const serverLang = isValidLang(prefs?.language) ? prefs?.language : null;
      const next = serverLang || localLang();
      if (!alive) return;
      const found = LANGS.find((l) => l.code === next) || LANGS[0];
      setFormatLocale(found.locale);
      const sys = isValidTimeZone(prefs?.systemTimezone) ? prefs.systemTimezone : getSystemTimeZone();
      const tz = isValidTimeZone(prefs?.timezone) ? prefs.timezone : sys;
      setFormatTimeZone(tz);
      // Paint immediately with the tiny public subset; the full table loads only once signed in
      // (or when a public screen explicitly needs it, e.g. the report dialog).
      setTable(fullLoaded.has(next) ? (tables.get(next) || publicTable(next)) : publicTable(next));
      setLangState(next);
      setTimezoneState(tz);
      setSystemTimezone(sys);
      setTimezoneCustom(!!prefs?.timezoneCustom);
      setReady(true);
      try { window.localStorage.setItem('guire_lang', next); } catch { /* noop */ }
      setLangCookie(next);
      if (sessionActiveRef.current) void loadFullTable(next);
    })();
    const onSession = () => {
      sessionActiveRef.current = true;
      if (alive) void loadFullTable(langRef.current);
    };
    window.addEventListener('guire:session', onSession);
    return () => { alive = false; window.removeEventListener('guire:session', onSession); };
  }, [loadFullTable]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    const found = LANGS.find((l) => l.code === next);
    if (!found) return;
    setFormatLocale(found.locale);
    persistLang(next);
    langRef.current = next;
    setLangState(next);
    if (fullLoaded.has(next)) {
      setTable(tables.get(next) || publicTable(next));
      return;
    }
    setTable(publicTable(next));
    if (sessionActiveRef.current) void loadFullTable(next);
  }, [loadFullTable]);

  const setTimezone = useCallback(async (next: string) => {
    const value = String(next || '').trim();
    const res = await fetch('/api/prefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await csrfHeader()) },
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
    const template = table[key] ?? publicTable(lang)[key] ?? PUBLIC_MESSAGES.en[key] ?? key;
    return applyVars(template, vars);
  }, [table, lang]);

  const tp = useCallback<TPFunc>((key, n, vars) => {
    const count = Number(n) || 0;
    let rule = 'other';
    try { rule = pluralRules ? pluralRules.select(count) : 'other'; } catch { rule = 'other'; }
    const withN = vars ? { ...vars, n: vars.n ?? count } : { n: count };
    // Exact plural form first, then the generic "other" form, then the legacy unsuffixed counter key.
    const candidates = [`${key}.${rule}`, `${key}.other`, key];
    for (const k of candidates) {
      const template = table[k] ?? publicTable(lang)[k] ?? PUBLIC_MESSAGES.en[k];
      if (template !== undefined) return applyVars(template, withN);
    }
    return key;
  }, [table, lang, pluralRules]);

  const value = useMemo<I18nValue>(() => ({
    lang, locale: info.locale, setLang, t, tp, langLabel: info.label, ensureFull,
    timezone, systemTimezone, timezoneCustom, setTimezone,
  }), [lang, info.locale, info.label, setLang, t, tp, ensureFull, timezone, systemTimezone, timezoneCustom, setTimezone]);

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
