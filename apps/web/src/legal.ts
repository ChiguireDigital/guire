/**
 * Güire legal + support constants (web pages and in-app links).
 * The legal documents are published in Spanish (official version, Peru); the UI chrome is localized.
 */
export const SITE_URL = 'https://guire.app';
export const SITE_HOST = 'guire.app';
export const SUPPORT_EMAIL = 'soporte@guire.app';
export const LEGAL_UPDATED = '29/12/2026';
export const LEGAL_UPDATED_LONG = '29 de diciembre de 2026';

export const LEGAL_PATHS = {
  privacy: '/privacidad',
  terms: '/terminos',
  claims: '/libro-reclamaciones',
  support: '/soporte',
} as const;
export type LegalDoc = keyof typeof LEGAL_PATHS;

export const LEGAL_PROVIDER = {
  name: 'MAYORA MARTINEZ DIEGO ALEJANDRO',
  tradeName: 'Güire',
  ruc: '15616569985',
  address: 'Lima, Perú',
  email: SUPPORT_EMAIL,
  site: SITE_URL,
} as const;

export const CLAIM_SERVICE = 'Güire — servicio web y aplicación de escritorio';
export const CLAIM_AMOUNT = 'S/ 0.00 (servicio gratuito)';
export const CLAIM_DEADLINE_TEXT = 'quince (15) días hábiles improrrogables';
