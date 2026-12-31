import React from 'react';
import { RefreshCw, AlertTriangle, Trash2 } from 'lucide-react';
import { reportClientError } from '../utils/errorReporting';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare props: Readonly<ErrorBoundaryProps>;
  declare state: ErrorBoundaryState;
  declare setState: (state: Partial<ErrorBoundaryState>) => void;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    reportClientError(error, {
      stage: 'ErrorBoundary',
      componentStack: errorInfo?.componentStack || '',
      level: 'error',
    });
    console.error(
      JSON.stringify({
        level: 'error',
        endpoint: 'react-ui',
        stage: 'ErrorBoundary',
        err: error?.message || String(error),
        stack: (errorInfo?.componentStack || '').slice(0, 320),
        ts: new Date().toISOString(),
      })
    );
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      sessionStorage.clear();
      if ('indexedDB' in window) {
        window.indexedDB.deleteDatabase('travel-moods-cache-v1');
      }
    } catch {
      // Ignore cleanup errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] w-full bg-[#121212] text-white flex flex-col items-center justify-center px-6 py-10 text-center">
        <div className="w-14 h-14 rounded-full bg-white/10 flex items-center justify-center mb-5 text-[#1ed760]">
          <AlertTriangle className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight mb-2">Something went wrong</h1>
        <p className="text-sm text-[#b3b3b3] max-w-sm leading-relaxed mb-6">
          Travel Moods encountered an unexpected screen error. Your offline downloads and liked songs are safe.
        </p>
        {this.state.message && (
          <p className="text-xs font-mono text-white/50 bg-black/40 border border-white/10 rounded-lg px-3 py-2 max-w-md mb-6 break-words">
            {this.state.message}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={this.handleReload}
            className="px-6 py-2.5 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-sm font-bold inline-flex items-center gap-2 cursor-pointer active:scale-95 transition-transform"
          >
            <RefreshCw className="w-4 h-4" />
            Reload App
          </button>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-5 py-2.5 rounded-full border border-white/25 hover:border-white text-white text-sm font-semibold cursor-pointer active:scale-95 transition-transform"
          >
            Try Again
          </button>
          <button
            type="button"
            onClick={this.handleResetAndReload}
            className="px-4 py-2.5 rounded-full text-[#b3b3b3] hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Reset Cache &amp; Reload
          </button>
        </div>
      </div>
    );
  }
}
