import { useEffect, useState } from 'react';
import { Crown, Lock, Mail, MessageSquarePlus, ShieldCheck, Users, X } from 'lucide-react';
import { fetchSuperAdminContacts } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import type { SuperAdminContact } from '../types/database';
import { ReportErrorToFounderModal } from './ReportErrorToFounderModal';

export function AdminContactFooter() {
  const { profile } = useAuth();
  const [contacts, setContacts] = useState<SuperAdminContact[]>([]);
  const [adminsOpen, setAdminsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const canSendFeedback =
    Boolean(profile) &&
    profile?.role !== 'unauthorized' &&
    !profile?.is_founder &&
    (profile?.email ?? '').toLowerCase() !== 'saidnumancaliskan1@gmail.com';

  useEffect(() => {
    let active = true;
    fetchSuperAdminContacts()
      .then((list) => {
        if (active) setContacts(list);
      })
      .catch(() => {
        // silent footer fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const founderContact =
    contacts.find((c) => c.is_founder || c.email.toLowerCase() === 'saidnumancaliskan1@gmail.com') ??
    contacts[0] ??
    null;

  return (
    <>
      <footer className="mt-10 border-t border-slate-200 bg-white/70 py-3.5 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 text-xs text-slate-500 dark:text-slate-400 sm:px-6">
          {founderContact && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="font-medium text-slate-600 dark:text-slate-300">Kurucu Süper Admin:</span>
              <span className="inline-flex items-center gap-1">
                <span>{founderContact.full_name}</span>
                <a
                  href={`mailto:${founderContact.email}`}
                  className="text-sky-600 hover:underline dark:text-sky-400"
                >
                  ({founderContact.email})
                </a>
              </span>

              <button
                type="button"
                onClick={() => setAdminsOpen(true)}
                title="Tüm Süper Admin iletişim bilgilerini görüntüle"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
              >
                <Users className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                <span>Tüm Adminler</span>
              </button>

              {canSendFeedback && (
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(true)}
                  title="Sorun veya geri bildiriminizi Kurucu Admine iletin"
                  className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/50 cursor-pointer"
                >
                  <MessageSquarePlus className="h-3 w-3" />
                  <span>Sorun / Geri Bildirim Bildir</span>
                </button>
              )}
            </div>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Gizlilik.</span>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="cursor-pointer font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              Veri Gizliliği
            </button>
          </div>
        </div>
      </footer>

      {/* Süper Admin İletişim Listesi Mini Paneli */}
      {adminsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          onClick={() => setAdminsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Süper Admin İletişim Listesi
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAdminsOpen(false)}
                aria-label="Kapat"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {contacts.map((c) => {
                  const isFounder =
                    c.is_founder || c.email.toLowerCase() === 'saidnumancaliskan1@gmail.com';
                  return (
                    <li
                      key={c.email}
                      className={`flex items-center justify-between gap-3 px-4 py-3 text-xs ${
                        isFounder ? 'bg-amber-50/50 dark:bg-amber-950/20' : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {isFounder && <Crown className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {c.full_name}
                          </span>
                          {isFounder && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/60 dark:text-amber-300">
                              Kurucu
                            </span>
                          )}
                        </div>
                        <a
                          href={`mailto:${c.email}`}
                          className="mt-0.5 inline-flex items-center gap-1 text-sky-600 hover:underline dark:text-sky-400 break-all"
                        >
                          <Mail className="h-3 w-3 shrink-0" />
                          {c.email}
                        </a>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setAdminsOpen(false)}
                  className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                >
                  Kapat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Veri Gizliliği Modalı */}
      {privacyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          onClick={() => setPrivacyOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Veri Gizliliği ve Güvenliği
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyOpen(false)}
                aria-label="Kapat"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <ul className="space-y-2.5">
                <li className="flex items-start gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">Google Kimlik Doğrulaması:</strong>{' '}
                    Sisteme girişler yalnızca Google OAuth doğrulamasıyla yapılır; sistemde hiçbir kullanıcı şifresi
                    saklanmaz.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">Satır Bazlı Güvenlik (RLS):</strong>{' '}
                    Tüm veriler veritabanı seviyesinde yetki kurallarıyla korunur; her kullanıcı yalnızca yetkili
                    olduğu takım ve alanlara erişebilir.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">Hassas Bilgi Koruması:</strong>{' '}
                    Hassas kişisel verileriniz satır bazlı veritabanı güvenliği ile korunur; yetkisiz kişilerce
                    kesinlikle görüntülenemez ve yalnızca kulüp içi yönetim amacıyla kullanılır.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Lock className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                  <span>
                    <strong className="text-slate-800 dark:text-slate-100">Kulüp İçi Kullanım:</strong>{' '}
                    Kayıtlı bilgiler yalnızca Marmara Üniversitesi Mekatronik Mühendisliği Kulübü takım koordinasyonu
                    amacıyla kullanılır ve üçüncü taraflarla paylaşılmaz.
                  </span>
                </li>
              </ul>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-end">
                <button
                  type="button"
                  onClick={() => setPrivacyOpen(false)}
                  className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 cursor-pointer"
                >
                  Anladım
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {feedbackOpen && (
        <ReportErrorToFounderModal
          mode="user_feedback"
          onClose={() => setFeedbackOpen(false)}
        />
      )}
    </>
  );
}
