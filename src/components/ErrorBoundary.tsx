import { Component, ErrorInfo, ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Beklenmeyen bir hata oluştu.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('UNDERCITY runtime error:', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0a0b0e] p-6 text-[#f2f2ee]">
          <div className="hud-panel-solid w-full max-w-md rounded-[4px] p-6 sm:p-8 text-center">
            <h1 className="uc-metallic-text font-display text-3xl font-bold tracking-[0.14em]">
              UNDERCITY
            </h1>
            <div className="mx-auto mt-3 h-[2px] w-16 bg-[#E53945]" />
            <h2 className="mt-5 font-display text-base sm:text-lg font-semibold text-[#f2f2ee]">
              Arayüzde bir sorun oluştu
            </h2>
            <p className="mt-2 text-xs sm:text-sm text-[#aeb5be] leading-relaxed">
              Oyun güvenli şekilde durduruldu. Sayfayı yenileyerek kaldığın yerden devam edebilirsin.
            </p>
            {this.state.message && (
              <p className="mt-3 text-[11px] font-mono-num text-[#aeb5be]/75 break-words border-t border-white/10 pt-3">
                {this.state.message}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-[3px] bg-[#E53945] px-6 font-display text-sm font-semibold tracking-[0.08em] text-[#f2f2ee] transition-colors hover:bg-[#c82b36] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f2f2ee] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Sayfayı Yenile</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
