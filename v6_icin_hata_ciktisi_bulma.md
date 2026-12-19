# v6 Google Drive Senkronizasyonu — Salt-Okunur Denetim ve Hata Analizi Raporu

> **Denetim Tarihi:** 19.12.2026  
> **Kapsam:** `src/lib/googleDrive.ts`, `src/components/DriveSyncModal.tsx`, `src/lib/exportExcel.ts`, `src/lib/api.ts`, `src/components/SuperAdminView.tsx`, `supabase/schema.sql`

---

## 1. "Ana Drive klasörü bulunamadı" Hatasının Kesin Kök Sebebi

### Kesin Kök Sebep: OAuth Scope (`drive.file`) ile Mevcut/Paylaşılan Ana Klasörde `GET /files/{id}` Çelişkisi

`src/lib/googleDrive.ts` (satır 28) üzerinde kullanılan OAuth scope:
```ts
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
```

Token istemcisi bu scope ile başlatılıyor (`src/lib/googleDrive.ts`, satır 114–116):
```ts
const tokenClient = window.google.accounts.oauth2.initTokenClient({
  client_id: clientId,
  scope: DRIVE_SCOPE,
```

- Google Drive API'nin **`drive.file`** scope'u, uygulamaya **yalnızca bu uygulamanın kendisinin oluşturduğu veya Google Picker ile kullanıcının uygulama üzerinden seçtiği** dosya/klasörlere erişim verir.
- Kullanıcının Google Drive arayüzünde elle oluşturduğu veya kendisiyle paylaşılmış mevcut bir klasörün ID'sini kopyala-yapıştır ile panele girmesi bu klasörü `drive.file` kapsamına **dahil etmez**.
- v6 ile eklenen ana klasör ön-kontrolü (`src/lib/googleDrive.ts`, satır 602–610) bu klasör ID'sine doğrudan `GET /drive/v3/files/{id}` çağrısı yapmaktadır:
  ```ts
  if (cleanRoot) {
    const rootMeta = await getDriveItemMetadata(accessToken, cleanRoot, 'Ana Drive Klasörü');
    if (!rootMeta || rootMeta.trashed === true || rootMeta.mimeType !== FOLDER_MIME) {
      throw new DriveApiError(
        "Ana Drive klasörü bulunamadı veya erişim yetkiniz yok. Lütfen klasör ID'sini kontrol edin.",
        404,
      );
    }
  }
  ```
- Google Drive API, `drive.file` scope'u dışındaki bir ID'ye `GET /files/{id}` atıldığında güvenlik gereği (`403` yerine) **HTTP `404 Not Found`** döner.
- `getDriveItemMetadata()` (`src/lib/googleDrive.ts`, satır 269–293) `allowNotFound = true` ile çağrıldığı için `404` yanıtında Google API'nin ham hata gövdesini okumadan/loglamadan `null` döndürür:
  ```ts
  const res = await fetchDriveWithRetry(
    url,
    () => ({
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }),
    contextLabel,
    true,
  );

  if (res.status === 404) {
    return null;
  }
  ```
- Sonuç olarak `cleanRoot` geçerli ve doğru olsa bile `!rootMeta` koşulu tetiklenir ve her seferinde `"Ana Drive klasörü bulunamadı veya erişim yetkiniz yok. Lütfen klasör ID'sini kontrol edin."` hatası fırlatılır.

### Diğer 5 Şüphe Noktasının Kod İncelemesi
1. **Hata Yutma (Error Masking):** `401`, `403`, `400`, `429`, `5xx` yanıtları `fetchDriveWithRetry` içinde (`src/lib/googleDrive.ts`, satır 185–206) ayrıştırılıp fırlatılır; ancak **`404` durumunda** `allowNotFound = true` nedeniyle ham gövde okunmadan `null` dönülür ve **hiçbir yerde `console.error` / ham API hata loglaması yapılmaz** (`src/lib/googleDrive.ts`, satır 191–193 ve 288–290). Ayrıca `rootMeta.trashed === true`, `rootMeta.mimeType !== FOLDER_MIME` ve `!rootMeta` durumlarının üçü de aynı `404` mesajında birleştirilmiştir (satır 604–609).
2. **Klasör ID / URL Ayıklama:** `extractDriveFolderId()` (`src/lib/googleDrive.ts`, satır 60–75) `/folders/<ID>` (sonundaki `?usp=sharing`, `?usp=drive_link`, `/` dahil) ve `[?&]id=<ID>` biçimlerini doğru ayıklar; `encodeURIComponent(itemId)` (satır 275) temiz ID'yi bozmaz. *(Uç durum: `/folders/` içermeyen ancak sonunda `?usp=sharing` kalan bir metin yapıştırılırsa satır 74 yalnızca `/` temizler, `?` parametresini temizlemez.)*
3. **Supabase / State Okuma:** Klasör ID `app_settings` tablosunda `key = 'drive_folder_id'` olarak kaydedilir (`src/lib/api.ts`, satır 549–565; `src/components/DriveSyncModal.tsx`, satır 104) ve `SuperAdminView`'dan `initialFolderId={settings.drive_folder_id || ''}` olarak aktarılır (`src/components/SuperAdminView.tsx`, satır 1413). "Drive'ı Güncelle" butonuna basıldığında eski prop yerine güncel `folderInput` state'i okunup `rootDriveFolderId: cleanId` olarak gönderilir (`src/components/DriveSyncModal.tsx`, satır 131–146). *(Not: "Kaydet" butonu `onSyncComplete()` çağırmadığı için modal kapatılıp açılmadan `SuperAdminView.settings` yenilenmez, ancak aynı oturumda `folderInput` günceldir.)*
4. **Drive API Parametreleri:** Tüm `GET`, `POST`, `PATCH` isteklerinde `supportsAllDrives=true` ve tüm `files.list` aramalarında `supportsAllDrives=true&includeItemsFromAllDrives=true` eklenmiştir (`src/lib/googleDrive.ts`, satır 276, 311, 340, 414, 450, 474).
5. **Token & Header Kontrolü:** `Authorization: Bearer ${accessToken}` tüm isteklerde doğru gönderilir. `401 Unauthorized` kontrolü `allowNotFound` kontrolünden **önce** çalışır (`src/lib/googleDrive.ts`, satır 185–193); yani süresi dolmuş token (`401`) yanlışlıkla klasör bulunamadı (`404`) hatasına düşmez.

---

## 2. v6 Kontrol Tablosu

| Madde | Durum | Dosya & Satır | Kısa Açıklama |
|---|---|---|---|
| **A) Yetki ve Güvenlik** — Drive Güncelle & DB yazma yalnızca Kurucu + Tam Yetkili | `UYGUN` | `src/components/SuperAdminView.tsx` (102, 1407); `supabase/schema.sql` (770–773, 871–875) | Arayüzde `canExportAndDrive`, DB'de `app_settings` ve `academic_terms` RLS ile `teams` Drive trigger'ı `is_full_super_admin()` ile kilitli. |
| **B1) Ana Klasör Kontrolü** — `trashed === false` kontrolü ve boş ID davranışı | `HATALI` | `src/lib/googleDrive.ts` (28, 602–610) | `trashed === true` ve `mimeType` kontrolü var; boş ID'de `if (cleanRoot)` atlanıp kullanıcının Drive kökünde (`parentFolderId: undefined`) işlem yapılır. Ancak `drive.file` scope'u nedeniyle mevcut/paylaşılan ana klasör `404` dönüp işlemi blokluyor. |
| **B2) Dönem & `Takimlar/` Klasörü Doğrulama** — `fields=id,name,trashed,parents` | `UYGUN` | `src/lib/googleDrive.ts` (276, 361–398, 615–656) | `getDriveItemMetadata` ile `id,name,mimeType,trashed,parents` okunuyor; `ensureDriveSubfolder` hem dönem klasöründe hem `Takimlar/` klasöründe çağrılıyor. |
| **B3) Silinmiş/Çöpte/Taşınmış Klasör Onarımı** — ara → oluştur → Supabase'e yaz | `HATALI` | `src/lib/googleDrive.ts` (28, 369–398, 623–656) | Mantık (doğrula → ara → oluştur → `updateAcademicTermDriveIds`) doğru yazılmış; fakat `drive.file` scope'u nedeniyle elle oluşturulmuş veya başka kullanıcı tarafından açılmış mevcut klasörler `searchActiveFolder` aramasında görünmez. |
| **C1) Aşama 1 Dosya Doğrulama** — `GET /files/{id}`, `trashed === false`, doğru `parents` | `UYGUN` | `src/lib/googleDrive.ts` (509–529) | `getDriveItemMetadata` ile `trashed !== true` ve `parents.includes(targetFolderId)` doğrulanıp yalnızca uygunsa `PATCH` atılıyor. |
| **C2) Aşama 2 İsim Önekiyle Arama** — `in parents and trashed=false and name contains`, `modifiedTime desc` | `HATALI` | `src/lib/googleDrive.ts` (28, 400–433, 532–551) | Sorgu ve `orderBy=modifiedTime desc` + `relinked` DB güncellemesi doğru; ancak `drive.file` scope'u nedeniyle uygulamanın kendisinin oluşturmadığı (ör. paylaşılan klasördeki başka bir adminin/kullanıcının yüklediği) dosyalar listede görünmez. |
| **C3) Aşama 3 Sıfırdan Yeniden Oluşturma** — standart isim + yeni ID DB'ye yazma | `UYGUN` | `src/lib/googleDrive.ts` (553–565, 675–680, 721–726, 771–776) | Eşleşme yoksa `POST` ile yeni `.xlsx` oluşturulup `onPersistIds` ile Supabase'e kaydediliyor. |
| **C4) Çöp Kutusu Koruması** — `trashed === true` dosyaya `PATCH` atılmaması | `UYGUN` | `src/lib/googleDrive.ts` (426, 516) | Aşama 1'de `meta.trashed !== true` şartı var; çöpteki dosya `PATCH` edilmeden Aşama 2/3'e düşüyor. |
| **D1) `eski_uyeler_tumdonem` Tam Kurtarma** — tüm dönemler ayrı sayfalar (sheet) | `UYGUN` | `src/lib/googleDrive.ts` (709–727); `src/lib/exportExcel.ts` (277–335) | `buildFormerMembersWorkbook` tüm `formerMembers` kayıtlarını `season_name` alanına göre gruplayıp her dönem için ayrı sheet üretiyor. |
| **D2) v2–v5 Excel Formatı** — T.C. No + çift e-posta `\n`, `wrapText`, dinamik satır yüksekliği | `UYGUN` | `src/lib/exportExcel.ts` (60–103, 118–131, 305–331) | T.C. Kimlik No dahil, `formatMemberEmailsForExport(..., '-')`, `wrapText: true`, `hpt: 36` (2 e-posta) ve dinamik `!cols` genişliği uygulanmış. |
| **E1) Auto-Retry (Exponential Backoff)** — `429`/`5xx` ve ağ hatasında maks. 2 tekrar | `UYGUN` | `src/lib/googleDrive.ts` (32–33, 173–221) | `RETRY_DELAYS_MS = [1000, 2500]`, `RETRYABLE_STATUSES = {429, 500, 502, 503, 504}` ve ağ hatalarında maks. 2 kez otomatik yeniden deneme mevcut. |
| **E2) `401 Unauthorized` Akışı** — Türkçe mesaj + yeniden yetkilendirme | `UYGUN` | `src/lib/googleDrive.ts` (151–153, 185–189); `src/components/DriveSyncModal.tsx` (343–353) | `401`'de token temizleniyor, anlaşılır Türkçe mesaj ve `forceReauth: true` (`prompt: 'consent'`) ile "Google Drive Yeniden Yetkilendir" butonu sunuluyor. |
| **E3) Kısmi Hata Toleransı, Rozetler ve Seçici Tekrar Deneme** | `UYGUN` | `src/lib/googleDrive.ts` (592, 659–797); `src/components/DriveSyncModal.tsx` (193–226, 360–384) | Her dosya kendi `try/catch` bloğunda çalışıyor; 4 rozet (`Güncellendi`, `Yeniden bağlandı`, `Yeniden oluşturuldu`, `Hata`), özet satırı ve yalnızca başarısız `taskKey`'leri çalıştıran "Hatalı Dosyaları Tekrar Dene" butonu mevcut. |

---

## 3. Tespit Edilen Hatalar / Eksikler Özeti

1. **Kritik Hata — OAuth Scope Uyumsuzluğu (`drive.file`):** `src/lib/googleDrive.ts` (satır 28) üzerinde `https://www.googleapis.com/auth/drive.file` kullanıldığı için uygulamanın kendisinin oluşturmadığı mevcut/paylaşılan ana Drive klasöründe `GET /files/{id}` çağrısı Google tarafından `404` ile reddediliyor ve senkronizasyon başlamadan duruyor. Aynı scope kısıtı Aşama 2 dosya/klasör aramalarında da başka kullanıcıların/elle oluşturulmuş öğelerin görünmesini engelliyor.
2. **Hata Gizleme / Teşhis Eksikliği:** `src/lib/googleDrive.ts` (satır 288–290 ve 604–609) bloklarında `404` yanıtının ham gövdesi okunmuyor/loglanmıyor ve `!rootMeta`, `trashed === true` ile `mimeType !== FOLDER_MIME` durumları tek bir genel mesaj altında birleştiriliyor.
3. **Küçük Uç Durum — `extractDriveFolderId` Sorgu Parametresi:** `src/lib/googleDrive.ts` (satır 74) `/folders/` içermeyen ancak sonuna `?usp=sharing` gibi parametre eklenmiş ham bir ID girilirse sorgu kısmını temizlemiyor.
4. **Küçük State Gecikmesi — "Kaydet" Butonu:** `src/components/DriveSyncModal.tsx` (satır 99–111) içindeki `handleSaveFolder` kayıttan sonra `onSyncComplete()` çağırmadığı için, kullanıcı senkronizasyon yapmadan modalı kapatıp hemen tekrar açarsa `SuperAdminView` içindeki `settings.drive_folder_id` bir sonraki tam yenilemeye kadar eski değerde kalabilir.
