import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Box, CircularProgress, Stack, Typography } from '@mui/material';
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
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'background.default',
        }}
      >
        <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
          <CircularProgress size={32} />
          <Typography variant="caption" color="text.secondary">
            Oturum ve yetki doğrulanıyor...
          </Typography>
        </Stack>
      </Box>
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
        <PreviewFloatingBadge />
        <SuperAdminView key={previewTarget?.key ?? 'real-admin'} />
      </>
    );
  }

  return (
    <>
      <PreviewFloatingBadge />
      <HybridUserView key={previewTarget?.key ?? 'real-user'} />
    </>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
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
      </ErrorBoundary>
    </ThemeProvider>
  );
}

export default App;
