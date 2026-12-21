import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { safeLog } from '../config/env';

interface ErrorBoundaryProps {
  children: ReactNode;
  scope?: 'APP' | 'TAB';
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return (
    /ChunkLoadError/i.test(msg) ||
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Loading chunk \d+ failed/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
}

/**
 * Obsidian Steel ErrorBoundary:
 * - Błąd w jednej zakładce nie blokuje pozostałych (resetKey).
 * - Rozpoznaje błąd ładowania chunku i oferuje przeładowanie bez czyszczenia Dexie.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    safeLog('error', `Błąd renderowania (${this.props.scope ?? 'TAB'})`, error.name);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false, isChunkError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    const isApp = this.props.scope === 'APP';
    const title = this.state.isChunkError
      ? 'Wykryto aktualizację aplikacji'
      : isApp
        ? 'Nieoczekiwany błąd ekranu'
        : 'Błąd w bieżącej zakładce';
    const desc = this.state.isChunkError
      ? 'Przeglądarka nie mogła wczytać nowszej części aplikacji. Przeładuj stronę — dane zapisane lokalnie pozostaną bezpieczne.'
      : isApp
        ? 'Przeładuj aplikację, aby wznowić pracę. Zapisane lokalnie dane nie zostaną usunięte.'
        : 'Pozostałe zakładki działają poprawnie. Możesz spróbować odświeżyć ten widok lub przełączyć zakładkę.';

    return (
      <div
        className={
          isApp
            ? 'min-h-screen bg-[#0B0E12] text-[#E3E8EF] flex items-center justify-center p-4'
            : 'p-4'
        }
        role="alert"
      >
        <div className="w-full max-w-md rounded-2xl bg-[#141920] border border-[#E06C6C]/45 p-5 space-y-3.5">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-[#E06C6C] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold text-[#E3E8EF]">{title}</h2>
              <p className="text-[13px] text-[#97A3B4] leading-relaxed">{desc}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-semibold flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Przeładuj aplikację</span>
            </button>
            {!isApp && !this.state.isChunkError && (
              <button
                type="button"
                onClick={this.handleReset}
                className="min-h-[44px] px-4 rounded-xl bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] text-[13px] font-semibold"
              >
                Spróbuj ponownie
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

let rejectionBound = false;

/**
 * Globalny listener unhandledrejection bez logowania PII.
 */
export function registerSafeGlobalErrorHandlers(): void {
  if (rejectionBound || typeof window === 'undefined') return;
  rejectionBound = true;
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const tag = isChunkLoadError(reason)
      ? 'ChunkLoadError'
      : reason instanceof Error
        ? reason.name
        : 'UnhandledRejection';
    safeLog('warn', `Nieobsłużone odrzucenie obietnicy: ${tag}`);
  });
}
