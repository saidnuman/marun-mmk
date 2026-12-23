import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { isSupabaseConfigured } from './lib/supabase';
import { ConfigErrorScreen, LoginScreen, UnauthorizedScreen } from './components/AuthScreens';
import { SuperAdminView } from './components/SuperAdminView';
import { HybridUserView } from './components/HybridUserView';
import { PreviewFloatingBadge } from './components/PreviewModeUI';
import { ErrorBoundary } from './components/ErrorBoundary';

function AppContent() {
  const { session, capabilities, previewTarget, loading } = useAuth();

  if (!isSupabaseConfigured) {
    return <ConfigErrorScreen />;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center space-y-2">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-700 dark:border-t-sky-400" />
          <p className="text-xs text-slate-500 dark:text-slate-400">Oturum ve yetki doğrulanıyor...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  if (!capabilities || !capabilities.is_authorized) {
    return <UnauthorizedScreen />;
  }

  if (capabilities.is_any_super_admin) {
    return (
      <>
        <SuperAdminView key={previewTarget?.key ?? 'real-admin'} />
        <PreviewFloatingBadge />
      </>
    );
  }

  return (
    <>
      <HybridUserView key={previewTarget?.key ?? 'real-user'} />
      <PreviewFloatingBadge />
    </>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <HashRouter>
              <Routes>
                <Route path="/" element={<AppContent />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </HashRouter>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
