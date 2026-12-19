export type UpdatePhase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'update-available' | 'downloading' | 'restarting' | 'error';

export type UpdateState = {
  phase: UpdatePhase;
  version?: string | null;
  progress?: number | null;
  error?: string | null;
  checkedAt?: number;
  /** Release notes from the updater manifest (update.body). */
  notes?: string | null;
};

type TFunc = (key: string, vars?: Record<string, string | number>) => string;

/** Background updater polling: first check shortly after launch, then every 5 minutes. */
export const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
export const UPDATE_CHECK_INITIAL_DELAY_MS = 4000;

export function updateButtonLabel(state: UpdateState, t: TFunc): string {
  switch (state.phase) {
    case 'checking': return t('update.checking');
    case 'up-to-date': return t('update.upToDate');
    case 'available': return t('update.available', { version: state.version || '' });
    case 'update-available': return t('update.availableReady');
    case 'downloading': return state.progress ? t('update.downloadingPct', { n: state.progress }) : t('update.downloading');
    case 'restarting': return t('update.restarting');
    case 'error': return t('update.retry');
    default: return t('update.update');
  }
}

export function updateStatusText(state: UpdateState, t: TFunc): string {
  switch (state.phase) {
    case 'checking': return t('update.statusChecking');
    case 'up-to-date': return t('update.statusUpToDate', { version: state.version || '' });
    case 'available': return t('update.statusAvailable', { version: state.version || '' });
    case 'update-available': return t('update.statusAvailableReady', { version: state.version || '' });
    case 'downloading': return t('update.statusDownloading', { version: state.version || '' });
    case 'restarting': return t('update.statusRestarting');
    case 'error': return state.error || t('update.errDefault');
    default: return t('update.statusIdle');
  }
}

/**
 * Applies the result of a silent background check. It never interrupts a manual flow
 * (checking, transient available, downloading, restarting); otherwise a newer release leaves
 * the updater in the persistent 'update-available' state until the user clicks to install.
 */
export function resolveAutoCheckState(
  prev: UpdateState,
  remoteVersion: string | null,
  currentVersion: string,
  now = Date.now(),
  notes: string | null = null,
): UpdateState {
  if (prev.phase === 'checking' || prev.phase === 'available' || prev.phase === 'downloading' || prev.phase === 'restarting') {
    return prev;
  }
  if (remoteVersion) {
    if (prev.phase === 'update-available' && prev.version === remoteVersion) {
      return { ...prev, checkedAt: now, ...(notes ? { notes } : {}) };
    }
    return { phase: 'update-available', version: remoteVersion, checkedAt: now, notes };
  }
  return { phase: 'up-to-date', version: currentVersion, checkedAt: now };
}
