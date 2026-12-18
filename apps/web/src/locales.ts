import es from './locales/es';

export type Lang = 'es' | 'en' | 'pt' | 'fr' | 'de';

export const LANGS: { code: Lang; label: string; locale: string }[] = [
  { code: 'es', label: 'Español', locale: 'es-PE' },
  { code: 'en', label: 'English', locale: 'en-US' },
  { code: 'pt', label: 'Português (Brasil)', locale: 'pt-BR' },
  { code: 'fr', label: 'Français', locale: 'fr-FR' },
  { code: 'de', label: 'Deutsch', locale: 'de-DE' },
];

/** El español va en el paquete principal; el resto de idiomas se cargan bajo demanda. */
export const MESSAGES_ES: Record<string, string> = es;

export const LOCALE_LOADERS: Record<Exclude<Lang, 'es'>, () => Promise<{ default: Record<string, string> }>> = {
  en: () => import('./locales/en'),
  pt: () => import('./locales/pt'),
  fr: () => import('./locales/fr'),
  de: () => import('./locales/de'),
};
