import { ShieldAlert, ShieldCheck, LogOut, Wrench, Sun, Moon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

export function ConfigErrorScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-lg w-full rounded-xl border border-amber-200 bg-white p-6 shadow-sm dark:border-amber-800/60 dark:bg-slate-900">
        <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400 mb-3">
          <Wrench className="h-6 w-6 shrink-0" />
          <h1 className="text-lg font-semibold">Supabase Yapılandırması Eksik</h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Uygulama gerçek Supabase bağlantısı gerektirir. Lütfen proje kök dizininde{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">.env</code> dosyası oluşturup{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">VITE_SUPABASE_URL</code> ve{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">VITE_SUPABASE_ANON_KEY</code>{' '}
          değişkenlerini tanımlayın.
        </p>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Adım adım kurulum talimatları için <code className="font-semibold">SETUP.md</code> dosyasına bakın.
        </p>
      </div>
    </div>
  );
}

export function LoginScreen() {
  const { signInWithGoogle, error } = useAuth();
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 relative">
      <button
        type="button"
        onClick={toggleTheme}
        className="absolute top-4 right-4 rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        title={theme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
  <div className="flex flex-col items-center text-center">
    <img
      src={`${import.meta.env.BASE_URL}logo.png`}
      alt="MMK Logo"
      className="mb-4 h-16 w-16 rounded-xl object-contain"
    />
    <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
      Marmara Üniversitesi Mekatronik Mühendisliği Kulübü
    </h1>
    <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
      Takım Koordine Yönetim Paneli
    </p>
  </div>

        <div className="mt-8">
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full flex items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-xs hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700/80 transition-colors cursor-pointer"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            Google ile Giriş Yap
          </button>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 text-left dark:border-slate-800 dark:bg-slate-950/60">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
              Verileriniz uçtan uca koruma altındadır. Kişisel bilgileriniz tamamen gizlidir; sistemde yalnızca yetkili
              olduğunuz alanlar görüntülenir ve bilgileriniz üçüncü taraflarla paylaşılmaz.
            </p>
          </div>

          <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Yalnızca kulüp kayıtlarında tanımlı Google hesapları erişebilir.
          </p>
        </div>
      </div>
    </div>
  );
}

export function UnauthorizedScreen() {
  const { profile, session, signOut } = useAuth();
  const email = profile?.email || session?.user?.email || '';

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-md w-full rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm dark:border-rose-900/70 dark:bg-slate-900">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/70 dark:text-rose-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900 dark:text-white">Yetkisiz Erişim</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          <span className="font-medium text-slate-900 dark:text-white">{email}</span> adresi sistemde herhangi bir
          yönetici veya takım kaydıyla eşleşmiyor.
        </p>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Erişim talebi için takım kaptanınız veya MMK Süper Admin ile iletişime geçiniz.
        </p>
        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Farklı Hesapla Giriş Yap
        </button>
      </div>
    </div>
  );
}
