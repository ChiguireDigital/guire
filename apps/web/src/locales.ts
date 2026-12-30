export type Lang = 'es' | 'en' | 'pt' | 'fr' | 'de';

export const LANGS: { code: Lang; label: string; locale: string }[] = [
  { code: 'es', label: 'Español', locale: 'es-ES' },
  { code: 'en', label: 'English', locale: 'en-US' },
  { code: 'pt', label: 'Português (Brasil)', locale: 'pt-BR' },
  { code: 'fr', label: 'Français', locale: 'fr-FR' },
  { code: 'de', label: 'Deutsch', locale: 'de-DE' },
];

/** Every full locale table is a lazy chunk; the public entry only carries the small login/footer subset. */
export const LOCALE_LOADERS: Record<Lang, () => Promise<{ default: Record<string, string> }>> = {
  es: () => import('./locales/es'),
  en: () => import('./locales/en'),
  pt: () => import('./locales/pt'),
  fr: () => import('./locales/fr'),
  de: () => import('./locales/de'),
};
