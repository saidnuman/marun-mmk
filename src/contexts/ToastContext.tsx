import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, Send, X } from 'lucide-react';
import { useAuth } from './AuthContext';
import { ReportErrorToFounderModal } from '../components/ReportErrorToFounderModal';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
  reported?: boolean;
}

interface ToastContextValue {
  showToast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [reportingToast, setReportingToast] = useState<ToastItem | null>(null);

  const canReportErrors =
    Boolean(profile) &&
    profile?.role !== 'unauthorized' &&
    !profile?.is_founder &&
    (profile?.email ?? '').toLowerCase() !== 'saidnumancaliskan1@gmail.com';

  const showToast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, variant, reported: false }]);
    const duration = variant === 'error' ? 9500 : variant === 'warning' ? 7500 : 4800;
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const dismiss = (id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm shadow-lg transition-all ${
              t.variant === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-100'
                : t.variant === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/90 dark:text-rose-100'
                  : t.variant === 'warning'
                    ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/95 dark:text-amber-100'
                    : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
            }`}
          >
            {t.variant === 'success' && (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            )}
            {t.variant === 'error' && (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            )}
            {t.variant === 'warning' && (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            )}
            {t.variant === 'info' && (
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
            )}
            <div className="flex-1 min-w-0 space-y-1.5">
              <span className="block leading-snug">{t.message}</span>
              {t.variant === 'error' && canReportErrors && (
                <button
                  type="button"
                  disabled={t.reported}
                  onClick={() => setReportingToast(t)}
                  className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
                >
                  <Send className="h-3 w-3" />
                  {t.reported ? 'Kurucu Admine İletildi ✓' : 'Hatayı Kurucu Admine İlet'}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
              aria-label="Kapat"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {reportingToast && (
        <ReportErrorToFounderModal
          mode="system_error"
          payload={{
            operation: 'Uygulama İşlemi',
            errorMessage: reportingToast.message,
          }}
          onClose={() => setReportingToast(null)}
          onSent={() => {
            const targetId = reportingToast.id;
            setToasts((prev) =>
              prev.map((item) => (item.id === targetId ? { ...item, reported: true } : item)),
            );
          }}
        />
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
