import React, { useState } from 'react';
import {
  Box,
  Button,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import { createClubNote, deleteClubNote, updateClubNote } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import type { ClubNote } from '../types/database';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface ClubNotesTabProps {
  notes: ClubNote[];
  onRefresh: () => Promise<void>;
}

export function ClubNotesTab({ notes, onRefresh }: ClubNotesTabProps) {
  const { showToast } = useToast();
  const [editingId, setEditingId] = useState<string | 'new' | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingNote, setDeletingNote] = useState<ClubNote | null>(null);

  const startNew = () => {
    setEditingId('new');
    setTitle('');
    setContent('');
  };

  const startEdit = (note: ClubNote) => {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      setSaving(true);
      if (editingId === 'new') {
        await createClubNote(title, content);
        showToast('Kulüp notu eklendi.', 'success');
      } else if (editingId) {
        await updateClubNote(editingId, title, content);
        showToast('Kulüp notu güncellendi.', 'success');
      }
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Not kaydedilemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteNote = async (note: ClubNote) => {
    try {
      await deleteClubNote(note.id);
      showToast('Not silindi.', 'success');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Not silinemedi.', 'error');
    }
  };

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Kulüp Genel Notları
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Bu alan yalnızca Süper Admin tarafından görüntülenir ve yönetilir.
          </Typography>
        </Box>
        {editingId === null && (
          <Button
            variant="contained"
            size="small"
            startIcon={<AddIcon fontSize="small" />}
            onClick={startNew}
          >
            Yeni Not Ekle
          </Button>
        )}
      </Stack>

      {editingId !== null && (
        <Paper component="form" onSubmit={handleSave} sx={{ p: 2.5, borderColor: 'primary.main' }}>
          <Stack spacing={2}>
            <TextField
              label="Not Başlığı"
              required
              fullWidth
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <TextField
              label="İçerik"
              multiline
              rows={5}
              fullWidth
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
              <Button
                variant="outlined"
                color="inherit"
                size="small"
                startIcon={<CloseIcon fontSize="small" />}
                onClick={() => setEditingId(null)}
              >
                İptal
              </Button>
              <Button
                type="submit"
                variant="contained"
                size="small"
                disabled={saving}
                startIcon={<SaveOutlinedIcon fontSize="small" />}
              >
                {saving ? 'Kaydediliyor...' : 'Kaydet'}
              </Button>
            </Stack>
          </Stack>
        </Paper>
      )}

      {notes.length === 0 ? (
        <Paper sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <DescriptionOutlinedIcon sx={{ fontSize: 32, color: 'text.disabled', mb: 1 }} />
          <Typography variant="body2" color="text.secondary">
            Henüz kulüp notu eklenmemiş.
          </Typography>
        </Paper>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
            gap: 2,
          }}
        >
          {notes.map((note) => (
            <Paper
              key={note.id}
              sx={{
                p: 2.5,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 1.5,
              }}
            >
              <Box>
                <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    {note.title}
                  </Typography>
                  <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
                    <Tooltip title="Düzenle">
                      <IconButton size="small" onClick={() => startEdit(note)} aria-label="Düzenle">
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Sil">
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => setDeletingNote(note)}
                        aria-label="Sil"
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </Stack>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ mt: 1, whiteSpace: 'pre-wrap', fontSize: '0.82rem', lineHeight: 1.6 }}
                >
                  {note.content || '—'}
                </Typography>
              </Box>
              <Typography variant="caption" color="text.disabled" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                Güncelleme: {new Date(note.updated_at).toLocaleString('tr-TR')}
              </Typography>
            </Paper>
          ))}
        </Box>
      )}

      {deletingNote && (
        <ConfirmDeleteModal
          title="Kulüp Notunu Sil"
          description={`"${deletingNote.title}" başlıklı kulüp notunu kalıcı olarak silmek istediğinize emin misiniz?`}
          confirmLabel="Notu Sil"
          onClose={() => setDeletingNote(null)}
          onConfirm={() => confirmDeleteNote(deletingNote)}
        />
      )}
    </Stack>
  );
}
