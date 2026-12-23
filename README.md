# MMK Yönetim Paneli - Kullanım Kılavuzu

**MMK Yönetim Paneli**, Marmara Üniversitesi Mekatronik Kulübü (MMK) takımlarının, üyelerinin, İSG durumlarının, izole iletişim süreçlerinin ve dönem arşivlerinin tek bir merkezden güvenle yönetilmesi için geliştirilmiş web uygulamasıdır.

---

## Ne İşe Yarar?

- **Merkezi Takım ve Üye Yönetimi:** Tüm takımlar, kaptanlar, birim sorumluları, üyeler ve İSG belge durumları tek panelden takip edilir.
- **Şifresiz Google Girişi:** Kullanıcılar ek şifre oluşturmadan, yalnızca veritabanında kayıtlı Google (Gmail) hesaplarıyla giriş yapar.
- **Onaylı Düzenleme Akışı:** Takım kaptanları kendi takımlarında taslak düzenleme yapıp Süper Admin onayına gönderir.
- **İzole ve Gruplu Mesajlaşma & Geri Bildirim:** Tüm roller yetkisi dahilindeki kişilerle ve takım kanallarıyla izole şekilde mesajlaşabilir; sistem hatalarını veya geri bildirimlerini doğrudan Kurucu Admine iletebilir.
- **Dönem (Sezon) Yönetimi:** Eğitim-öğretim yılı bazlı (`2026-2027`, `2027-2028` vb.) arşivleme ve yeni döneme kontrollü geçiş sağlar.
- **Tek Tıkla Raporlama ve Drive Senkronizasyonu:** Panel verileri yerel Excel (`.xlsx`) / PDF olarak dışa aktarılabilir ve tek tıkla Google Drive klasörüne senkronize edilir.

---

## Yetki Hiyerarşisi ve Birleşik Yetki (Union)

Sistem, veritabanı seviyesinde (RLS) korunan katmanlı bir yetki yapısıyla çalışır:

| Rol | Yetki Kapsamı |
| :--- | :--- |
| **Kurucu Admin** *(Kota dışı, çıkarılamaz)* **& Tam Yetkili Süper Adminler** *(Max 2)* | Tüm verilere, T.C. Kimlik No bilgisine, dönem geçişine, admin yönetimine, dışa aktarmaya (Excel/PDF), Google Drive senkronizasyonuna ve tüm sohbet/takım kanallarına yetkilidir. *(Gözüyle Gör modunda mesaj kutusu inceleme ve sohbetleri kalıcı silme yalnızca Kurucu Admine özeldir.)* |
| **Standart Süper Adminler** *(Max 3)* | Takım/üye yönetimi, kaptan taleplerini onaylama, Süper Admin grubu ve takım kaptanlarıyla mesajlaşma işlemlerini yapar. *(T.C. Kimlik No, Drive/Dışa Aktar, dönem geçişi ve doğrudan admin ekleme/silme kapalıdır.)* |
| **Takım Kaptanları** *(Takım başına max 2)* | Yalnızca kendi takımlarında taslak düzenleme (üye ekleme/çıkarma/düzenleme, takım adı değişikliği) yapıp Süper Admin onayına gönderebilir; kendi takım kanalı, takım üyeleri ve tüm Süper Adminlerle mesajlaşabilir. *(Takım durumunu, İSG bilgisini ve T.C.'yi değiştiremez/göremez.)* |
| **Üyeler ve Birim Sorumluları** | Yalnızca kendi takımlarını salt okunur görüntüler (diğer üyelerin kişisel iletişim ve öğrenci bilgileri maskelenir); kendi takım kanalı, takım kaptanları, Kurucu ve Tam Yetkili Süper Adminlerle mesajlaşabilir. |

### Birleşik Yetki (Union / Şapkaları Toplama)
Sistem, birden fazla görevi olan kullanıcıları tek bir baskın role sıkıştırmak yerine **sahip oldukları tüm rollerin yetkilerini birleştirir**:
- **Süper Admin + Takım Kaptanı / Üyesi:** Panel Süper Admin olarak açılır; ancak Mesajlar bölümünde admin yetkilerine ek olarak kendi takımının ortak kanalına ve (kaptansa) üyeleriyle birebir sohbete de erişir. *(Diğer takımların kısıtlamaları, T.C. ve Drive sınırları korunur.)*
- **Çoklu Takım Rolü (Örn. A Takımı Kaptanı + B Takımı Üyesi):** Üstteki takım seçicide üyesi/kaptanı olunan tüm takımlar rol rozetiyle listelenir. Düzenleme butonları ve veri maskelemesi **o an seçili takımdaki yetkiye göre** otomatik değişir; Mesajlar bölümünde ise her iki rolün erişebildiği kanallar ve kişiler bir arada görünür.

---

## Sistem Çalışma Mantığı ve Dikkat Edilmesi Gerekenler

### 1. Tek Doğruluk Kaynağı (`Panel → Google Drive`)
- Sistemde asıl veri kaynağı her zaman **Yönetim Paneli (Supabase veritabanı)**'dır.
- Google Drive senkronizasyonu **tek yönlü** çalışır (`Panel → Google Drive`).
- **"Drive Güncelle"** butonuna basıldığında sistem, paneldeki güncel verilerle Excel (`.xlsx`) dosyalarını yeniden üretir ve Drive'daki mevcut dosyaların **doğrudan üzerine yazar**.
- **Dikkat:** Google Drive'daki sistem Excel dosyalarının (`MMK_TAKIMLAR_...`, `Takimlar/<TakımAdı>_...`, `eski_uyeler_...`) içinde **elle düzenleme yapmayın**. Manuel değişiklikler bir sonraki Drive güncellemesinde uyarı vermeden ezilir. Tüm güncellemeler mutlaka panel üzerinden yapılmalıdır.

### 2. Google Drive Klasör Yapısı ve Ek Dosya Kullanımı
- Sistem, tanımlı ana klasör altında her eğitim-öğretim yılı için bir dönem klasörü (örn. `2026-2027/`) ve bunun içinde takım listelerini tutan `Takimlar/` alt klasörünü yönetir.
- **Klasöre yeni dosya/klasör eklemek güvenlidir:** Aynı Drive klasörünün içine kulübe ait başka dosyalar (PDF, sunum, görsel, duyuru vb.) veya farklı alt klasörler ekleyebilirsiniz; sistem yalnızca kendi oluşturduğu Excel dosyalarına müdahale eder. *(Kendi eklediğiniz dosyalara `MMK_TAKIMLAR_`, `eski_uyeler_` veya `<TakımAdı>_<dönem>_` öneklerini vermemeye dikkat edin.)*
- **Kendi Kendini Onarma (Self-Healing):** Sistem tarafından yönetilen bir Excel dosyası veya alt klasör Drive'dan yanlışlıkla silinir ya da çöp kutusuna atılırsa, bir sonraki **"Drive Güncelle"** işleminde sistem hata vermek yerine eksik klasör/dosyayı veritabanından sıfırdan yeniden oluşturur.
- **Paylaşım Önerisi:** Yanlışlıkla manuel düzenleme yapılmasını önlemek için Drive klasörünü diğer yetkililer ve üyelerle **"Görüntüleyici" (Salt Okunur)** olarak paylaşmanız önerilir.

### 3. Veri Gizliliği, Mesajlaşma, E-posta ve Arşivleme
- **T.C. Kimlik No Gizliliği:** Yalnızca **Kurucu Admin ve Tam Yetkili Süper Adminler** tarafından görüntülenebilir/düzenlenebilir ve yalnızca Excel (`.xlsx`) çıktılarında yer alır. **Standart Süper Adminler** (Eski Üyeler arşivi dahil), Takım Kaptanları, normal üyeler ve tüm **PDF çıktıları** T.C. Kimlik No bilgisine erişemez.
- **İzole Mesajlaşma ve Arşiv:** Birebir sohbetler veritabanı seviyesinde izoledir. Kaptan değiştiğinde veya bir üye takımdan ayrıldığında ilgili eski sohbet silinmez, salt okunur **Arşiv** bölümüne taşınır. Kullanıcılar yalnızca kendi mesajlarını silebilir veya sohbeti kendi ekranlarından temizleyebilir.
- **E-posta ile Erişim:** Sisteme giriş yalnızca veritabanında kayıtlı Google (Gmail) adresleriyle yapılır. Süper Adminler ve Takım Kaptanları için e-posta zorunludur; diğer roller e-postasız kaydedilebilir (ancak e-posta eklenene kadar giriş yapamazlar). Bir üye için en fazla **2 e-posta** tanımlanabilir.
- **Eski Üyeler Arşivi:** Bir üye takımdan silindiğinde aktif erişimi anında kesilir ve kaydı geçmiş dönem takibi için **Eski Üyeler** arşivine (`former_members`) aktarılır. Üye bilgilerini düzenlemek (e-posta veya görev değişikliği gibi) kişiyi eski üyelere düşürmez.

### 4. Dönem Geçişi (Sezon Yenileme)
- Her yıl Haziran ayı itibarıyla **Kurucu veya Tam Yetkili Süper Admin** onayıyla yeni döneme (örn. `2027-2028`) geçilebilir.
- Geçiş sırasında mevcut dönemin salt okunur arşivi (**Dönem Geçmişi**) kaydedilir, aktif takımlar yeni döneme devreder, isteğe bağlı olarak tüm üyelerin İSG durumları sıfırlanır ve yeni dönem için Drive'da temiz bir alt klasör açılır.

---

## Teknik Altyapı

- **Önyüz:** React, Vite, TypeScript, Tailwind CSS
- **Veritabanı ve Kimlik Doğrulama:** Supabase (PostgreSQL, Row Level Security, Google OAuth, Realtime)
- **Entegrasyonlar:** Google Drive API v3, Excel (`.xlsx`) ve PDF dışa aktarım
- **Yayınlama:** GitHub Pages (GitHub Actions)