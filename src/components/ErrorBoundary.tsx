import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getErrorMessage } from '@/lib/errors';

type Props = {
  children: ReactNode;
  /** Compact inline fallback (inside Layout) vs full-screen */
  variant?: 'page' | 'app';
  onReset?: () => void;
};

type State = {
  error: Error | null;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private reset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  private reload = () => {
    window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const message = getErrorMessage(error, 'An unexpected error occurred.');
    const full = this.props.variant !== 'page';

    return (
      <div
        className={
          full
            ? 'flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center'
            : 'flex min-h-[50vh] flex-1 flex-col items-center justify-center gap-3 bg-background px-4 text-center'
        }
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-destructive/30 bg-destructive/10 text-destructive">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">Something went wrong</h2>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" size="sm" onClick={this.reset}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Try again
          </Button>
          {full && (
            <Button type="button" size="sm" variant="outline" onClick={this.reload}>
              Reload app
            </Button>
          )}
        </div>
      </div>
    );
  }
}
