import { useState } from 'react';
import { AlertTriangle, MessageSquarePlus, Send, X } from 'lucide-react';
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
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      onClick={() => {
        if (!sending) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {isErrorMode ? (
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            ) : (
              <MessageSquarePlus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            )}
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isErrorMode ? 'Hatayı Kurucu Admine İlet' : 'Sorun / Geri Bildirim Bildir'}
            </h3>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {isErrorMode
              ? 'Aşağıdaki teknik hata özeti doğrudan Kurucu Adminin "Hata & Geri Bildirimler" kutusuna iletilecektir (sohbet listenizi kirletmez).'
              : 'Fark ettiğiniz bir sorunu veya geliştirme önerisini doğrudan Kurucu Admine iletebilirsiniz.'}
          </p>

          {!isErrorMode && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                İlgili Bölüm
              </label>
              <select
                value={contextPage}
                onChange={(e) => setContextPage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {FEEDBACK_CONTEXT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isErrorMode && summaryText && (
            <div>
              <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                Otomatik Yakalanan Hata Detayı
              </label>
              <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
                {summaryText}
              </pre>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isErrorMode ? 'Kısa Ek Not (İsteğe bağlı)' : 'Açıklamanız / Öneriniz *'}
            </label>
            <textarea
              rows={isErrorMode ? 2 : 4}
              maxLength={1500}
              value={userNote}
              onChange={(e) => setUserNote(e.target.value)}
              placeholder={
                isErrorMode
                  ? 'Örn. Hangi işlemi yaparken bu hatayı aldınız...'
                  : 'Karşılaştığınız durumu veya önerinizi kısaca açıklayın...'
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="mt-1 text-right text-[10px] text-slate-400">
              {userNote.length}/1500
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
            <button
              type="button"
              disabled={sending}
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={sending || (!isErrorMode && !userNote.trim())}
              onClick={() => void handleSend()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer ${
                isErrorMode
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : 'bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              {sending ? 'İletiliyor...' : 'Kurucu Admine Gönder'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
