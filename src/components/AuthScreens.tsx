import {
  Alert,
  Box,
  Button,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import BuildOutlinedIcon from '@mui/icons-material/BuildOutlined';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import GppBadOutlinedIcon from '@mui/icons-material/GppBadOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

export function ConfigErrorScreen() {
  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 3,
        bgcolor: 'background.default',
      }}
    >
      <Paper sx={{ maxWidth: 480, width: '100%', p: 3.5 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.5, color: 'warning.main' }}>
          <BuildOutlinedIcon />
          <Typography variant="h6" color="text.primary">
            Supabase Yapılandırması Eksik
          </Typography>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.7 }}>
          Uygulama gerçek Supabase bağlantısı gerektirir. Lütfen proje kök dizininde{' '}
          <Box component="code" sx={{ px: 0.75, py: 0.25, bgcolor: 'action.hover', borderRadius: 1 }}>
            .env
          </Box>{' '}
          dosyası oluşturup{' '}
          <Box component="code" sx={{ px: 0.75, py: 0.25, bgcolor: 'action.hover', borderRadius: 1 }}>
            VITE_SUPABASE_URL
          </Box>{' '}
          ve{' '}
          <Box component="code" sx={{ px: 0.75, py: 0.25, bgcolor: 'action.hover', borderRadius: 1 }}>
            VITE_SUPABASE_ANON_KEY
          </Box>{' '}
          değişkenlerini tanımlayın.
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
          Adım adım kurulum talimatları için <strong>SETUP.md</strong> dosyasına bakın.
        </Typography>
      </Paper>
    </Box>
  );
}

export function LoginScreen() {
  const { signInWithGoogle, error } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        p: 3,
        bgcolor: 'background.default',
        position: 'relative',
      }}
    >
      <Tooltip title={theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}>
        <IconButton
          onClick={toggleTheme}
          aria-label="Tema Değiştir"
          sx={{
            position: 'absolute',
            top: 16,
            right: 16,
            border: 1,
            borderColor: 'divider',
            bgcolor: 'background.paper',
          }}
        >
          {theme === 'dark' ? <LightModeOutlinedIcon fontSize="small" /> : <DarkModeOutlinedIcon fontSize="small" />}
        </IconButton>
      </Tooltip>

      <Paper sx={{ width: '100%', maxWidth: 420, p: 4 }}>
        <Stack spacing={1.5} sx={{ alignItems: 'center', textAlign: 'center' }}>
          <Box
            component="img"
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt="MMK Logo"
            sx={{ width: 64, height: 64, objectFit: 'contain', mb: 0.5 }}
          />
          <Typography variant="h6" sx={{ lineHeight: 1.35 }}>
            Marmara Üniversitesi Mekatronik Mühendisliği Kulübü
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Takım Koordine Yönetim Paneli
          </Typography>
        </Stack>

        <Stack spacing={2.5} sx={{ mt: 4 }}>
          <Button
            fullWidth
            variant="outlined"
            size="large"
            onClick={() => void signInWithGoogle()}
            startIcon={
              <Box component="svg" sx={{ width: 20, height: 20 }} viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </Box>
            }
            sx={{
              py: 1.25,
              borderColor: 'divider',
              color: 'text.primary',
              '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' },
            }}
          >
            Google ile Giriş Yap
          </Button>

          {error && <Alert severity="error">{error}</Alert>}

          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 1,
              px: 2,
              py: 1.25,
              borderRadius: 1,
              border: 1,
              borderColor: 'divider',
              bgcolor: 'background.default',
            }}
          >
            <VerifiedUserOutlinedIcon fontSize="small" color="success" />
            <Typography variant="caption" color="text.secondary">
              Verileriniz uçtan uca koruma altındadır.
            </Typography>
          </Box>

          <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
            Yalnızca kulüp kayıtlarında tanımlı Google hesapları erişebilir.
          </Typography>
        </Stack>
      </Paper>
    </Box>
  );
}

export function UnauthorizedScreen() {
  const { profile, session, signOut } = useAuth();
  const email = profile?.email || session?.user?.email || '';

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 3,
        bgcolor: 'background.default',
      }}
    >
      <Paper sx={{ maxWidth: 420, width: '100%', p: 4, textAlign: 'center', borderColor: 'error.main' }}>
        <Stack spacing={2} sx={{ alignItems: 'center' }}>
          <Box
            sx={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'error.main',
              color: '#fff',
              opacity: 0.9,
            }}
          >
            <GppBadOutlinedIcon />
          </Box>
          <Typography variant="h6">Yetkisiz Erişim</Typography>
          <Typography variant="body2" color="text.secondary">
            <Box component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
              {email}
            </Box>{' '}
            adresi sistemde herhangi bir yönetici veya takım kaydıyla eşleşmiyor.
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Erişim talebi için takım kaptanınız veya MMK Süper Admin ile iletişime geçiniz.
          </Typography>
          <Button
            variant="contained"
            startIcon={<LogoutIcon fontSize="small" />}
            onClick={() => void signOut()}
            sx={{ mt: 1 }}
          >
            Farklı Hesapla Giriş Yap
          </Button>
        </Stack>
      </Paper>
    </Box>
  );
}
