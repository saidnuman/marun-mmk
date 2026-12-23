import React, { useMemo, useState } from 'react';
import {
  Clock,
  Crown,
  History,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  PREVIEW_SIMULATED_TOAST,
  adminAddSuperAdmin,
  adminRemoveSuperAdmin,
  adminSetFullAdmin,
} from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AdminAuditLog, AdminChangeRequest, SuperAdmin } from '../types/database';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface AdminManagementTabProps {
  admins: SuperAdmin[];
  auditLogs: AdminAuditLog[];
  adminRequests: AdminChangeRequest[];
  onRefresh: () => Promise<void>;
}

const EVENT_TYPE_LABELS: Record<string, { label: string; cls: string }> = {
  admin_added: {
    label: 'Admin Eklendi',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  },
  admin_removed: {
    label: 'Admin Silindi',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  },
  full_admin_granted: {
    label: 'Tam Yetki Verildi',
    cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300',
  },
  full_admin_revoked: {
    label: 'Tam Yetki Alındı',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
  },
  request_created: {
    label: 'Talep Oluşturuldu',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
  request_approved: {
    label: 'Talep Onaylandı',
    cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
  },
  request_rejected: {
    label: 'Talep Reddedildi',
    cls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300',
  },
};

export function AdminManagementTab({
  admins,
  auditLogs,
  adminRequests,
  onRefresh,
}: AdminManagementTabProps) {
  const { profile, isPreviewMode } = useAuth();
  const { showToast } = useToast();

  const isFounder = Boolean(profile?.is_founder);
  const isFullAdmin = Boolean(profile?.is_founder || profile?.can_manage_admins);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [grantFullOnAdd, setGrantFullOnAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingAdmin, setDeletingAdmin] = useState<SuperAdmin | null>(null);

  const fullAdminCount = useMemo(
    () => admins.filter((a) => !a.is_founder && a.can_manage_admins).length,
    [admins],
  );
  const standardAdminCount = useMemo(
    () => admins.filter((a) => !a.is_founder && !a.can_manage_admins).length,
    [admins],
  );

  const myPendingRequests = useMemo(
    () =>
      adminRequests.filter(
        (r) =>
          r.status === 'pending' &&
          r.requested_by_email.toLowerCase() === (profile?.email ?? '').toLowerCase(),
      ),
    [adminRequests, profile],
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;

    if (isPreviewMode) {
      setFullName('');
      setEmail('');
      setGrantFullOnAdd(false);
      showToast(
        isFullAdmin
          ? PREVIEW_SIMULATED_TOAST
          : `Önizleme: ${PREVIEW_SIMULATED_TOAST} (Gerçek modda yetkili onayına talep düşer.)`,
        'info',
      );
      return;
    }

    try {
      setSaving(true);
      const res = await adminAddSuperAdmin({
        fullName,
        email,
        canManageAdmins: isFounder ? grantFullOnAdd : false,
      });
      setFullName('');
      setEmail('');
      setGrantFullOnAdd(false);
      if (res.mode === 'requested') {
        showToast('Talebiniz yetkili Süper Admin onayına gönderildi.', 'info');
      } else {
        showToast('Yeni Süper Admin eklendi.', 'success');
      }
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Süper Admin eklenemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const requestRemove = (admin: SuperAdmin) => {
    if (admin.is_founder || admin.email.toLowerCase() === 'saidnumancaliskan1@gmail.com') {
      showToast('Kurucu Süper Admin hesabı silinemez.', 'error');
      return;
    }
    if (admin.email.toLowerCase() === (profile?.email ?? '').toLowerCase()) {
      showToast('Kendi Süper Admin hesabınızı silemezsiniz.', 'error');
      return;
    }
    setDeletingAdmin(admin);
  };

  const confirmRemove = async (admin: SuperAdmin) => {
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      const res = await adminRemoveSuperAdmin(admin.id);
      if (res.mode === 'requested') {
        showToast('Talebiniz yetkili Süper Admin onayına gönderildi.', 'info');
      } else {
        showToast('Süper Admin kaldırıldı.', 'success');
      }
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Süper Admin silinemedi.', 'error');
    }
  };

  const handleToggleFullAdmin = async (admin: SuperAdmin) => {
    if (admin.is_founder) return;
    if (isPreviewMode) {
      showToast(PREVIEW_SIMULATED_TOAST, 'info');
      return;
    }
    try {
      setTogglingId(admin.id);
      const nextVal = !admin.can_manage_admins;
      const res = await adminSetFullAdmin(admin.id, nextVal);
      if (res.mode === 'requested') {
        showToast('Tam Yetkili değişiklik talebiniz Kurucu Süper Admin onayına gönderildi.', 'info');
      } else {
        showToast(
          nextVal
            ? `${admin.full_name} Tam Yetkili Süper Admin yapıldı.`
            : `${admin.full_name} Standart Süper Admin düzeyine çekildi.`,
          'success',
        );
      }
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Yetki güncellenemedi.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const willRemovalRequireApproval = (admin: SuperAdmin) => {
    if (isFounder) return false;
    if (isFullAdmin && !admin.can_manage_admins) return false;
    return true;
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Admin Yönetimi</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kurucu Süper Admin kota dışıdır ve korunur. Kurucu hariç en fazla 2 Tam Yetkili ve 3 Standart Süper Admin
            tanımlanabilir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Standart Admin: {standardAdminCount}/3
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
            Tam Yetkili: {fullAdminCount}/2
          </span>
        </div>
      </div>

      {/* Yeni Süper Admin Ekleme / Talep Formu */}
      <form
        onSubmit={handleAdd}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
            {isFullAdmin ? 'Yeni Süper Admin Ekle' : 'Yeni Süper Admin Ekleme Talebi'}
          </h3>
          {!isFullAdmin && (
            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
              Onay gerektirir
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            placeholder="Ad-Soyad"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <input
            type="email"
            required
            placeholder="ornek@gmail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
          >
            {saving
              ? 'İşleniyor...'
              : isFullAdmin
                ? 'Süper Admin Ekle'
                : 'Onay Talebi Gönder'}
          </button>
        </div>

        {isFounder && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={grantFullOnAdd}
              disabled={fullAdminCount >= 2}
              onChange={(e) => setGrantFullOnAdd(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>
              Doğrudan <strong>Tam Yetkili</strong> olarak ekle (Dışa Aktar, Drive Güncelle ve Standart Admin
              yönetimi)
              {fullAdminCount >= 2 && ' — Kota dolu (2/2)'}
            </span>
          </label>
        )}
      </form>

      {/* Kullanıcının Bekleyen Kendi Admin Talepleri */}
      {myPendingRequests.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-800/70 dark:bg-amber-950/30 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <Clock className="h-3.5 w-3.5" />
            Onay Bekleyen Talepleriniz ({myPendingRequests.length})
          </div>
          <ul className="space-y-1.5 text-xs text-amber-800 dark:text-amber-300">
            {myPendingRequests.map((req) => (
              <li key={req.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{req.target_full_name}</strong> ({req.target_email}) —{' '}
                  {req.action_type === 'add_admin'
                    ? 'Süper Admin Ekleme'
                    : req.action_type === 'remove_admin'
                      ? 'Süper Admin Silme'
                      : req.action_type === 'grant_full_admin'
                        ? 'Tam Yetki Verme (Kurucu Onayı)'
                        : 'Tam Yetki Alma (Kurucu Onayı)'}
                </span>
                <span className="text-[11px] opacity-80">
                  {new Date(req.created_at).toLocaleString('tr-TR')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Aktif Süper Adminler Listesi */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
          Aktif Süper Adminler ({admins.length}/6)
        </div>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {admins.map((admin) => {
            const isSelf = admin.email.toLowerCase() === (profile?.email ?? '').toLowerCase();
            const isFounderRow =
              admin.is_founder || admin.email.toLowerCase() === 'saidnumancaliskan1@gmail.com';
            const canShowFullToggle = !isFounderRow && isFullAdmin && !isSelf;
            const canShowRemove = !isFounderRow && !isSelf;
            const removeNeedsApproval = willRemovalRequireApproval(admin);

            return (
              <li
                key={admin.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {isFounderRow ? (
                    <Crown className="h-5 w-5 text-amber-500 shrink-0" />
                  ) : admin.can_manage_admins ? (
                    <ShieldCheck className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0" />
                  ) : (
                    <Shield className="h-5 w-5 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {admin.full_name}
                      </span>
                      {isFounderRow ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                          Kurucu Süper Admin
                        </span>
                      ) : admin.can_manage_admins ? (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-300">
                          Tam Yetkili
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Standart
                        </span>
                      )}
                      {isSelf && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300">
                          Siz
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{admin.email}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {canShowFullToggle && (
                    <button
                      type="button"
                      disabled={togglingId === admin.id}
                      onClick={() => void handleToggleFullAdmin(admin)}
                      title={
                        isFounder
                          ? admin.can_manage_admins
                            ? 'Tam Yetkili statüsünü kaldır'
                            : 'İzin istemeden işlem yapabilir (Tam Yetkili) yap'
                          : 'Bu işlem Kurucu Süper Admin onayına gönderilir'
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer ${
                        admin.can_manage_admins
                          ? 'border-amber-200 text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/50'
                          : 'border-sky-200 text-sky-700 hover:bg-sky-50 dark:border-sky-800 dark:text-sky-300 dark:hover:bg-sky-950/50'
                      }`}
                    >
                      {admin.can_manage_admins ? (
                        <>
                          <ShieldOff className="h-3.5 w-3.5" />
                          {isFounder ? 'Yetkiyi Düşür' : 'Yetki Düşürme Talebi'}
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {isFounder ? 'Tam Yetkili Yap' : 'Tam Yetki Talebi'}
                        </>
                      )}
                    </button>
                  )}

                  {canShowRemove && (
                    <button
                      type="button"
                      onClick={() => requestRemove(admin)}
                      title={
                        removeNeedsApproval
                          ? 'Silme talebi oluştur (yetkili onayına gider)'
                          : 'Süper Admin yetkisini kaldır'
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {removeNeedsApproval ? 'Silme Talebi' : 'Kaldır'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Değiştirilemez İşlem Geçmişi (Audit Log) */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
            <History className="h-4 w-4 text-slate-400" />
            İşlem Geçmişi (Salt Okunur Log — {auditLogs.length})
          </div>
          <span className="text-[11px] text-slate-400">Silinemez / Değiştirilemez</span>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Henüz kaydedilmiş admin işlem geçmişi bulunmuyor.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">Tarih</th>
                  <th className="px-4 py-2.5">Olay</th>
                  <th className="px-4 py-2.5">İşlemi Yapan</th>
                  <th className="px-4 py-2.5">Hedef Kişi</th>
                  <th className="px-4 py-2.5">Detay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {auditLogs.map((log) => {
                  const meta = EVENT_TYPE_LABELS[log.event_type] ?? {
                    label: log.event_type,
                    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
                  };
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {new Date(log.created_at).toLocaleString('tr-TR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{log.actor_name}</div>
                        <div className="text-[11px] text-slate-400">{log.actor_email}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        {log.target_name || log.target_email ? (
                          <>
                            <div className="font-medium text-slate-800 dark:text-slate-200">
                              {log.target_name || '—'}
                            </div>
                            <div className="text-[11px] text-slate-400">{log.target_email || ''}</div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {log.details || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deletingAdmin && (
        <ConfirmDeleteModal
          title={
            willRemovalRequireApproval(deletingAdmin)
              ? 'Süper Admin Silme Talebi Oluştur'
              : 'Süper Admin Yetkisini Kaldır'
          }
          description={
            willRemovalRequireApproval(deletingAdmin)
              ? `${deletingAdmin.full_name} (${deletingAdmin.email}) kullanıcısının Süper Admin yetkisinin kaldırılması için onay talebi gönderilecektir.`
              : `${deletingAdmin.full_name} (${deletingAdmin.email}) kullanıcısının Süper Admin yetkisini kaldırmak istediğinize emin misiniz? Bu işlem sonrası yönetici paneline erişimi kesilecektir.`
          }
          confirmLabel={
            willRemovalRequireApproval(deletingAdmin) ? 'Onay Talebi Gönder' : 'Yetkiyi Kaldır'
          }
          requireCheckboxLabel={
            willRemovalRequireApproval(deletingAdmin)
              ? 'Evet, bu kullanıcı için Süper Admin silme talebi göndermek istiyorum.'
              : 'Evet, bu kullanıcının Süper Admin yetkisini kaldırmak istiyorum.'
          }
          onClose={() => setDeletingAdmin(null)}
          onConfirm={() => confirmRemove(deletingAdmin)}
        />
      )}
    </div>
  );
}
