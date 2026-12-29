import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n';
import { reportBoundaryError } from '../errorReporting';

type Props = {
  children: ReactNode;
  /** Changing this value (for example the route pathname) clears a previous error. */
  resetKey?: string;
  /** Compact layout used inside the page area (the sidebar stays visible). */
  compact?: boolean;
};

type InnerProps = Props & { t: (key: string, vars?: Record<string, string | number>) => string };

class BoundaryInner extends Component<InnerProps, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ui] render error', error, info);
    reportBoundaryError(error, info?.componentStack || '');
  }

  componentDidUpdate(prev: InnerProps) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    const { t, compact } = this.props;
    return (
      <div className={`error-fallback ${compact ? 'is-compact' : ''}`} role="alert">
        <div className="panel error-panel">
          <div className="empty">
            <div className="empty-ic"><AlertTriangle size={22} /></div>
            <div className="empty-title">{t('error.title')}</div>
            <div className="empty-text">{t('error.text')}</div>
            <div className="empty-action">
              <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
                <RefreshCw size={13} /> {t('error.reload')}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => this.setState({ error: null })}>
                <RotateCcw size={13} /> {t('common.retry')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

/** Catches render/lazy-chunk errors and shows a localized fallback instead of a blank screen. */
export default function ErrorBoundary(props: Props) {
  const { t } = useI18n();
  return <BoundaryInner {...props} t={t} />;
}
