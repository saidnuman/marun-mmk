# MMK (Marmara Üniversitesi Mekatronik Kulübü) — Kurulum ve Yayınlama Rehberi

Bu rehber, **MMK Takım, Üye ve İSG Yönetim Paneli** uygulamasını sıfırdan **Supabase**, **Google Cloud (OAuth + Drive API)** ve **GitHub Pages** üzerinde çalışır hale getirmeniz için tüm adımları içerir.

---

## 1. Supabase Projesi Oluşturma ve Veritabanı Kurulumu

1. [Supabase Dashboard](https://supabase.com/dashboard) üzerinden yeni bir proje oluşturun.
2. Sol menüden **SQL Editor** ekranını açın ve **New Query** butonuna tıklayın.
3. Proje içindeki `supabase/schema.sql` dosyasının tüm içeriğini yapıştırıp **Run** ile çalıştırın.
   - Bu işlem 7 tabloyu, enum tipini, indeksleri, RLS (Row Level Security) politikalarını, kaptan/İSG güvenlik tetikleyicilerini, atomik onay RPC fonksiyonlarını ve Realtime yayınını kurar.
4. Ardından `supabase/seed.sql` dosyasını açın:
   - `BURAYA_SUPER_ADMIN_GMAIL_YAZ` yer tutucusunu ilk Süper Admin'in gerçek Gmail adresiyle (küçük harfle) değiştirin.
   - SQL Editor'de çalıştırın.
5. **Project Settings → API** bölümünden şu iki değeri not alın:
   - `Project URL` (`VITE_SUPABASE_URL`)
   - `anon public` key (`VITE_SUPABASE_ANON_KEY`)

---

## 2. Google Cloud Console (OAuth Client ID ve Drive API v3)

Bu uygulama iki noktada Google kullanır:
1. **Giriş (Tüm Kullanıcılar):** Supabase Google OAuth ile yalnızca kimlik doğrulama (Drive izni istenmez).
2. **Drive Güncelle (Sadece Süper Admin, İsteğe Bağlı):** Google Identity Services (GIS) ile `https://www.googleapis.com/auth/drive.file` izni.

### Adımlar:
1. [Google Cloud Console](https://console.cloud.google.com/) üzerinde yeni bir proje oluşturun (veya mevcut projenizi seçin).
2. **APIs & Services → Library** bölümünden **Google Drive API** servisini arayıp **Enable** edin.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding / Audience):
   - User Type: **External** seçin.
   - Uygulama adını (örn. `MMK Yönetim Paneli`) ve destek e-postasını girin.
   - **Scopes** kısmına `.../auth/drive.file` kapsamını ekleyebilirsiniz (veya GIS on-demand ister).
   - Uygulama test modundaysa Süper Admin ve kulüp test hesaplarını **Test users** listesine ekleyin (yayına alınca herkes girebilir).
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorized JavaScript origins** alanına aşağıdakileri ekleyin:
     - `http://localhost:5173`
     - `https://<GITHUB_KULLANICI_ADINIZ>.github.io`
   - **Authorized redirect URIs** alanına Supabase callback adresinizi ekleyin:
     - `https://<SUPABASE_PROJE_ID>.supabase.co/auth/v1/callback`
5. Oluşan **Client ID** (`*.apps.googleusercontent.com`) ve **Client Secret** değerlerini kopyalayın.

### Supabase Google OAuth Aktivasyonu:
1. Supabase Dashboard → **Authentication → Providers → Google** sekmesini açın.
2. **Enable Sign in with Google** seçeneğini aktif edin.
3. Google Cloud'dan aldığınız **Client ID** ve **Client Secret** bilgilerini yapıştırıp kaydedin.
4. **Authentication → URL Configuration** bölümünde:
   - **Site URL:** `https://<GITHUB_KULLANICI_ADINIZ>.github.io/<REPO_ADINIZ>/`
   - **Redirect URLs** listesine aşağıdakileri ekleyin:
     - `http://localhost:5173/**`
     - `https://<GITHUB_KULLANICI_ADINIZ>.github.io/<REPO_ADINIZ>/**`

---

## 3. Ortam Değişkenleri (`.env`) ve Yerel Çalıştırma

Proje kök dizininde `.env.example` dosyasını kopyalayarak `.env` dosyası oluşturun:

```env
VITE_SUPABASE_URL=https://PROJE_ID.supabase.co
VITE_SUPABASE_ANON_KEY=SUPABASE_ANON_KEY
VITE_GOOGLE_CLIENT_ID=GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com
```

Yerel geliştirme sunucusunu başlatmak için:

```bash
npm install
npm run dev
```

Tarayıcıda `http://localhost:5173` adresini açıp Süper Admin Gmail hesabınızla giriş yapın.

---

## 4. GitHub Actions ile GitHub Pages'e Otomatik Deploy

Proje, `.github/workflows/deploy.yml` dosyası, `vite.config.ts` (`base: './'`), `HashRouter` ve `public/404.html` ile GitHub Pages'e tam uyumlu hazırlanmıştır.

1. Projeyi GitHub'da bir depoya (`main` dalına) push edin.
2. GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yolunu izleyip şu 3 gizli değişkeni ekleyin:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_GOOGLE_CLIENT_ID`
3. GitHub deposunda **Settings → Pages** bölümüne gidin:
   - **Build and deployment → Source** seçeneğini **GitHub Actions** olarak değiştirin.
4. `main` dalına yapılan her push sonrası (veya **Actions → Deploy MMK Panel to GitHub Pages → Run workflow** ile) site otomatik derlenip yayınlanır.

---

## 5. Google Drive Klasör Ayarı (İlk Kullanım)

1. Süper Admin olarak panele giriş yapın.
2. Google Drive'da MMK Excel dosyalarının tutulacağı klasörü açın ve URL'deki `/folders/` sonrasındaki klasör ID'sini kopyalayın.
3. Panelde **Drive Güncelle** butonuna basın, klasör ID'sini yapıştırıp **Kaydet**'e tıklayın.
4. **Drive'ı Güncelle** butonuna bastığınızda yalnızca o an için Google Drive (`drive.file`) izni istenir; `MMK_TAKIMLAR.xlsx` ve tüm takımların `.xlsx` dosyaları otomatik oluşturulur/güncellenir.
