import { useEffect, useState } from 'react';
import { Lock, Mail, ShieldCheck, X } from 'lucide-react';
import { fetchSuperAdminContacts } from '../lib/api';
import type { SuperAdminContact } from '../types/database';

export function AdminContactFooter() {
  const [contacts, setContacts] = useState<SuperAdminContact[]>([]);
  const [privacyOpen, setPrivacyOpen] = useState(false);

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

  return (
    <>
      <footer className="mt-10 border-t border-slate-200 bg-white/70 py-3.5 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-center gap-1.5 px-4 text-xs text-slate-500 dark:text-slate-400 sm:px-6">
          {contacts.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="font-medium text-slate-600 dark:text-slate-300">Süper Admin İletişim:</span>
              {contacts.map((c, idx) => (
                <span key={c.email} className="inline-flex items-center gap-1">
                  {idx > 0 && <span className="mx-1 text-slate-300 dark:text-slate-700">•</span>}
                  <span>{c.full_name}</span>
                  <a
                    href={`mailto:${c.email}`}
                    className="text-sky-600 hover:underline dark:text-sky-400"
                  >
                    ({c.email})
                  </a>
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>Kişisel verileriniz satır bazlı güvenlik (RLS) ile korunur ve üçüncü taraflarla paylaşılmaz.</span>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="font-medium text-sky-600 hover:underline dark:text-sky-400 cursor-pointer"
            >
              Veri Gizliliği
            </button>
          </div>
        </div>
      </footer>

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
    </>
  );
}
