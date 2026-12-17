import { Bell, Clock, CheckCircle2, XCircle, Eye, X, History } from 'lucide-react';
import type { ChangeRequest } from '../types/database';

interface NotificationsDrawerProps {
  open: boolean;
  requests: ChangeRequest[];
  onClose: () => void;
  onInspect: (req: ChangeRequest) => void;
}

export function NotificationsDrawer({ open, requests, onClose, onInspect }: NotificationsDrawerProps) {
  if (!open) return null;

  const pendingRequests = requests.filter((r) => r.resolved_at === null);
  const historyRequests = requests.filter((r) => r.resolved_at !== null).slice(0, 20);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col h-full">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Onay Bekleyenler ({pendingRequests.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Üst Bölüm: Bekleyen Talepler (Kalıcı — onay/red olmadan kaybolmaz) */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Bekleyen Talepler
          </div>

          {pendingRequests.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Onay bekleyen kaptan talebi bulunmuyor.
            </div>
          ) : (
            pendingRequests.map((req) => {
              const pendingItemCount = (req.items ?? []).filter((i) => i.item_status === 'pending').length;
              return (
                <div
                  key={req.id}
                  className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5 dark:border-amber-800/60 dark:bg-amber-950/20"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {req.team?.name || 'Takım'}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {req.submitted_by_name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(req.created_at).toLocaleString('tr-TR')} • {pendingItemCount} bekleyen kalem
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspect(req)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      İncele
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Alt Şerit: Cevaplanan / Geçmiş Talepler */}
        <div className="border-t border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60 max-h-64 overflow-y-auto p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <History className="h-3.5 w-3.5" />
            Cevaplanan / Geçmiş Talepler
          </div>

          {historyRequests.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">Henüz geçmiş talep yok.</p>
          ) : (
            historyRequests.map((req) => (
              <div
                key={req.id}
                className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {req.status === 'rejected' ? (
                      <XCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {req.team?.name || 'Takım'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {req.status === 'approved'
                      ? 'Onaylandı'
                      : req.status === 'rejected'
                        ? 'Reddedildi'
                        : 'Kısmen Onaylandı'}{' '}
                    • {req.resolved_at ? new Date(req.resolved_at).toLocaleDateString('tr-TR') : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onInspect(req)}
                  className="text-[11px] font-medium text-sky-600 hover:underline dark:text-sky-400 shrink-0 cursor-pointer"
                >
                  Detay
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
