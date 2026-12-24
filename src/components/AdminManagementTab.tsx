import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  List,
  ListItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import HistoryIcon from '@mui/icons-material/History';
import PersonAddOutlinedIcon from '@mui/icons-material/PersonAddOutlined';
import RemoveModeratorOutlinedIcon from '@mui/icons-material/RemoveModeratorOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined';
import {
  PREVIEW_SIMULATED_TOAST,
  adminAddSuperAdmin,
  adminRemoveSuperAdmin,
  adminSetFullAdmin,
} from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AdminAuditLog, AdminChangeRequest, SuperAdmin } from '../types/database';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface AdminManagementTabProps {
  admins: SuperAdmin[];
  auditLogs: AdminAuditLog[];
  adminRequests: AdminChangeRequest[];
  onRefresh: () => Promise<void>;
}

const EVENT_TYPE_LABELS: Record<
  string,
  { label: string; color: 'success' | 'error' | 'info' | 'warning' | 'default' }
> = {
  admin_added: { label: 'Admin Eklendi', color: 'success' },
  admin_removed: { label: 'Admin Silindi', color: 'error' },
  full_admin_granted: { label: 'Tam Yetki Verildi', color: 'info' },
  full_admin_revoked: { label: 'Tam Yetki Alındı', color: 'warning' },
  request_created: { label: 'Talep Oluşturuldu', color: 'default' },
  request_approved: { label: 'Talep Onaylandı', color: 'success' },
  request_rejected: { label: 'Talep Reddedildi', color: 'error' },
};

export function AdminManagementTab({
  admins,
  auditLogs,
  adminRequests,
  onRefresh,
}: AdminManagementTabProps) {
  const { profile, isPreviewMode } = useAuth();
  const { showToast } = useToast();

  const isFounder = Boolean(profile?.is_founder);
  const isFullAdmin = Boolean(profile?.is_founder || profile?.can_manage_admins);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [grantFullOnAdd, setGrantFullOnAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingAdmin, setDeletingAdmin] = useState<SuperAdmin | null>(null);

  const fullAdminCount = useMemo(
    () => admins.filter((a) => !a.is_founder && a.can_manage_admins).length,
    [admins],
  );
  const standardAdminCount = useMemo(
    () => admins.filter((a) => !a.is_founder && !a.can_manage_admins).length,
    [admins],
  );

  const myPendingRequests = useMemo(
    () =>
      adminRequests.filter(
        (r) =>
          r.status === 'pending' &&
          r.requested_by_email.toLowerCase() === (profile?.email ?? '').toLowerCase(),
      ),
    [adminRequests, profile],
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;

    if (isPreviewMode) {
      setFullName('');
      setEmail('');
      setGrantFullOnAdd(false);
      showToast(
        isFullAdmin
          ? PREVIEW_SIMULATED_TOAST
          : `Önizleme: ${PREVIEW_SIMULATED_TOAST} (Gerçek modda yetkili onayına talep düşer.)`,
        'info',
      );
      return;
    }

    try {
      setSaving(true);
      const res = await adminAddSuperAdmin({
        fullName,
        email,
        canManageAdmins: isFounder ? grantFullOnAdd : false,
      });
      setFullName('');
      setEmail('');
      setGrantFullOnAdd(false);
      if (res.mode === 'requested') {
        showToast('Talebiniz yetkili Süper Admin onayına gönderildi.', 'info');
      } else {
        showToast('Yeni Süper Admin eklendi.', 'success');
      }
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Süper Admin eklenemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const requestRemove = (admin: SuperAdmin) => {
    if (admin.is_founder || admin.email.toLowerCase() === 'saidnumancaliskan1@gmail.com') {
      showToast('Kurucu Süper Admin hesabı silinemez.', 'error');
      return;
    }
    if (admin.email.toLowerCase() === (profile?.email ?? '').toLowerCase()) {
      showToast('Kendi Süper Admin hesabınızı silemezsiniz.', 'error');
      return;
    }
    setDeletingAdmin(admin);
  };

  const confirmRemove = async (admin: SuperAdmin) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      const res = await adminRemoveSuperAdmin(admin.id);
      if (res.mode === 'requested') {
        showToast('Talebiniz yetkili Süper Admin onayına gönderildi.', 'info');
      } else {
        showToast('Süper Admin kaldırıldı.', 'success');
      }
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Süper Admin silinemedi.', 'error');
    }
  };

  const handleToggleFullAdmin = async (admin: SuperAdmin) => {
    if (admin.is_founder) return;
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      setTogglingId(admin.id);
      const nextVal = !admin.can_manage_admins;
      const res = await adminSetFullAdmin(admin.id, nextVal);
      if (res.mode === 'requested') {
        showToast('Tam Yetkili değişiklik talebiniz Kurucu Süper Admin onayına gönderildi.', 'info');
      } else {
        showToast(
          nextVal
            ? `${admin.full_name} Tam Yetkili Süper Admin yapıldı.`
            : `${admin.full_name} Standart Süper Admin düzeyine çekildi.`,
          'success',
        );
      }
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Yetki güncellenemedi.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const willRemovalRequireApproval = (admin: SuperAdmin) => {
    if (isFounder) return false;
    if (isFullAdmin && !admin.can_manage_admins) return false;
    return true;
  };

  return (
    <Stack spacing={3} sx={{ maxWidth: 920 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Admin Yönetimi
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Kurucu Süper Admin kota dışıdır ve korunur. Kurucu hariç en fazla 2 Tam Yetkili ve 3 Standart Süper Admin
            tanımlanabilir.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1}>
          <Chip label={`Standart Admin: ${standardAdminCount}/3`} variant="outlined" />
          <Chip label={`Tam Yetkili: ${fullAdminCount}/2`} color="primary" variant="outlined" />
        </Stack>
      </Stack>

      {/* Yeni Süper Admin Ekleme / Talep Formu */}
      <Paper component="form" onSubmit={handleAdd} sx={{ p: 2.5 }}>
        <Stack spacing={2}>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <PersonAddOutlinedIcon color="primary" fontSize="small" />
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {isFullAdmin ? 'Yeni Süper Admin Ekle' : 'Yeni Süper Admin Ekleme Talebi'}
              </Typography>
            </Stack>
            {!isFullAdmin && (
              <Chip label="Onay gerektirir" color="warning" variant="outlined" size="small" />
            )}
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              required
              fullWidth
              placeholder="Ad-Soyad"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <TextField
              type="email"
              required
              fullWidth
              placeholder="ornek@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Button
              type="submit"
              variant="contained"
              disabled={saving}
              sx={{ minWidth: { sm: 180 }, whiteSpace: 'nowrap' }}
            >
              {saving
                ? 'İşleniyor...'
                : isFullAdmin
                  ? 'Süper Admin Ekle'
                  : 'Onay Talebi Gönder'}
            </Button>
          </Stack>

          {isFounder && (
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={grantFullOnAdd}
                  disabled={fullAdminCount >= 2}
                  onChange={(e) => setGrantFullOnAdd(e.target.checked)}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary">
                  Doğrudan <strong>Tam Yetkili</strong> olarak ekle (Dışa Aktar, Drive Güncelle ve Standart Admin
                  yönetimi)
                  {fullAdminCount >= 2 && ' — Kota dolu (2/2)'}
                </Typography>
              }
            />
          )}
        </Stack>
      </Paper>

      {/* Kullanıcının Bekleyen Kendi Admin Talepleri */}
      {myPendingRequests.length > 0 && (
        <Alert severity="warning" variant="outlined" icon={<AccessTimeIcon fontSize="small" />}>
          <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
            Onay Bekleyen Talepleriniz ({myPendingRequests.length})
          </Typography>
          <Stack spacing={0.5}>
            {myPendingRequests.map((req) => (
              <Stack key={req.id} direction="row" sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="caption">
                  <strong>{req.target_full_name}</strong> ({req.target_email}) —{' '}
                  {req.action_type === 'add_admin'
                    ? 'Süper Admin Ekleme'
                    : req.action_type === 'remove_admin'
                      ? 'Süper Admin Silme'
                      : req.action_type === 'grant_full_admin'
                        ? 'Tam Yetki Verme (Kurucu Onayı)'
                        : 'Tam Yetki Alma (Kurucu Onayı)'}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                  {new Date(req.created_at).toLocaleString('tr-TR')}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </Alert>
      )}

      {/* Aktif Süper Adminler Listesi */}
      <Paper sx={{ overflow: 'hidden' }}>
        <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.default' }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase' }}>
            Aktif Süper Adminler ({admins.length}/6)
          </Typography>
        </Box>
        <List disablePadding>
          {admins.map((admin, idx) => {
            const isSelf = admin.email.toLowerCase() === (profile?.email ?? '').toLowerCase();
            const isFounderRow =
              admin.is_founder || admin.email.toLowerCase() === 'saidnumancaliskan1@gmail.com';
            const canShowFullToggle = !isFounderRow && isFullAdmin && !isSelf;
            const canShowRemove = !isFounderRow && !isSelf;
            const removeNeedsApproval = willRemovalRequireApproval(admin);

            return (
              <ListItem
                key={admin.id}
                divider={idx < admins.length - 1}
                sx={{
                  px: 2.5,
                  py: 1.75,
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  gap: 1.5,
                }}
              >
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
                  {isFounderRow ? (
                    <WorkspacePremiumOutlinedIcon color="warning" />
                  ) : admin.can_manage_admins ? (
                    <VerifiedUserOutlinedIcon color="primary" />
                  ) : (
                    <ShieldOutlinedIcon color="action" />
                  )}
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                        {admin.full_name}
                      </Typography>
                      {isFounderRow ? (
                        <Chip label="Kurucu Süper Admin" color="warning" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />
                      ) : admin.can_manage_admins ? (
                        <Chip label="Tam Yetkili" color="primary" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />
                      ) : (
                        <Chip label="Standart" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />
                      )}
                      {isSelf && (
                        <Chip label="Siz" color="success" variant="outlined" sx={{ height: 20, fontSize: '0.68rem' }} />
                      )}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                      {admin.email}
                    </Typography>
                  </Box>
                </Stack>

                <Stack direction="row" spacing={1}>
                  {canShowFullToggle && (
                    <Tooltip
                      title={
                        isFounder
                          ? admin.can_manage_admins
                            ? 'Tam Yetkili statüsünü kaldır'
                            : 'İzin istemeden işlem yapabilir (Tam Yetkili) yap'
                          : 'Bu işlem Kurucu Süper Admin onayına gönderilir'
                      }
                    >
                      <Button
                        size="small"
                        variant="outlined"
                        color={admin.can_manage_admins ? 'warning' : 'primary'}
                        disabled={togglingId === admin.id}
                        startIcon={
                          admin.can_manage_admins ? (
                            <RemoveModeratorOutlinedIcon fontSize="small" />
                          ) : (
                            <VerifiedUserOutlinedIcon fontSize="small" />
                          )
                        }
                        onClick={() => void handleToggleFullAdmin(admin)}
                      >
                        {admin.can_manage_admins
                          ? isFounder
                            ? 'Yetkiyi Düşür'
                            : 'Yetki Düşürme Talebi'
                          : isFounder
                            ? 'Tam Yetkili Yap'
                            : 'Tam Yetki Talebi'}
                      </Button>
                    </Tooltip>
                  )}

                  {canShowRemove && (
                    <Tooltip
                      title={
                        removeNeedsApproval
                          ? 'Silme talebi oluştur (yetkili onayına gider)'
                          : 'Süper Admin yetkisini kaldır'
                      }
                    >
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        startIcon={<DeleteOutlineIcon fontSize="small" />}
                        onClick={() => requestRemove(admin)}
                      >
                        {removeNeedsApproval ? 'Silme Talebi' : 'Kaldır'}
                      </Button>
                    </Tooltip>
                  )}
                </Stack>
              </ListItem>
            );
          })}
        </List>
      </Paper>

      {/* Değiştirilemez İşlem Geçmişi (Audit Log) */}
      <TableContainer component={Paper} sx={{ maxHeight: 380 }}>
        <Stack
          direction="row"
          sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.default' }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <HistoryIcon fontSize="small" color="action" />
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase' }}>
              İşlem Geçmişi (Salt Okunur Log — {auditLogs.length})
            </Typography>
          </Stack>
          <Typography variant="caption" color="text.disabled">
            Silinemez / Değiştirilemez
          </Typography>
        </Stack>

        {auditLogs.length === 0 ? (
          <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', display: 'block', py: 4 }}>
            Henüz kaydedilmiş admin işlem geçmişi bulunmuyor.
          </Typography>
        ) : (
          <Table size="small" stickyHeader>
            <TableHead>
              <TableRow>
                <TableCell>Tarih</TableCell>
                <TableCell>Olay</TableCell>
                <TableCell>İşlemi Yapan</TableCell>
                <TableCell>Hedef Kişi</TableCell>
                <TableCell>Detay</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {auditLogs.map((log) => {
                const meta = EVENT_TYPE_LABELS[log.event_type] ?? {
                  label: log.event_type,
                  color: 'default' as const,
                };
                return (
                  <TableRow key={log.id} hover>
                    <TableCell sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      <Typography variant="caption" color="text.secondary">
                        {new Date(log.created_at).toLocaleString('tr-TR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Chip
                        label={meta.label}
                        color={meta.color}
                        variant="outlined"
                        size="small"
                        sx={{ height: 20, fontSize: '0.68rem' }}
                      />
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" sx={{ fontWeight: 600, display: 'block' }}>
                        {log.actor_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {log.actor_email}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      {log.target_name || log.target_email ? (
                        <>
                          <Typography variant="caption" sx={{ fontWeight: 600, display: 'block' }}>
                            {log.target_name || '—'}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {log.target_email || ''}
                          </Typography>
                        </>
                      ) : (
                        <Typography variant="caption" color="text.disabled">
                          —
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        {log.details || '—'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </TableContainer>

      {deletingAdmin && (
        <ConfirmDeleteModal
          title={
            willRemovalRequireApproval(deletingAdmin)
              ? 'Süper Admin Silme Talebi Oluştur'
              : 'Süper Admin Yetkisini Kaldır'
          }
          description={
            willRemovalRequireApproval(deletingAdmin)
              ? `${deletingAdmin.full_name} (${deletingAdmin.email}) kullanıcısının Süper Admin yetkisinin kaldırılması için onay talebi gönderilecektir.`
              : `${deletingAdmin.full_name} (${deletingAdmin.email}) kullanıcısının Süper Admin yetkisini kaldırmak istediğinize emin misiniz? Bu işlem sonrası yönetici paneline erişimi kesilecektir.`
          }
          confirmLabel={
            willRemovalRequireApproval(deletingAdmin) ? 'Onay Talebi Gönder' : 'Yetkiyi Kaldır'
          }
          requireCheckboxLabel={
            willRemovalRequireApproval(deletingAdmin)
              ? 'Evet, bu kullanıcı için Süper Admin silme talebi göndermek istiyorum.'
              : 'Evet, bu kullanıcının Süper Admin yetkisini kaldırmak istiyorum.'
          }
          onClose={() => setDeletingAdmin(null)}
          onConfirm={() => confirmRemove(deletingAdmin)}
        />
      )}
    </Stack>
  );
}
