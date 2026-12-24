import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  IconButton,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import CloseIcon from '@mui/icons-material/Close';
import HistoryIcon from '@mui/icons-material/History';
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { PREVIEW_SIMULATED_TOAST, resolveAdminChangeRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AdminChangeActionType, AdminChangeRequest, ChangeRequest } from '../types/database';

interface NotificationsDrawerProps {
  open: boolean;
  requests: ChangeRequest[];
  adminRequests?: AdminChangeRequest[];
  onClose: () => void;
  onInspect: (req: ChangeRequest) => void;
  onRefresh?: () => Promise<void>;
}

const ADMIN_ACTION_LABELS: Record<AdminChangeActionType, string> = {
  add_admin: 'Yeni Süper Admin Ekleme',
  remove_admin: 'Süper Admin Kaldırma',
  grant_full_admin: 'Tam Yetki Verme (Kurucu Onayı)',
  revoke_full_admin: 'Tam Yetki Alma (Kurucu Onayı)',
};

export function NotificationsDrawer({
  open,
  requests,
  adminRequests = [],
  onClose,
  onInspect,
  onRefresh,
}: NotificationsDrawerProps) {
  const { isPreviewMode } = useAuth();
  const { showToast } = useToast();
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const pendingCaptainRequests = requests.filter((r) => r.resolved_at === null);
  const historyCaptainRequests = requests.filter((r) => r.resolved_at !== null).slice(0, 20);

  const pendingAdminRequests = adminRequests.filter((r) => r.status === 'pending');
  const historyAdminRequests = adminRequests.filter((r) => r.status !== 'pending').slice(0, 20);

  const totalPending = pendingCaptainRequests.length + pendingAdminRequests.length;

  const handleResolveAdminRequest = async (
    req: AdminChangeRequest,
    decision: 'approved' | 'rejected',
  ) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      setResolvingId(req.id);
      await resolveAdminChangeRequest(req.id, decision);
      showToast(
        decision === 'approved' ? 'Admin talebi onaylandı.' : 'Admin talebi reddedildi.',
        decision === 'approved' ? 'success' : 'info',
      );
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Talep sonuçlandırılamadı.', 'error');
      if (onRefresh) await onRefresh();
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            width: { xs: '100vw', sm: 440 },
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 2, borderBottom: 1, borderColor: 'divider' }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <NotificationsOutlinedIcon color="primary" fontSize="small" />
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Onay Bekleyenler ({totalPending})
          </Typography>
        </Stack>
        <IconButton size="small" onClick={onClose} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </Stack>

      {/* Üst Bölüm: Bekleyen Talepler */}
      <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ fontWeight: 700, display: 'block', mb: 1.5, textTransform: 'uppercase', letterSpacing: '0.04em' }}
        >
          Bekleyen Talepler
        </Typography>

        {totalPending === 0 ? (
          <Paper sx={{ p: 3, textAlign: 'center', borderStyle: 'dashed' }}>
            <Typography variant="caption" color="text.secondary">
              Onay bekleyen talep bulunmuyor.
            </Typography>
          </Paper>
        ) : (
          <Stack spacing={1.5}>
            {pendingAdminRequests.map((req) => {
              const busy = resolvingId === req.id;
              return (
                <Paper key={req.id} sx={{ p: 2, borderColor: 'primary.main' }}>
                  <Stack spacing={1}>
                    <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      <Chip
                        icon={<AdminPanelSettingsOutlinedIcon sx={{ fontSize: 13 }} />}
                        label="Admin Talebi"
                        color="primary"
                        size="small"
                        sx={{ height: 20, fontSize: '0.68rem' }}
                      />
                      <Typography variant="caption" sx={{ fontWeight: 700 }}>
                        {ADMIN_ACTION_LABELS[req.action_type]}
                      </Typography>
                    </Stack>
                    <Typography variant="caption">
                      Hedef: <strong>{req.target_full_name}</strong> ({req.target_email})
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Talep eden: {req.requested_by_name}
                    </Typography>
                    {req.note && (
                      <Typography
                        variant="caption"
                        sx={{ p: 1, bgcolor: 'background.default', borderRadius: 1, display: 'block' }}
                      >
                        Not: {req.note}
                      </Typography>
                    )}
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: 'text.secondary' }}>
                      <AccessTimeIcon sx={{ fontSize: 13 }} />
                      <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {new Date(req.created_at).toLocaleString('tr-TR')}
                      </Typography>
                    </Stack>
                    <Divider />
                    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={busy}
                        startIcon={<CancelOutlinedIcon fontSize="small" />}
                        onClick={() => void handleResolveAdminRequest(req, 'rejected')}
                      >
                        Reddet
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        color="success"
                        disabled={busy}
                        startIcon={<CheckCircleOutlineIcon fontSize="small" />}
                        onClick={() => void handleResolveAdminRequest(req, 'approved')}
                      >
                        {busy ? 'İşleniyor...' : 'Onayla'}
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              );
            })}

            {pendingCaptainRequests.map((req) => {
              const pendingItemCount = (req.items ?? []).filter((i) => i.item_status === 'pending').length;
              return (
                <Paper key={req.id} sx={{ p: 2, borderColor: 'warning.main' }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.5 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 700 }}>
                        {req.team?.name || 'Takım'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {req.submitted_by_name}
                      </Typography>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: 'text.secondary', mt: 0.5 }}>
                        <AccessTimeIcon sx={{ fontSize: 13 }} />
                        <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {new Date(req.created_at).toLocaleString('tr-TR')} • {pendingItemCount} bekleyen kalem
                        </Typography>
                      </Stack>
                    </Box>
                    <Button
                      size="small"
                      variant="contained"
                      startIcon={<VisibilityOutlinedIcon fontSize="small" />}
                      onClick={() => onInspect(req)}
                      sx={{ flexShrink: 0 }}
                    >
                      İncele
                    </Button>
                  </Stack>
                </Paper>
              );
            })}
          </Stack>
        )}
      </Box>

      {/* Alt Şerit: Cevaplanan / Geçmiş Talepler */}
      <Divider />
      <Box sx={{ maxHeight: 280, overflowY: 'auto', p: 2, bgcolor: 'background.default' }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 1.25 }}>
          <HistoryIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}
          >
            Cevaplanan / Geçmiş Talepler
          </Typography>
        </Stack>

        {historyAdminRequests.length === 0 && historyCaptainRequests.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            Henüz geçmiş talep yok.
          </Typography>
        ) : (
          <Stack spacing={1}>
            {historyAdminRequests.map((req) => (
              <Paper key={req.id} sx={{ p: 1.25 }}>
                <Stack spacing={0.5}>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    {req.status === 'rejected' ? (
                      <CancelOutlinedIcon sx={{ fontSize: 15, color: 'error.main' }} />
                    ) : (
                      <CheckCircleOutlineIcon sx={{ fontSize: 15, color: 'success.main' }} />
                    )}
                    <Chip label="Admin Talebi" size="small" color="primary" variant="outlined" sx={{ height: 18, fontSize: '0.65rem' }} />
                    <Typography variant="caption" noWrap sx={{ fontWeight: 600 }}>
                      {ADMIN_ACTION_LABELS[req.action_type]}
                    </Typography>
                  </Stack>
                  <Typography variant="caption" color="text.secondary">
                    Hedef: <strong>{req.target_full_name}</strong> ({req.target_email})
                  </Typography>
                  <Typography
                    variant="caption"
                    color={req.status === 'approved' ? 'success.main' : 'error.main'}
                    sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                  >
                    Bu talep {req.decided_by_name || req.decided_by_email || 'Yetkili'} tarafından{' '}
                    {req.decided_at ? new Date(req.decided_at).toLocaleString('tr-TR') : ''} tarihinde{' '}
                    {req.status === 'approved' ? 'ONAYLANDI' : 'REDDEDİLDİ'}
                  </Typography>
                </Stack>
              </Paper>
            ))}

            {historyCaptainRequests.map((req) => (
              <Paper key={req.id} sx={{ p: 1.25 }}>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                      {req.status === 'rejected' ? (
                        <CancelOutlinedIcon sx={{ fontSize: 15, color: 'error.main' }} />
                      ) : (
                        <CheckCircleOutlineIcon sx={{ fontSize: 15, color: 'success.main' }} />
                      )}
                      <Typography variant="caption" noWrap sx={{ fontWeight: 600 }}>
                        {req.team?.name || 'Takım'}
                      </Typography>
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {req.status === 'approved'
                        ? 'Onaylandı'
                        : req.status === 'rejected'
                          ? 'Reddedildi'
                          : 'Kısmen Onaylandı'}{' '}
                      • {req.resolved_at ? new Date(req.resolved_at).toLocaleDateString('tr-TR') : ''}
                    </Typography>
                  </Box>
                  <Button size="small" variant="text" onClick={() => onInspect(req)}>
                    Detay
                  </Button>
                </Stack>
              </Paper>
            ))}
          </Stack>
        )}
      </Box>
    </Drawer>
  );
}
