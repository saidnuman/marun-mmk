import { useState } from 'react';
import { Check, CheckCheck, X, XCircle, ArrowRight, MessageSquareText } from 'lucide-react';
import { approveChangeRequestItems } from '../lib/api';
import { useToast } from '../contexts/ToastContext';
import type { ChangeRequest, ChangeRequestItem } from '../types/database';
import { ConfirmModal } from './ConfirmDeleteModal';

const FIELD_LABELS: Record<string, string> = {
  name: 'Takım Adı',
  full_name: 'Ad-Soyad',
  role: 'Görev',
  phone: 'Telefon',
  email: 'E-posta',
  secondary_email: 'Ek E-posta',
  student_no: 'Öğrenci No',
  department: 'Bölüm',
  status: 'Takım Durumu',
  contact_note: 'İletişim / Durum Notu',
};

function formatVal(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  return String(val);
}

function getChangedFields(item: ChangeRequestItem): Array<{ key: string; before: string; after: string }> {
  const before = item.before_data ?? {};
  const after = item.after_data ?? {};
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
  const diffs: Array<{ key: string; before: string; after: string }> = [];

  for (const key of keys) {
    const bVal = formatVal(before[key]);
    const aVal = formatVal(after[key]);
    if (bVal !== aVal) {
      diffs.push({ key, before: bVal, after: aVal });
    }
  }
  return diffs;
}

interface ChangeRequestDiffModalProps {
  request: ChangeRequest;
  onClose: () => void;
  onResolved: () => Promise<void> | void;
}

export function ChangeRequestDiffModal({ request, onClose, onResolved }: ChangeRequestDiffModalProps) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingBatchDecision, setPendingBatchDecision] = useState<'approved' | 'rejected' | null>(null);

  const items = request.items ?? [];
  const pendingItems = items.filter((i) => i.item_status === 'pending');

  const handleDecision = async (decisions: Array<{ item_id: string; decision: 'approved' | 'rejected' }>, key: string) => {
    try {
      setBusyId(key);
      setError(null);
      const res = await approveChangeRequestItems(request.id, decisions);
      showToast(
        res.closed
          ? 'Talep tamamen sonuçlandırıldı ve kapatıldı.'
          : 'Karar kaydedildi.',
        'success',
      );
      await onResolved();
      if (res.closed) {
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'İşlem uygulanamadı.';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const executeBatch = async (decision: 'approved' | 'rejected') => {
    if (pendingItems.length === 0) return;
    await handleDecision(
      pendingItems.map((i) => ({ item_id: i.id, decision })),
      `batch-${decision}`,
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 max-h-[90vh] flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Değişiklik İnceleme — {request.team?.name || 'Takım'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gönderen: {request.submitted_by_name} ({request.submitted_by_email}) •{' '}
              {new Date(request.created_at).toLocaleString('tr-TR')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {pendingItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Bekleyen {pendingItems.length} / {items.length} değişiklik kalemi
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => setPendingBatchDecision('rejected')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                Tümünü Reddet
              </button>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => setPendingBatchDecision('approved')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Tümünü Onayla
              </button>
            </div>
          </div>
        )}

        <div className="overflow-y-auto p-5 space-y-3">
          {request.submission_note && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-900 dark:border-sky-800/80 dark:bg-sky-950/40 dark:text-sky-200">
              <div className="flex items-center gap-1.5 font-semibold text-sky-800 dark:text-sky-300 mb-1">
                <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
                Kaptan Açıklama Notu
              </div>
              <p className="whitespace-pre-wrap leading-relaxed">{request.submission_note}</p>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          {items.map((item) => {
            const isPending = item.item_status === 'pending';
            const badge =
              item.entity_type === 'team'
                ? 'Takım Bilgisi Güncelleme'
                : item.action_type === 'create'
                  ? '+ Eklenen Üye'
                  : item.action_type === 'delete'
                    ? '- Silinen Üye'
                    : 'Üye Bilgisi Güncelleme';

            const badgeCls =
              item.action_type === 'create'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                : item.action_type === 'delete'
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
                  : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';

            const diffs = item.action_type === 'update' ? getChangedFields(item) : [];

            return (
              <div
                key={item.id}
                className={`rounded-lg border p-4 ${
                  item.item_status === 'approved'
                    ? 'border-emerald-200 bg-emerald-50/30 dark:border-emerald-900/60 dark:bg-emerald-950/15'
                    : item.item_status === 'rejected'
                      ? 'border-rose-200 bg-rose-50/30 dark:border-rose-900/60 dark:bg-rose-950/15'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold ${badgeCls}`}>
                      {badge}
                    </span>
                    {item.entity_type === 'member' && item.action_type === 'update' && (
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {formatVal(item.before_data?.full_name)}
                      </span>
                    )}
                  </div>

                  {isPending ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          void handleDecision([{ item_id: item.id, decision: 'rejected' }], item.id)
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/60 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reddet
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() =>
                          void handleDecision([{ item_id: item.id, decision: 'approved' }], item.id)
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Onayla
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`text-xs font-semibold ${
                        item.item_status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {item.item_status === 'approved' ? 'Onaylandı' : 'Reddedildi'}
                    </span>
                  )}
                </div>

                {item.action_type === 'create' && item.after_data && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {Object.entries(item.after_data).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-slate-500 dark:text-slate-400">{FIELD_LABELS[k] ?? k}:</span>{' '}
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">{formatVal(v)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {item.action_type === 'delete' && item.before_data && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
                    {Object.entries(item.before_data).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-slate-500 dark:text-slate-400">{FIELD_LABELS[k] ?? k}:</span>{' '}
                        <span className="line-through text-rose-700 dark:text-rose-300">{formatVal(v)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {item.action_type === 'update' && (
                  <div className="space-y-1.5 text-xs">
                    {diffs.map((d) => {
                      const isAdded = d.before === '—' && d.after !== '—';
                      const isRemoved = d.before !== '—' && d.after === '—';
                      const label = FIELD_LABELS[d.key] ?? d.key;

                      if (d.key === 'secondary_email' && isAdded) {
                        return (
                          <div key={d.key} className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              + Ek E-posta eklendi:
                            </span>
                            <span className="font-medium text-emerald-700 dark:text-emerald-300">{d.after}</span>
                          </div>
                        );
                      }

                      if (d.key === 'secondary_email' && isRemoved) {
                        return (
                          <div key={d.key} className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                              − Ek E-posta kaldırıldı:
                            </span>
                            <span className="line-through text-rose-700 dark:text-rose-300">{d.before}</span>
                          </div>
                        );
                      }

                      return (
                        <div key={d.key} className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-600 dark:text-slate-400">{label}:</span>
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through dark:bg-rose-950/60 dark:text-rose-300">
                            {d.before}
                          </span>
                          <ArrowRight className="h-3 w-3 text-slate-400 shrink-0" />
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            {d.after}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {pendingBatchDecision && (
        <ConfirmModal
          variant={pendingBatchDecision === 'approved' ? 'primary' : 'danger'}
          title={
            pendingBatchDecision === 'approved'
              ? 'Tüm Değişiklikleri Onayla'
              : 'Tüm Değişiklikleri Reddet'
          }
          description={
            pendingBatchDecision === 'approved'
              ? `${request.team?.name || 'Bu takım'} için bekleyen ${pendingItems.length} değişiklik kaleminin tamamını onaylayıp veritabanına uygulamak istediğinize emin misiniz?`
              : `${request.team?.name || 'Bu takım'} için bekleyen ${pendingItems.length} değişiklik kaleminin tamamını reddetmek istediğinize emin misiniz?`
          }
          confirmLabel={pendingBatchDecision === 'approved' ? 'Evet, Tümünü Onayla' : 'Evet, Tümünü Reddet'}
          requireCheckboxLabel={
            pendingBatchDecision === 'approved'
              ? 'Tüm kalemleri inceledim, onaylayıp uygulamak istiyorum.'
              : 'Tüm bekleyen kalemleri reddetmek istiyorum.'
          }
          onClose={() => setPendingBatchDecision(null)}
          onConfirm={() => executeBatch(pendingBatchDecision)}
        />
      )}
    </div>
  );
}
