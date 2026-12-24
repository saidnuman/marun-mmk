import {
  AppBar,
  Badge,
  Box,
  Button,
  Chip,
  FormControl,
  IconButton,
  MenuItem,
  Select,
  Stack,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import type { Team } from '../types/database';

interface NavbarProps {
  pendingCount?: number;
  onOpenNotifications?: () => void;
  onOpenPreviewPicker?: () => void;
  teamsForSwitcher?: Team[];
  selectedTeamId?: string;
  onSelectTeam?: (teamId: string) => void;
  teamRoleBadges?: Record<string, string>;
  activeRoleOverride?: 'captain' | 'member';
}

export function Navbar({
  pendingCount = 0,
  onOpenNotifications,
  onOpenPreviewPicker,
  teamsForSwitcher,
  selectedTeamId,
  onSelectTeam,
  teamRoleBadges,
  activeRoleOverride,
}: NavbarProps) {
  const { capabilities, profile, realProfile, isPreviewMode, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const effectiveRole = activeRoleOverride ?? profile?.role;
  const adminExtraHat =
    effectiveRole === 'super_admin' && (capabilities?.captain_team_ids?.length ?? 0) > 0
      ? ' + Kaptan'
      : effectiveRole === 'super_admin' && (capabilities?.member_team_ids?.length ?? 0) > 0
        ? ' + Üye'
        : '';
  const roleLabel =
    effectiveRole === 'super_admin'
      ? profile?.is_founder
        ? 'Kurucu Süper Admin'
        : profile?.can_manage_admins
          ? `Tam Yetkili Süper Admin${adminExtraHat}`
          : `Standart Süper Admin${adminExtraHat}`
      : effectiveRole === 'captain'
        ? 'Takım Kaptanı'
        : 'Üye (Salt Okunur)';

  return (
    <AppBar
      position="sticky"
      elevation={0}
      color="inherit"
      sx={{
        borderBottom: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
      }}
    >
      <Toolbar
        sx={{
          width: '100%',
          maxWidth: 1280,
          mx: 'auto',
          px: { xs: 2, sm: 3 },
          py: 1,
          minHeight: { xs: 58, sm: 62 },
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 1.5,
        }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
          <Box
            component="img"
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt="MMK Logo"
            sx={{ width: 34, height: 34, objectFit: 'contain', flexShrink: 0 }}
          />
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700, fontSize: '0.92rem' }}>
                MMK Yönetim Paneli
              </Typography>
              <Chip
                icon={<ShieldOutlinedIcon sx={{ fontSize: 14 }} />}
                label={roleLabel}
                size="small"
                variant="outlined"
                color="primary"
                sx={{ display: { xs: 'none', sm: 'inline-flex' }, height: 22, fontSize: '0.7rem' }}
              />
            </Stack>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {profile?.full_name || profile?.email}
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {teamsForSwitcher && teamsForSwitcher.length > 1 && onSelectTeam && (
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <Select
                value={selectedTeamId ?? ''}
                onChange={(e) => onSelectTeam(e.target.value)}
                inputProps={{ 'aria-label': 'Takım Seçici' }}
                sx={{ fontSize: '0.8rem', height: 34 }}
              >
                {teamsForSwitcher.map((t) => (
                  <MenuItem key={t.id} value={t.id} sx={{ fontSize: '0.82rem' }}>
                    {t.name}
                    {teamRoleBadges?.[t.id] ? ` • ${teamRoleBadges[t.id]}` : ''}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {realProfile?.role === 'super_admin' && !isPreviewMode && onOpenPreviewPicker && (
            <Tooltip title="Bir üyenin gözünden paneli önizle">
              <Button
                variant="outlined"
                size="small"
                color="inherit"
                startIcon={<VisibilityOutlinedIcon fontSize="small" color="primary" />}
                onClick={onOpenPreviewPicker}
                sx={{ borderColor: 'divider', px: { xs: 1, sm: 1.5 }, minWidth: 'auto' }}
              >
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                  Gözüyle Gör
                </Box>
              </Button>
            </Tooltip>
          )}

          {profile?.role === 'super_admin' && onOpenNotifications && (
            <Tooltip title="Onay Bekleyenler">
              <Button
                variant="outlined"
                size="small"
                color="inherit"
                onClick={onOpenNotifications}
                startIcon={
                  <Badge badgeContent={pendingCount} color="error" max={99}>
                    <NotificationsOutlinedIcon fontSize="small" />
                  </Badge>
                }
                sx={{ borderColor: 'divider', px: { xs: 1.25, sm: 1.5 }, minWidth: 'auto' }}
              >
                <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' }, ml: 0.5 }}>
                  Onay Bekleyenler
                </Box>
              </Button>
            </Tooltip>
          )}

          <Tooltip title={theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}>
            <IconButton
              size="small"
              onClick={toggleTheme}
              aria-label="Tema Değiştir"
              sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}
            >
              {theme === 'dark' ? (
                <LightModeOutlinedIcon fontSize="small" />
              ) : (
                <DarkModeOutlinedIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>

          <Tooltip title="Çıkış Yap">
            <Button
              variant="outlined"
              size="small"
              color="inherit"
              onClick={() => void signOut()}
              startIcon={<LogoutIcon fontSize="small" />}
              sx={{ borderColor: 'divider', px: { xs: 1, md: 1.5 }, minWidth: 'auto' }}
            >
              <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                Çıkış
              </Box>
            </Button>
          </Tooltip>
        </Stack>
      </Toolbar>
    </AppBar>
  );
}
