import React, { useState } from 'react';
import { Plus, Pencil, Trash2, Save, X, FileText } from 'lucide-react';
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
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Kulüp Genel Notları</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bu alan yalnızca Süper Admin tarafından görüntülenir ve yönetilir.
          </p>
        </div>
        {editingId === null && (
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Yeni Not Ekle
          </button>
        )}
      </div>

      {editingId !== null && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-sky-200 bg-white p-5 shadow-xs space-y-3 dark:border-sky-900 dark:bg-slate-900"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Not Başlığı <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">İçerik</label>
            <textarea
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingId(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
              İptal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      )}

      {notes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <FileText className="mx-auto h-7 w-7 text-slate-400 mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Henüz kulüp notu eklenmemiş.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {notes.map((note) => (
            <div
              key={note.id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-sm text-slate-900 dark:text-white">{note.title}</h3>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(note)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      title="Düzenle"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingNote(note)}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                      title="Sil"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {note.content || '—'}
                </p>
              </div>
              <p className="text-[11px] text-slate-400">
                Güncelleme: {new Date(note.updated_at).toLocaleString('tr-TR')}
              </p>
            </div>
          ))}
        </div>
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
    </div>
  );
}
