import React, { useState } from 'react';
import { AlertTriangle, CalendarArrowUp, X } from 'lucide-react';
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <CalendarArrowUp className="h-5 w-5 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Yeni Döneme Geçiş (Çift Doğrulama)
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1 leading-relaxed">
              <p>
                <strong>{activeTerm.label}</strong> döneminin tüm takım, üye ve eski üye verileri salt okunur anlık
                görüntü (snapshot) olarak <strong>Dönem Geçmişi</strong> arşivine kaydedilecektir.
              </p>
              <p>
                Mevcut takımlar ve üyeler yeni döneme devreder; Google Drive bağlantıları temizlenir ki yeni dönem
                dosyaları ayrı alt klasöre oluşturulsun (eski Drive arşivi korunur).
              </p>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Yeni Dönem Adı (YYYY-YYYY)
            </label>
            <input
              type="text"
              value={nextLabel}
              onChange={(e) => setNextLabel(e.target.value)}
              disabled={busy}
              placeholder={suggestedLabel}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="space-y-2.5">
            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resetIsg}
                onChange={(e) => setResetIsg(e.target.checked)}
                disabled={busy}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>
                Yeni dönem için tüm üyelerin İSG durumunu sıfırla (<strong>Eksik</strong> yap ve İSG form linkini
                temizle)
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resetTeamStatus}
                onChange={(e) => setResetTeamStatus(e.target.checked)}
                disabled={busy}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>
                Yeni dönem için tüm aktif takımların durumunu <strong>Belirsiz</strong> yap
              </span>
            </label>
          </div>

          <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-900/70 dark:bg-rose-950/30 space-y-2">
            <label className="block text-xs font-medium text-rose-800 dark:text-rose-200">
              Geçişi onaylamak için aşağıya yeni dönem adını{' '}
              <span className="font-bold font-mono select-all">{trimmedNext || suggestedLabel}</span> yazın:
            </label>
            <input
              type="text"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              disabled={busy}
              placeholder={trimmedNext || suggestedLabel}
              className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-rose-500 focus:outline-none dark:border-rose-800 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={!matchesConfirm || busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
            >
              <CalendarArrowUp className="h-3.5 w-3.5" />
              {busy ? 'Dönem Geçişi Yapılıyor...' : `${trimmedNext || suggestedLabel} Dönemine Geç`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
