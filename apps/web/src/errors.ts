type TFn = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Maps an API/network failure to a localized message instead of showing raw backend text
 * (for example "Not authenticated" or "Failed to fetch").
 */
export function friendlyError(e: any, t: TFn, fallbackKey = 'common.error'): string {
  const status = Number(e?.status || 0);
  if (status === 401) return t('errors.sessionExpired');
  if (!status) return t('errors.network');
  if (status >= 500) return t('errors.server');
  const code = String(e?.code || '');
  const raw = String(e?.message || '');
  if (/private/i.test(code) || /private/i.test(raw)) return t('errors.privateProfile');
  return t(fallbackKey);
}
