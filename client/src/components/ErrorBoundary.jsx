import React from 'react';
import { withTranslation } from 'react-i18next';

class ErrorBoundaryInner extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error, errorInfo) {
    if (import.meta.env.DEV) {
      console.error('Screen boundary caught error:', error, errorInfo);
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
    if (typeof this.props.onRetry === 'function') {
      this.props.onRetry();
    }
  };

  render() {
    const { t } = this.props;
    if (this.state.hasError) {
      return (
        <div className="min-h-[320px] flex items-center justify-center p-6 bg-sand-50">
          <div className="max-w-md w-full rounded-card border border-sand-200 bg-surface p-6 text-center space-y-4 shadow-soft">
            <h2 className="text-lg font-bold text-ink-900">
              {t('errorBoundary.title')}
            </h2>
            <p className="text-sm text-ink-600">
              {t('errorBoundary.message')}
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="min-h-[44px] px-4 rounded bg-brand-700 hover:bg-brand-800 text-surface text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                {t('common.retry')}
              </button>
              <a
                href="/"
                className="inline-flex items-center min-h-[44px] px-4 rounded border border-sand-200 bg-sand-100 hover:bg-sand-200 text-ink-900 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
              >
                {t('errorBoundary.homeBtn')}
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const ErrorBoundary = withTranslation()(ErrorBoundaryInner);
