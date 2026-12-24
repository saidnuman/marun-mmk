import { useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import FeedbackOutlinedIcon from '@mui/icons-material/FeedbackOutlined';
import SendIcon from '@mui/icons-material/Send';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { PREVIEW_SIMULATED_TOAST, submitErrorFeedbackReport } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { ErrorFeedbackReportType } from '../types/database';

export interface FounderErrorReportPayload {
  operation: string;
  termLabel?: string;
  failedItems?: Array<{ label: string; fileName?: string; message: string }>;
  errorMessage?: string;
}

export function buildFounderErrorSummary(payload: FounderErrorReportPayload): string {
  const lines: string[] = [
    `[HATA BİLDİRİMİ — ${payload.operation}]`,
    `Tarih/Saat: ${new Date().toLocaleString('tr-TR')}`,
  ];

  if (payload.termLabel) {
    lines.push(`Aktif Dönem: ${payload.termLabel}`);
  }

  if (payload.errorMessage) {
    lines.push(`Hata: ${payload.errorMessage}`);
  }

  if (payload.failedItems && payload.failedItems.length > 0) {
    lines.push(`Hatalı Öğeler (${payload.failedItems.length}):`);
    for (const item of payload.failedItems) {
      const target = item.fileName ? `${item.label} (${item.fileName})` : item.label;
      lines.push(`• ${target}: ${item.message}`);
    }
  }

  return lines.join('\n').slice(0, 1500);
}

const FEEDBACK_CONTEXT_OPTIONS = [
  'Genel Geri Bildirim',
  'Takımlar & Üyeler',
  'Mesajlar',
  'Drive / Dışa Aktar',
  'Onay Talepleri',
  'Diğer',
];

interface ReportErrorToFounderModalProps {
  mode?: ErrorFeedbackReportType;
  payload?: FounderErrorReportPayload;
  onClose: () => void;
  onSent?: () => void;
}

export function ReportErrorToFounderModal({
  mode = 'system_error',
  payload,
  onClose,
  onSent,
}: ReportErrorToFounderModalProps) {
  const { isPreviewMode } = useAuth();
  const { showToast } = useToast();
  const [contextPage, setContextPage] = useState(
    mode === 'system_error' ? payload?.operation || 'Sistem Hatası' : 'Genel Geri Bildirim',
  );
  const [userNote, setUserNote] = useState('');
  const [sending, setSending] = useState(false);

  const isErrorMode = mode === 'system_error';
  const summaryText = isErrorMode && payload ? buildFounderErrorSummary(payload) : '';

  const handleSend = async () => {
    if (sending) return;
    const cleanNote = userNote.trim();

    if (!isErrorMode && !cleanNote) {
      showToast('Lütfen iletmek istediğiniz sorun veya geri bildirimi yazın.', 'error');
      return;
    }

    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      onSent?.();
      onClose();
      return;
    }

    try {
      setSending(true);
      await submitErrorFeedbackReport({
        reportType: mode,
        contextPage,
        errorDetails: isErrorMode ? summaryText || null : null,
        userNote: cleanNote || null,
      });
      showToast(
        isErrorMode
          ? 'Hata bildirimi Kurucu Admine iletildi ✓'
          : 'Geri bildiriminiz Kurucu Admine iletildi ✓',
        'success',
      );
      onSent?.();
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Bildirim Kurucu Admine iletilemedi.',
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => {
        if (!sending) onClose();
      }}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          {isErrorMode ? (
            <WarningAmberOutlinedIcon color="warning" fontSize="small" />
          ) : (
            <FeedbackOutlinedIcon color="primary" fontSize="small" />
          )}
          <span>{isErrorMode ? 'Hatayı Kurucu Admine İlet' : 'Sorun / Geri Bildirim Bildir'}</span>
        </Stack>
        <IconButton size="small" disabled={sending} onClick={onClose} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 2.5 }}>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.6 }}>
            {isErrorMode
              ? 'Aşağıdaki teknik hata özeti doğrudan Kurucu Adminin "Hata & Geri Bildirimler" kutusuna iletilecektir (sohbet listenizi kirletmez).'
              : 'Fark ettiğiniz bir sorunu veya geliştirme önerisini doğrudan Kurucu Admine iletebilirsiniz.'}
          </Typography>

          {!isErrorMode && (
            <FormControl fullWidth size="small">
              <InputLabel id="feedback-context-label">İlgili Bölüm</InputLabel>
              <Select
                labelId="feedback-context-label"
                label="İlgili Bölüm"
                value={contextPage}
                onChange={(e) => setContextPage(e.target.value)}
              >
                {FEEDBACK_CONTEXT_OPTIONS.map((opt) => (
                  <MenuItem key={opt} value={opt}>
                    {opt}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {isErrorMode && summaryText && (
            <Box>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontWeight: 700, display: 'block', mb: 0.75, textTransform: 'uppercase' }}
              >
                Otomatik Yakalanan Hata Detayı
              </Typography>
              <Box
                component="pre"
                sx={{
                  m: 0,
                  p: 1.5,
                  maxHeight: 170,
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap',
                  fontFamily: 'monospace',
                  fontSize: '0.73rem',
                  borderRadius: 1,
                  border: 1,
                  borderColor: 'divider',
                  bgcolor: 'background.default',
                }}
              >
                {summaryText}
              </Box>
            </Box>
          )}

          <TextField
            label={isErrorMode ? 'Kısa Ek Not (İsteğe bağlı)' : 'Açıklamanız / Öneriniz'}
            required={!isErrorMode}
            multiline
            rows={isErrorMode ? 2 : 4}
            fullWidth
            value={userNote}
            onChange={(e) => setUserNote(e.target.value)}
            placeholder={
              isErrorMode
                ? 'Örn. Hangi işlemi yaparken bu hatayı aldınız...'
                : 'Karşılaştığınız durumu veya önerinizi kısaca açıklayın...'
            }
            helperText={`${userNote.length}/1500`}
            slotProps={{
              htmlInput: { maxLength: 1500 },
              formHelperText: { sx: { textAlign: 'right' } },
            }}
          />
        </Stack>
      </DialogContent>

      <DialogActions>
        <Button variant="outlined" color="inherit" disabled={sending} onClick={onClose}>
          Vazgeç
        </Button>
        <Button
          variant="contained"
          color={isErrorMode ? 'warning' : 'primary'}
          disabled={sending || (!isErrorMode && !userNote.trim())}
          startIcon={<SendIcon fontSize="small" />}
          onClick={() => void handleSend()}
        >
          {sending ? 'İletiliyor...' : 'Kurucu Admine Gönder'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
