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
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';

export interface ConfirmModalProps {
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'danger' | 'primary';
  /** Kritik işlemlerde (örn. takım silme) kullanıcının tam olarak yazması gereken metin */
  requireConfirmText?: string;
  /** İkinci onay adımı olarak işaretlenmesi gereken onay kutusu metni */
  requireCheckboxLabel?: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}

export function ConfirmModal({
  title,
  description,
  confirmLabel = 'Evet, Onayla',
  variant = 'danger',
  requireConfirmText,
  requireCheckboxLabel,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  const [typedText, setTypedText] = useState('');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  const textMatches = !requireConfirmText || typedText.trim() === requireConfirmText.trim();
  const checkboxMatches = !requireCheckboxLabel || checked;
  const canConfirm = textMatches && checkboxMatches && !busy;
  const isDanger = variant === 'danger';

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    try {
      setBusy(true);
      await onConfirm();
      onClose();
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
      maxWidth="xs"
      fullWidth
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'center', color: isDanger ? 'error.main' : 'success.main' }}
        >
          {isDanger ? (
            <WarningAmberOutlinedIcon fontSize="small" />
          ) : (
            <CheckCircleOutlineIcon fontSize="small" />
          )}
          <Typography variant="subtitle1" color="text.primary" sx={{ fontWeight: 700 }}>
            {title}
          </Typography>
        </Stack>
        <IconButton size="small" disabled={busy} onClick={onClose} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <Box component="form" onSubmit={handleConfirm}>
        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line', lineHeight: 1.6 }}>
              {description}
            </Typography>

            {requireConfirmText && (
              <Alert severity="error" variant="outlined" icon={false} sx={{ '& .MuiAlert-message': { width: '100%' } }}>
                <Typography variant="caption" sx={{ display: 'block', mb: 1 }}>
                  Onaylamak için aşağıya{' '}
                  <Box component="strong" sx={{ userSelect: 'all' }}>
                    {requireConfirmText}
                  </Box>{' '}
                  yazın:
                </Typography>
                <TextField
                  fullWidth
                  autoFocus
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder={requireConfirmText}
                />
              </Alert>
            )}

            {requireCheckboxLabel && (
              <Paper sx={{ px: 1.5, py: 0.75, bgcolor: 'background.default' }}>
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={checked}
                      onChange={(e) => setChecked(e.target.checked)}
                    />
                  }
                  label={<Typography variant="caption">{requireCheckboxLabel}</Typography>}
                  sx={{ m: 0, alignItems: 'flex-start' }}
                />
              </Paper>
            )}
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button variant="outlined" color="inherit" disabled={busy} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            variant="contained"
            color={isDanger ? 'error' : 'success'}
            disabled={!canConfirm}
            startIcon={
              isDanger ? <DeleteOutlineIcon fontSize="small" /> : <CheckCircleOutlineIcon fontSize="small" />
            }
          >
            {busy ? 'İşleniyor...' : confirmLabel}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function ConfirmDeleteModal(props: Omit<ConfirmModalProps, 'variant'>) {
  return <ConfirmModal {...props} variant="danger" confirmLabel={props.confirmLabel ?? 'Evet, Sil'} />;
}
