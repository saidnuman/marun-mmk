import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import { transitionToNewAcademicTerm } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import type { AcademicTerm } from '../types/database';

interface TermTransitionModalProps {
  activeTerm: AcademicTerm;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

export function getSuggestedNextTermLabel(activeTerm: AcademicTerm): string {
  return `${activeTerm.end_year}-${activeTerm.end_year + 1}`;
}

export function TermTransitionModal({
  activeTerm,
  onClose,
  onSuccess,
}: TermTransitionModalProps) {
  const { showToast } = useToast();
  const suggestedLabel = getSuggestedNextTermLabel(activeTerm);

  const [nextLabel, setNextLabel] = useState(suggestedLabel);
  const [resetIsg, setResetIsg] = useState(true);
  const [resetTeamStatus, setResetTeamStatus] = useState(true);
  const [confirmInput, setConfirmInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmedNext = nextLabel.trim();
  const isValidFormat = /^\d{4}-\d{4}$/.test(trimmedNext);
  const matchesConfirm = isValidFormat && confirmInput.trim() === trimmedNext;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchesConfirm || busy) return;

    try {
      setBusy(true);
      setError(null);
      const res = await transitionToNewAcademicTerm({
        nextLabel: trimmedNext,
        resetIsg,
        resetTeamStatus,
      });
      showToast(
        `${res.closed_term_label} dönemi arşivlendi; ${res.new_term.label} dönemi başlatıldı.`,
        'success',
      );
      await onSuccess();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Yeni döneme geçiş başarısız oldu.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      maxWidth="sm"
      fullWidth
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <EventRepeatOutlinedIcon color="warning" fontSize="small" />
          <span>Yeni Döneme Geçiş (Çift Doğrulama)</span>
        </Stack>
        <IconButton size="small" disabled={busy} onClick={onClose} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <Box component="form" onSubmit={handleSubmit}>
        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            <Alert severity="warning" variant="outlined">
              <Stack spacing={0.5}>
                <Typography variant="caption">
                  <strong>{activeTerm.label}</strong> döneminin tüm takım, üye ve eski üye verileri salt okunur anlık
                  görüntü (snapshot) olarak <strong>Dönem Geçmişi</strong> arşivine kaydedilecektir.
                </Typography>
                <Typography variant="caption">
                  Mevcut takımlar ve üyeler yeni döneme devreder; Google Drive bağlantıları temizlenir ki yeni dönem
                  dosyaları ayrı alt klasöre oluşturulsun (eski Drive arşivi korunur).
                </Typography>
              </Stack>
            </Alert>

            {error && <Alert severity="error">{error}</Alert>}

            <TextField
              label="Yeni Dönem Adı (YYYY-YYYY)"
              fullWidth
              value={nextLabel}
              onChange={(e) => setNextLabel(e.target.value)}
              disabled={busy}
              placeholder={suggestedLabel}
              slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
            />

            <Stack spacing={1}>
              <Paper sx={{ px: 1.5, py: 0.75, bgcolor: 'background.default' }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={resetIsg}
                      onChange={(e) => setResetIsg(e.target.checked)}
                      disabled={busy}
                    />
                  }
                  label={
                    <Typography variant="caption">
                      Yeni dönem için tüm üyelerin İSG durumunu sıfırla (<strong>Eksik</strong> yap ve İSG form
                      linkini temizle)
                    </Typography>
                  }
                  sx={{ m: 0 }}
                />
              </Paper>

              <Paper sx={{ px: 1.5, py: 0.75, bgcolor: 'background.default' }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={resetTeamStatus}
                      onChange={(e) => setResetTeamStatus(e.target.checked)}
                      disabled={busy}
                    />
                  }
                  label={
                    <Typography variant="caption">
                      Yeni dönem için tüm aktif takımların durumunu <strong>Belirsiz</strong> yap
                    </Typography>
                  }
                  sx={{ m: 0 }}
                />
              </Paper>
            </Stack>

            <Alert severity="error" variant="outlined" icon={false} sx={{ '& .MuiAlert-message': { width: '100%' } }}>
              <Typography variant="caption" sx={{ display: 'block', mb: 1 }}>
                Geçişi onaylamak için aşağıya yeni dönem adını{' '}
                <Box component="strong" sx={{ fontFamily: 'monospace', userSelect: 'all' }}>
                  {trimmedNext || suggestedLabel}
                </Box>{' '}
                yazın:
              </Typography>
              <TextField
                fullWidth
                value={confirmInput}
                onChange={(e) => setConfirmInput(e.target.value)}
                disabled={busy}
                placeholder={trimmedNext || suggestedLabel}
                slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
              />
            </Alert>
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={!matchesConfirm || busy}
            startIcon={<EventRepeatOutlinedIcon fontSize="small" />}
          >
            {busy ? 'Dönem Geçişi Yapılıyor...' : `${trimmedNext || suggestedLabel} Dönemine Geç`}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
