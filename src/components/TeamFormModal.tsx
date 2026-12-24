import React, { useEffect, useState } from 'react';
import {
  Alert,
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
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { TEAM_STATUSES, type Team, type TeamStatus } from '../types/database';
import { clearDraft, readDraft, writeDraft } from '../lib/draftStorage';

interface TeamFormDraft {
  name: string;
  category: string;
  status: TeamStatus;
  contactNote: string;
}

interface TeamFormModalProps {
  title: string;
  initial?: Partial<Team>;
  draftKey?: string;
  onClose: () => void;
  onSave: (values: {
    name: string;
    category: string;
    status: TeamStatus;
    contact_note: string;
  }) => Promise<void>;
}

export function TeamFormModal({ title, initial, draftKey, onClose, onSave }: TeamFormModalProps) {
  const savedDraft = readDraft<TeamFormDraft>(draftKey);
  const [name, setName] = useState(savedDraft?.name ?? initial?.name ?? '');
  const [category, setCategory] = useState(savedDraft?.category ?? initial?.category ?? '');
  const [status, setStatus] = useState<TeamStatus>(savedDraft?.status ?? initial?.status ?? 'Aktif');
  const [contactNote, setContactNote] = useState(savedDraft?.contactNote ?? initial?.contact_note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!draftKey) return;
    writeDraft<TeamFormDraft>(draftKey, { name, category, status, contactNote });
  }, [draftKey, name, category, status, contactNote]);

  const handleCancel = () => {
    clearDraft(draftKey);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Takım adı zorunludur.');
      return;
    }
    try {
      setSaving(true);
      await onSave({
        name: name.trim(),
        category: category.trim(),
        status,
        contact_note: contactNote.trim(),
      });
      clearDraft(draftKey);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Takım kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={handleCancel} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span>{title}</span>
        <IconButton size="small" onClick={handleCancel} aria-label="Kapat">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <Box component="form" onSubmit={handleSubmit}>
        <DialogContent sx={{ pt: 2.5 }}>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}

            <TextField
              label="Takım Adı"
              required
              fullWidth
              value={name}
              onChange={(e) => setName(e.target.value)}
            />

            <TextField
              label="Kategori"
              fullWidth
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Örn: İHA, İnsansız Kara Aracı, Roket, Su Altı..."
            />

            <FormControl fullWidth size="small">
              <InputLabel id="team-status-select-label">Durum</InputLabel>
              <Select
                labelId="team-status-select-label"
                label="Durum"
                value={status}
                onChange={(e) => setStatus(e.target.value as TeamStatus)}
              >
                {TEAM_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              label="İletişim / Durum Notu"
              multiline
              rows={3}
              fullWidth
              value={contactNote}
              onChange={(e) => setContactNote(e.target.value)}
              placeholder="İrtibat bilgisi veya kısa takım durum notu..."
            />
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button variant="outlined" color="inherit" onClick={handleCancel}>
            İptal
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? 'Kaydediliyor...' : 'Kaydet'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
