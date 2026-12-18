export type UpdateErrorKind = 'signature' | 'network' | 'other';

/**
 * Classifies an updater error into a user-facing category. The Tauri updater surfaces raw reqwest
 * messages such as "error sending request for url (https://github.com/...)" or manifest errors such
 * as "Could not fetch a valid release JSON from the remote"; those must never be shown verbatim.
 */
export function updateErrorKind(raw: string): UpdateErrorKind {
  const s = String(raw || '').replace(/^Error:\s*/i, '').trim();
  if (/signature|firma|verify|verification|invalid key/i.test(s)) return 'signature';
  if (
    /network|fetch|dns|connect|timed? ?out|timeout|offline|unreachable|sending request|request failed|error sending|failed to lookup|lookup host|tls|ssl|certificate|reset by peer|connection reset|refused|broken pipe|unexpected eof|\beof\b|too many redirects|status code|release json|invalid release|response body|builder error|http error/i.test(s)
  ) {
    return 'network';
  }
  return 'other';
}

export function updateErrorMessage(raw: string, t: (key: string) => string): string {
  switch (updateErrorKind(raw)) {
    case 'signature': return t('update.errSignature');
    case 'network': return t('update.errNetwork');
    default: return t('update.errRetry');
  }
}
