import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { isSupabaseConfigured } from './lib/supabase';
import { ConfigErrorScreen, LoginScreen, UnauthorizedScreen } from './components/AuthScreens';
import { SuperAdminView } from './components/SuperAdminView';
import { CaptainView } from './components/CaptainView';
import { MemberView } from './components/MemberView';
import { PreviewFloatingBadge } from './components/PreviewModeUI';

function AppContent() {
  const { session, profile, previewTarget, loading } = useAuth();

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

  if (!profile || profile.role === 'unauthorized') {
    return <UnauthorizedScreen />;
  }

  if (profile.role === 'super_admin') {
    return <SuperAdminView />;
  }

  if (profile.role === 'captain') {
    return (
      <>
        <CaptainView key={previewTarget?.key ?? 'real-captain'} />
        <PreviewFloatingBadge />
      </>
    );
  }

  return (
    <>
      <MemberView key={previewTarget?.key ?? 'real-member'} />
      <PreviewFloatingBadge />
    </>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <HashRouter>
            <Routes>
              <Route path="/" element={<AppContent />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </HashRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
