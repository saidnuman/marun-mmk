import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import SpeakerNotesOutlinedIcon from '@mui/icons-material/SpeakerNotesOutlined';
import { approveChangeRequestItems } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import type { ChangeRequest, ChangeRequestItem } from '../types/database';
import { ConfirmModal } from './ConfirmDeleteModal';

const FIELD_LABELS: Record<string, string> = {
  name: 'Takım Adı',
  full_name: 'Ad-Soyad',
  role: 'Görev',
  phone: 'Telefon',
  email: 'E-posta',
  secondary_email: 'Ek E-posta',
  student_no: 'Öğrenci No',
  department: 'Bölüm',
  status: 'Takım Durumu',
  contact_note: 'İletişim / Durum Notu',
};

function formatVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  return String(val);
}

function getChangedFields(item: ChangeRequestItem): Array<{ key: string; before: string; after: string }> {
  const before = item.before_data ?? {};
  const after = item.after_data ?? {};
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  const diffs: Array<{ key: string; before: string; after: string }> = [];

  for (const key of keys) {
    const bVal = formatVal(before[key]);
    const aVal = formatVal(after[key]);
    if (bVal !== aVal) {
      diffs.push({ key, before: bVal, after: aVal });
    }
  }
  return diffs;
}

interface ChangeRequestDiffModalProps {
  request: ChangeRequest;
  onClose: () => void;
  onResolved: () => Promise<void> | void;
}

export function ChangeRequestDiffModal({ request, onClose, onResolved }: ChangeRequestDiffModalProps) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingBatchDecision, setPendingBatchDecision] = useState<'approved' | 'rejected' | null>(null);

  const items = request.items ?? [];
  const pendingItems = items.filter((i) => i.item_status === 'pending');

  const handleDecision = async (decisions: Array<{ item_id: string; decision: 'approved' | 'rejected' }>, key: string) => {
    try {
      setBusyId(key);
      setError(null);
      const res = await approveChangeRequestItems(request.id, decisions);
      showToast(
        res.closed
          ? 'Talep tamamen sonuçlandırıldı ve kapatıldı.'
          : 'Karar kaydedildi.',
        'success',
      );
      await onResolved();
      if (res.closed) {
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'İşlem uygulanamadı.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const executeBatch = async (decision: 'approved' | 'rejected') => {
    if (pendingItems.length === 0) return;
    await handleDecision(
      pendingItems.map((i) => ({ item_id: i.id, decision })),
      `batch-${decision}`,
    );
  };

  return (
    <>
      <Dialog open onClose={onClose} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2 }}>
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              Değişiklik İnceleme — {request.team?.name || 'Takım'}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
              Gönderen: {request.submitted_by_name} ({request.submitted_by_email}) •{' '}
              {new Date(request.created_at).toLocaleString('tr-TR')}
            </Typography>
          </Box>
          <IconButton size="small" onClick={onClose} aria-label="Kapat">
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        {pendingItems.length > 0 && (
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1.5,
              px: 3,
              py: 1.5,
              bgcolor: 'background.default',
              borderBottom: 1,
              borderColor: 'divider',
            }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
              Bekleyen {pendingItems.length} / {items.length} değişiklik kalemi
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                variant="outlined"
                color="error"
                disabled={busyId !== null}
                startIcon={<CancelOutlinedIcon fontSize="small" />}
                onClick={() => setPendingBatchDecision('rejected')}
              >
                Tümünü Reddet
              </Button>
              <Button
                size="small"
                variant="contained"
                color="success"
                disabled={busyId !== null}
                startIcon={<DoneAllIcon fontSize="small" />}
                onClick={() => setPendingBatchDecision('approved')}
              >
                Tümünü Onayla
              </Button>
            </Stack>
          </Box>
        )}

        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            {request.submission_note && (
              <Alert
                severity="info"
                variant="outlined"
                icon={<SpeakerNotesOutlinedIcon fontSize="small" />}
              >
                <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 0.25 }}>
                  Kaptan Açıklama Notu
                </Typography>
                <Typography variant="caption" sx={{ whiteSpace: 'pre-wrap' }}>
                  {request.submission_note}
                </Typography>
              </Alert>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            {items.map((item) => {
              const isPending = item.item_status === 'pending';
              const badge =
                item.entity_type === 'team'
                  ? 'Takım Bilgisi Güncelleme'
                  : item.action_type === 'create'
                    ? '+ Eklenen Üye'
                    : item.action_type === 'delete'
                      ? '- Silinen Üye'
                      : 'Üye Bilgisi Güncelleme';

              const chipColor =
                item.action_type === 'create'
                  ? 'success'
                  : item.action_type === 'delete'
                    ? 'error'
                    : 'warning';

              const diffs = item.action_type === 'update' ? getChangedFields(item) : [];

              return (
                <Paper
                  key={item.id}
                  sx={{
                    p: 2,
                    borderColor:
                      item.item_status === 'approved'
                        ? 'success.main'
                        : item.item_status === 'rejected'
                          ? 'error.main'
                          : 'divider',
                  }}
                >
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1.5 }}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Chip label={badge} color={chipColor} variant="outlined" />
                      {item.entity_type === 'member' && item.action_type === 'update' && (
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {formatVal(item.before_data?.full_name)}
                        </Typography>
                      )}
                    </Stack>

                    {isPending ? (
                      <Stack direction="row" spacing={1}>
                        <Button
                          size="small"
                          variant="outlined"
                          color="error"
                          disabled={busyId !== null}
                          startIcon={<CloseIcon fontSize="small" />}
                          onClick={() =>
                            void handleDecision([{ item_id: item.id, decision: 'rejected' }], item.id)
                          }
                        >
                          Reddet
                        </Button>
                        <Button
                          size="small"
                          variant="contained"
                          color="success"
                          disabled={busyId !== null}
                          startIcon={<CheckIcon fontSize="small" />}
                          onClick={() =>
                            void handleDecision([{ item_id: item.id, decision: 'approved' }], item.id)
                          }
                        >
                          Onayla
                        </Button>
                      </Stack>
                    ) : (
                      <Chip
                        label={item.item_status === 'approved' ? 'Onaylandı' : 'Reddedildi'}
                        color={item.item_status === 'approved' ? 'success' : 'error'}
                        size="small"
                      />
                    )}
                  </Stack>

                  {item.action_type === 'create' && item.after_data && (
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                        gap: 0.75,
                      }}
                    >
                      {Object.entries(item.after_data).map(([k, v]) => (
                        <Typography key={k} variant="caption" color="text.secondary">
                          {FIELD_LABELS[k] ?? k}:{' '}
                          <Box component="span" sx={{ fontWeight: 600, color: 'success.main' }}>
                            {formatVal(v)}
                          </Box>
                        </Typography>
                      ))}
                    </Box>
                  )}

                  {item.action_type === 'delete' && item.before_data && (
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                        gap: 0.75,
                      }}
                    >
                      {Object.entries(item.before_data).map(([k, v]) => (
                        <Typography key={k} variant="caption" color="text.secondary">
                          {FIELD_LABELS[k] ?? k}:{' '}
                          <Box
                            component="span"
                            sx={{ textDecoration: 'line-through', color: 'error.main' }}
                          >
                            {formatVal(v)}
                          </Box>
                        </Typography>
                      ))}
                    </Box>
                  )}

                  {item.action_type === 'update' && (
                    <Stack spacing={0.75}>
                      {diffs.map((d) => {
                        const isAdded = d.before === '—' && d.after !== '—';
                        const isRemoved = d.before !== '—' && d.after === '—';
                        const label = FIELD_LABELS[d.key] ?? d.key;

                        if (d.key === 'secondary_email' && isAdded) {
                          return (
                            <Stack key={d.key} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                              <Chip label="+ Ek E-posta eklendi" color="success" variant="outlined" sx={{ height: 20 }} />
                              <Typography variant="caption" color="success.main" sx={{ fontWeight: 600 }}>
                                {d.after}
                              </Typography>
                            </Stack>
                          );
                        }

                        if (d.key === 'secondary_email' && isRemoved) {
                          return (
                            <Stack key={d.key} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                              <Chip label="− Ek E-posta kaldırıldı" color="error" variant="outlined" sx={{ height: 20 }} />
                              <Typography variant="caption" color="error.main" sx={{ textDecoration: 'line-through' }}>
                                {d.before}
                              </Typography>
                            </Stack>
                          );
                        }

                        return (
                          <Stack key={d.key} direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                              {label}:
                            </Typography>
                            <Typography
                              variant="caption"
                              color="error.main"
                              sx={{ textDecoration: 'line-through', px: 0.75, py: 0.2, bgcolor: 'action.hover', borderRadius: 0.75 }}
                            >
                              {d.before}
                            </Typography>
                            <ArrowForwardIcon sx={{ fontSize: 13, color: 'text.disabled' }} />
                            <Typography
                              variant="caption"
                              color="success.main"
                              sx={{ fontWeight: 600, px: 0.75, py: 0.2, bgcolor: 'action.hover', borderRadius: 0.75 }}
                            >
                              {d.after}
                            </Typography>
                          </Stack>
                        );
                      })}
                    </Stack>
                  )}
                </Paper>
              );
            })}
          </Stack>
        </DialogContent>
      </Dialog>

      {pendingBatchDecision && (
        <ConfirmModal
          variant={pendingBatchDecision === 'approved' ? 'primary' : 'danger'}
          title={
            pendingBatchDecision === 'approved'
              ? 'Tüm Değişiklikleri Onayla'
              : 'Tüm Değişiklikleri Reddet'
          }
          description={
            pendingBatchDecision === 'approved'
              ? `${request.team?.name || 'Bu takım'} için bekleyen ${pendingItems.length} değişiklik kaleminin tamamını onaylayıp veritabanına uygulamak istediğinize emin misiniz?`
              : `${request.team?.name || 'Bu takım'} için bekleyen ${pendingItems.length} değişiklik kaleminin tamamını reddetmek istediğinize emin misiniz?`
          }
          confirmLabel={pendingBatchDecision === 'approved' ? 'Evet, Tümünü Onayla' : 'Evet, Tümünü Reddet'}
          requireCheckboxLabel={
            pendingBatchDecision === 'approved'
              ? 'Tüm kalemleri inceledim, onaylayıp uygulamak istiyorum.'
              : 'Tüm bekleyen kalemleri reddetmek istiyorum.'
          }
          onClose={() => setPendingBatchDecision(null)}
          onConfirm={() => executeBatch(pendingBatchDecision)}
        />
      )}
    </>
  );
}
