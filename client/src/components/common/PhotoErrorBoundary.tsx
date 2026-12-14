import React from 'react';
import i18n from '../../lib/i18n';
import { Button } from '../ui';

interface PhotoErrorBoundaryProps {
  children: React.ReactNode;
  onReset?: () => void;
}

interface PhotoErrorBoundaryState {
  hasError: boolean;
}

/**
 * Isolates bill-photo preview/processing failures so the surrounding expense form
 * stays interactive and never reloads or crashes the page.
 */
export class PhotoErrorBoundary extends React.Component<
  PhotoErrorBoundaryProps,
  PhotoErrorBoundaryState
> {
  state: PhotoErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PhotoErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(err: unknown): void {
    console.error('[PhotoErrorBoundary]', err);
  }

  private handleReset = () => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-900"
        >
          <p className="font-medium">{i18n.t('expensesPage.photoTooLargeToProcess')}</p>
          <Button type="button" size="sm" variant="secondary" onClick={this.handleReset}>
            {i18n.t('ui.removePhoto')}
          </Button>
        </div>
      );
    }

    return this.props.children;
  }
}
