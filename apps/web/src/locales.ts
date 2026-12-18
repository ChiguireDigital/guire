import en from './locales/en';

export type Lang = 'es' | 'en' | 'pt' | 'fr' | 'de';

export const LANGS: { code: Lang; label: string; locale: string }[] = [
  { code: 'es', label: 'Español', locale: 'es-PE' },
  { code: 'en', label: 'English', locale: 'en-US' },
  { code: 'pt', label: 'Português (Brasil)', locale: 'pt-BR' },
  { code: 'fr', label: 'Français', locale: 'fr-FR' },
  { code: 'de', label: 'Deutsch', locale: 'de-DE' },
];

/** English is bundled with the main package (default UI language); the other languages load on demand. */
export const MESSAGES_EN: Record<string, string> = en;

export const LOCALE_LOADERS: Record<Exclude<Lang, 'en'>, () => Promise<{ default: Record<string, string> }>> = {
  es: () => import('./locales/es'),
  pt: () => import('./locales/pt'),
  fr: () => import('./locales/fr'),
  de: () => import('./locales/de'),
};
