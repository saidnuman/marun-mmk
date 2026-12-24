import React, { createContext, useCallback, useContext, useState } from 'react';
import { Alert, Button, Snackbar, Stack } from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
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
      <Snackbar
        open={toasts.length > 0}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        sx={{ maxWidth: 440, width: { xs: 'calc(100vw - 32px)', sm: 'auto' } }}
      >
        <Stack spacing={1} sx={{ width: '100%' }}>
          {toasts.map((t) => (
            <Alert
              key={t.id}
              severity={t.variant}
              variant="filled"
              onClose={() => dismiss(t.id)}
              sx={{
                width: '100%',
                alignItems: 'flex-start',
                boxShadow: 2,
              }}
            >
              <Stack spacing={1}>
                <span>{t.message}</span>
                {t.variant === 'error' && canReportErrors && (
                  <Button
                    size="small"
                    variant="contained"
                    color="warning"
                    disabled={t.reported}
                    startIcon={<SendIcon fontSize="small" />}
                    onClick={() => setReportingToast(t)}
                    sx={{ alignSelf: 'flex-start', fontSize: '0.72rem', py: 0.4 }}
                  >
                    {t.reported ? 'Kurucu Admine İletildi ✓' : 'Hatayı Kurucu Admine İlet'}
                  </Button>
                )}
              </Stack>
            </Alert>
          ))}
        </Stack>
      </Snackbar>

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
