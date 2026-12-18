import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { setFormatLocale } from './format';
import { LANGS, LOCALE_LOADERS, MESSAGES_EN } from './locales';
import type { Lang } from './locales';

export { LANGS };
export type { Lang };

type TFunc = (key: string, vars?: Record<string, string | number>) => string;

type I18nValue = {
  lang: Lang;
  locale: string;
  setLang: (lang: Lang) => void;
  t: TFunc;
  langLabel: string;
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

/** The backend stores the language independently of the random localhost port used on each launch. */
async function fetchPrefLang(): Promise<Lang | null> {
  try {
    const r = await fetch('/api/prefs', { cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    return isValidLang(d?.language) ? d.language : null;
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

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  const [table, setTable] = useState<Record<string, string>>(MESSAGES_EN);
  const [ready, setReady] = useState(false);
  const info = LANGS.find((l) => l.code === lang) || LANGS[0];

  useEffect(() => {
    let alive = true;
    (async () => {
      // Saved preference (default English for fresh installs; existing installs keep Spanish) wins over localStorage.
      const serverLang = await fetchPrefLang();
      const next = serverLang || localLang();
      const tab = await loadTable(next);
      if (!alive) return;
      const found = LANGS.find((l) => l.code === next) || LANGS[0];
      setFormatLocale(found.locale);
      setTable(tab);
      setLangState(next);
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

  const t = useCallback<TFunc>((key, vars) => {
    const template = table[key] ?? MESSAGES_EN[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
  }, [table]);

  const value = useMemo<I18nValue>(() => ({
    lang, locale: info.locale, setLang, t, langLabel: info.label,
  }), [lang, info.locale, info.label, setLang, t]);

  if (!ready) {
    return <div className="full-loader"><span className="spinner" /></div>;
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useI18n used outside I18nProvider');
  return ctx;
}
