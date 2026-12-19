import { useState } from 'react';
import { AlertTriangle, Send, X } from 'lucide-react';
import { PREVIEW_SIMULATED_TOAST, sendAdminDirectMessage } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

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
    `Aktif Dönem: ${payload.termLabel || 'Belirtilmemiş'}`,
  ];

  if (payload.errorMessage) {
    lines.push(`Genel Hata: ${payload.errorMessage}`);
  }

  if (payload.failedItems && payload.failedItems.length > 0) {
    lines.push(`Hatalı Öğeler (${payload.failedItems.length}):`);
    for (const item of payload.failedItems) {
      const target = item.fileName ? `${item.label} (${item.fileName})` : item.label;
      lines.push(`• ${target}: ${item.message}`);
    }
  }

  return lines.join('\n');
}

interface ReportErrorToFounderModalProps {
  payload: FounderErrorReportPayload;
  onClose: () => void;
  onSent: () => void;
}

export function ReportErrorToFounderModal({
  payload,
  onClose,
  onSent,
}: ReportErrorToFounderModalProps) {
  const { isPreviewMode } = useAuth();
  const { showToast } = useToast();
  const [extraNote, setExtraNote] = useState('');
  const [sending, setSending] = useState(false);

  const summaryText = buildFounderErrorSummary(payload);

  const handleSend = async () => {
    if (sending) return;
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      onSent();
      onClose();
      return;
    }

    const cleanNote = extraNote.trim();
    const fullContent = cleanNote
      ? `${summaryText}\n\nEk Not:\n${cleanNote}`.slice(0, 1990)
      : summaryText.slice(0, 1990);

    try {
      setSending(true);
      await sendAdminDirectMessage({
        content: fullContent,
        isErrorReport: true,
      });
      showToast('Hata detayı Mesajlar menüsü üzerinden Kurucu Admine iletildi.', 'success');
      onSent();
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Hata bildirimi Kurucu Admine iletilemedi.',
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Hatayı Kurucu Admine İlet
            </h3>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Aşağıdaki hata özeti <strong>Mesajlar</strong> menüsü üzerinden doğrudan{' '}
            <strong>Kurucu Admin</strong> ile olan sohbet kanalınıza gönderilecektir.
          </p>

          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
              Otomatik Hazırlanan Hata Özeti
            </label>
            <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
              {summaryText}
            </pre>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Kısa Ek Not (İsteğe bağlı)
            </label>
            <textarea
              rows={2}
              maxLength={350}
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="Örn. Drive klasöründe hangi işlemi yaparken hata alındı..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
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
              disabled={sending}
              onClick={() => void handleSend()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50 cursor-pointer"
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
