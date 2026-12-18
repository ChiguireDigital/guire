import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { setFormatLocale } from './format';
import { LANGS, LOCALE_LOADERS, MESSAGES_ES } from './locales';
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
const tables = new Map<Lang, Record<string, string>>([['es', MESSAGES_ES]]);

function detectLang(): Lang {
  try {
    const saved = window.localStorage.getItem('guire_lang');
    if (saved && LANGS.some((l) => l.code === saved)) return saved as Lang;
  } catch { /* noop */ }
  return 'es';
}

async function loadTable(lang: Lang): Promise<Record<string, string>> {
  const cached = tables.get(lang);
  if (cached) return cached;
  try {
    const mod = await LOCALE_LOADERS[lang as Exclude<Lang, 'es'>]();
    tables.set(lang, mod.default);
    return mod.default;
  } catch {
    return MESSAGES_ES;
  }
}

const initialLang = detectLang();
const initialInfo = LANGS.find((l) => l.code === initialLang) || LANGS[0];
setFormatLocale(initialInfo.locale);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [table, setTable] = useState<Record<string, string>>(() => tables.get(initialLang) || MESSAGES_ES);
  const [ready, setReady] = useState<boolean>(() => tables.has(initialLang));
  const info = LANGS.find((l) => l.code === lang) || LANGS[0];

  useEffect(() => {
    let alive = true;
    if (!tables.has(initialLang)) {
      loadTable(initialLang).then((tab) => {
        if (!alive) return;
        setTable(tab);
        setReady(true);
      });
    }
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    try { window.localStorage.setItem('guire_lang', lang); } catch { /* noop */ }
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    const found = LANGS.find((l) => l.code === next);
    if (!found) return;
    setFormatLocale(found.locale);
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
    const template = table[key] ?? MESSAGES_ES[key] ?? key;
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
  if (!ctx) throw new Error('useI18n fuera de I18nProvider');
  return ctx;
}
