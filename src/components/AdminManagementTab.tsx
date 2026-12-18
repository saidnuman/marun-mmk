import React, { useState } from 'react';
import { ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { addSuperAdmin, deleteSuperAdmin } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { SuperAdmin } from '../types/database';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface AdminManagementTabProps {
  admins: SuperAdmin[];
  onRefresh: () => Promise<void>;
}

export function AdminManagementTab({ admins, onRefresh }: AdminManagementTabProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingAdmin, setDeletingAdmin] = useState<SuperAdmin | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;
    try {
      setSaving(true);
      await addSuperAdmin(fullName, email);
      setFullName('');
      setEmail('');
      showToast('Yeni Süper Admin eklendi.', 'success');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Süper Admin eklenemedi.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const requestRemove = (admin: SuperAdmin) => {
    if (admin.email.toLowerCase() === profile?.email.toLowerCase()) {
      showToast('Kendi Süper Admin hesabınızı silemezsiniz.', 'error');
      return;
    }
    setDeletingAdmin(admin);
  };

  const confirmRemove = async (admin: SuperAdmin) => {
    try {
      await deleteSuperAdmin(admin.id);
      showToast('Süper Admin kaldırıldı.', 'success');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Süper Admin silinemedi.', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Admin Yönetimi</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Süper Admin yetkisine sahip Google hesaplarını yönetin. Güvenlik gereği kendi hesabınızı silemezsiniz.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          Yeni Süper Admin Ekle
        </h3>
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
            {saving ? 'Ekleniyor...' : 'Süper Admin Ekle'}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
          Tanımlı Süper Adminler ({admins.length})
        </div>
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {admins.map((admin) => {
            const isSelf = admin.email.toLowerCase() === profile?.email.toLowerCase();
            return (
              <li key={admin.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <ShieldCheck className="h-5 w-5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {admin.full_name}
                      </span>
                      {isSelf && (
                        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/60 dark:text-sky-300">
                          Siz
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{admin.email}</p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSelf}
                  onClick={() => requestRemove(admin)}
                  title={isSelf ? 'Kendi hesabınızı silemezsiniz' : 'Süper Admin yetkisini kaldır'}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-35 disabled:cursor-not-allowed dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Kaldır
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {deletingAdmin && (
        <ConfirmDeleteModal
          title="Süper Admin Yetkisini Kaldır"
          description={`${deletingAdmin.full_name} (${deletingAdmin.email}) kullanıcısının Süper Admin yetkisini kaldırmak istediğinize emin misiniz? Bu işlem sonrası yönetici paneline erişimi kesilecektir.`}
          confirmLabel="Yetkiyi Kaldır"
          requireCheckboxLabel="Evet, bu kullanıcının Süper Admin yetkisini kaldırmak istiyorum."
          onClose={() => setDeletingAdmin(null)}
          onConfirm={() => confirmRemove(deletingAdmin)}
        />
      )}
    </div>
  );
}
