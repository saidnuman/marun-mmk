import { useState } from 'react';
import { Bell, Clock, CheckCircle2, XCircle, Eye, X, History, ShieldAlert } from 'lucide-react';
import { PREVIEW_SIMULATED_TOAST, resolveAdminChangeRequest } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AdminChangeActionType, AdminChangeRequest, ChangeRequest } from '../types/database';

interface NotificationsDrawerProps {
  open: boolean;
  requests: ChangeRequest[];
  adminRequests?: AdminChangeRequest[];
  onClose: () => void;
  onInspect: (req: ChangeRequest) => void;
  onRefresh?: () => Promise<void>;
}

const ADMIN_ACTION_LABELS: Record<AdminChangeActionType, string> = {
  add_admin: 'Yeni Süper Admin Ekleme',
  remove_admin: 'Süper Admin Kaldırma',
  grant_full_admin: 'Tam Yetki Verme (Kurucu Onayı)',
  revoke_full_admin: 'Tam Yetki Alma (Kurucu Onayı)',
};

export function NotificationsDrawer({
  open,
  requests,
  adminRequests = [],
  onClose,
  onInspect,
  onRefresh,
}: NotificationsDrawerProps) {
  const { isPreviewMode } = useAuth();
  const { showToast } = useToast();
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  if (!open) return null;

  const pendingCaptainRequests = requests.filter((r) => r.resolved_at === null);
  const historyCaptainRequests = requests.filter((r) => r.resolved_at !== null).slice(0, 20);

  const pendingAdminRequests = adminRequests.filter((r) => r.status === 'pending');
  const historyAdminRequests = adminRequests.filter((r) => r.status !== 'pending').slice(0, 20);

  const totalPending = pendingCaptainRequests.length + pendingAdminRequests.length;

  const handleResolveAdminRequest = async (
    req: AdminChangeRequest,
    decision: 'approved' | 'rejected',
  ) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      setResolvingId(req.id);
      await resolveAdminChangeRequest(req.id, decision);
      showToast(
        decision === 'approved' ? 'Admin talebi onaylandı.' : 'Admin talebi reddedildi.',
        decision === 'approved' ? 'success' : 'info',
      );
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Talep sonuçlandırılamadı.', 'error');
      if (onRefresh) await onRefresh();
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/50 backdrop-blur-[1px]">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col h-full">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Onay Bekleyenler ({totalPending})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Üst Bölüm: Bekleyen Talepler (Admin Talepleri + Kaptan Talepleri) */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Bekleyen Talepler
          </div>

          {totalPending === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              Onay bekleyen talep bulunmuyor.
            </div>
          ) : (
            <>
              {/* Admin Onay Havuzu Talepleri */}
              {pendingAdminRequests.map((req) => {
                const busy = resolvingId === req.id;
                return (
                  <div
                    key={req.id}
                    className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3.5 dark:border-indigo-800/60 dark:bg-indigo-950/25 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <ShieldAlert className="h-3 w-3" />
                            Admin Talebi
                          </span>
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {ADMIN_ACTION_LABELS[req.action_type]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-800 dark:text-slate-200">
                          Hedef: <strong>{req.target_full_name}</strong> ({req.target_email})
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          Talep eden: {req.requested_by_name}
                        </p>
                        {req.note && (
                          <p className="mt-1 rounded bg-white/70 px-2 py-1 text-[11px] text-slate-600 dark:bg-slate-900/60 dark:text-slate-300">
                            Not: {req.note}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {new Date(req.created_at).toLocaleString('tr-TR')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/50">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResolveAdminRequest(req, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reddet
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResolveAdminRequest(req, 'approved')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busy ? 'İşleniyor...' : 'Onayla'}
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Kaptan Değişiklik Talepleri */}
              {pendingCaptainRequests.map((req) => {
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
              })}
            </>
          )}
        </div>

        {/* Alt Şerit: Cevaplanan / Geçmiş Talepler */}
        <div className="border-t border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60 max-h-72 overflow-y-auto p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <History className="h-3.5 w-3.5" />
            Cevaplanan / Geçmiş Talepler
          </div>

          {historyAdminRequests.length === 0 && historyCaptainRequests.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">Henüz geçmiş talep yok.</p>
          ) : (
            <>
              {historyAdminRequests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900 space-y-1"
                >
                  <div className="flex items-center gap-1.5">
                    {req.status === 'rejected' ? (
                      <XCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-300">
                      Admin Talebi
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {ADMIN_ACTION_LABELS[req.action_type]}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Hedef: <strong>{req.target_full_name}</strong> ({req.target_email})
                  </p>
                  <p
                    className={`text-[11px] font-medium ${
                      req.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    Bu talep {req.decided_by_name || req.decided_by_email || 'Yetkili'} tarafından{' '}
                    {req.decided_at ? new Date(req.decided_at).toLocaleString('tr-TR') : ''} tarihinde{' '}
                    {req.status === 'approved' ? 'ONAYLANDI' : 'REDDEDİLDİ'}
                  </p>
                </div>
              ))}

              {historyCaptainRequests.map((req) => (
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
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
