import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Takım Adı <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kategori</label>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Örn: İHA, İnsansız Kara Aracı, Roket, Su Altı..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Durum</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TeamStatus)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {TEAM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              İletişim / Durum Notu
            </label>
            <textarea
              rows={3}
              value={contactNote}
              onChange={(e) => setContactNote(e.target.value)}
              placeholder="İrtibat bilgisi veya kısa takım durum notu..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              İptal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
