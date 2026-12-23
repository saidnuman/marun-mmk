import React from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Send } from 'lucide-react';
import { submitErrorFeedbackReport } from '../lib/api';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
  reporting: boolean;
  reported: boolean;
  reportError: string | null;
  extraNote: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
      reporting: false,
      reported: false,
      reportError: null,
      extraNote: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Beklenmeyen bir uygulama hatası oluştu.',
      errorStack: (error?.stack || '').slice(0, 1000),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const compStack = (info?.componentStack || '').slice(0, 500);
    if (compStack) {
      this.setState((prev) => ({
        errorStack: `${prev.errorStack}\n${compStack}`.trim().slice(0, 1400),
      }));
    }
    console.error('MMK ErrorBoundary caught error:', error, info);
  }

  handleReport = async () => {
    if (this.state.reporting || this.state.reported) return;
    try {
      this.setState({ reporting: true, reportError: null });
      const details = [
        `[UYGULAMA ÇÖKMESİ — ErrorBoundary]`,
        `Tarih: ${new Date().toLocaleString('tr-TR')}`,
        `Hata: ${this.state.errorMessage}`,
        this.state.errorStack ? `Detay:\n${this.state.errorStack}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 1500);

      await submitErrorFeedbackReport({
        reportType: 'system_error',
        contextPage: 'Uygulama Çökmesi (ErrorBoundary)',
        errorDetails: details,
        userNote: this.state.extraNote.trim() || null,
      });
      this.setState({ reported: true });
    } catch (err) {
      this.setState({
        reportError:
          err instanceof Error
            ? err.message
            : 'Hata Kurucu Admine iletilemedi (Kurucu hesabıysanız veya oturum kapalıysa gönderilemez).',
      });
    } finally {
      this.setState({ reporting: false });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
        <div className="w-full max-w-lg rounded-2xl border border-rose-200 bg-white p-6 shadow-xl dark:border-rose-900/70 dark:bg-slate-900 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-950/70 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900 dark:text-white">
                Beklenmeyen Bir Hata Oluştu
              </h1>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Uygulama ekranı yüklenirken beklenmeyen bir sorunla karşılaşıldı. Sayfayı yenileyebilir veya
                hatayı doğrudan Kurucu Admine iletebilirsiniz.
              </p>
            </div>
          </div>

          <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-rose-800 dark:border-slate-800 dark:bg-slate-950 dark:text-rose-300">
            {this.state.errorMessage}
          </pre>

          {!this.state.reported && (
            <textarea
              rows={2}
              maxLength={500}
              value={this.state.extraNote}
              onChange={(e) => this.setState({ extraNote: e.target.value })}
              placeholder="İsteğe bağlı: Hatadan hemen önce ne yapıyordunuz?"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          )}

          {this.state.reportError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{this.state.reportError}</p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={this.state.reporting || this.state.reported}
              onClick={() => void this.handleReport()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {this.state.reported ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Kurucu Admine İletildi ✓
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  {this.state.reporting ? 'İletiliyor...' : 'Hatayı Kurucu Admine İlet'}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sayfayı Yenile
            </button>
          </div>
        </div>
      </div>
    );
  }
}
