type TFn = (key: string, vars?: Record<string, string | number>) => string;

const CODE_KEYS: Record<string, string> = {
  auth_required: 'errors.sessionExpired',
  unauthorized: 'errors.sessionExpired',
  forbidden: 'errors.forbidden',
  not_found: 'errors.notFound',
  friend_not_found: 'errors.notFound',
  private_profile: 'errors.privateProfile',
  payload_too_large: 'errors.tooLarge',
  rate_limited: 'errors.rateLimited',
  cloud_unlinked: 'errors.cloudUnlinked',
  friends_unavailable: 'errors.network',
  invalid_input: 'errors.invalidInput',
  invalid_timezone: 'errors.invalidInput',
  invalid_language: 'errors.invalidInput',
  conflict: 'errors.conflict',
  server_error: 'errors.server',
  timeout: 'errors.timeout',
  network: 'errors.network',
  tierlist_share_not_found: 'playground.tierlists.redeemInvalid',
  reauth_required: 'settings.backupReauthRequired',
  backup_owner_only: 'settings.backupOwnerOnly',
  backup_confirm_required: 'settings.backupConfirmRequired',
  unsupported_media_type: 'errors.invalidInput',
};

/**
 * Maps an API/network failure to a localized message instead of showing raw backend text
 * (for example "Not authenticated", "Failed to fetch" or "Error 502").
 * Uses the stable backend `code` first, then the HTTP status, then the caller's fallback key.
 */
export function errorText(e: any, t: TFn, fallbackKey = 'errors.unknown'): string {
  if (!e) return t(fallbackKey);
  if (e.timeout) return t('errors.timeout');
  if (e.network) return t('errors.network');
  const code = String(e.code || '');
  if (code && CODE_KEYS[code]) return t(CODE_KEYS[code]);
  const status = Number(e.status || 0);
  if (status === 401) return t('errors.sessionExpired');
  if (status === 403) return t('errors.forbidden');
  if (status === 404) return t('errors.notFound');
  if (status === 413) return t('errors.tooLarge');
  if (status === 429) return t('errors.rateLimited');
  if (status >= 500) return t('errors.server');
  if (status === 408) return t('errors.timeout');
  return t(fallbackKey);
}

/** Backwards-compatible wrapper used by pages that already pass a context-specific fallback key. */
export function friendlyError(e: any, t: TFn, fallbackKey = 'common.error'): string {
  return errorText(e, t, fallbackKey);
}
