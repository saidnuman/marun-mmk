# MMK Yönetim Paneli — Süper Admin Kademeleri Arasındaki Farklar (v7 Güncel)

Bu doküman, **v7** güncellemesiyle birlikte kesinleşen **Standart Süper Admin**, **Tam Yetkili Süper Admin** ve **Kurucu Admin** arasındaki tüm yetki, kota, gizlilik, mesajlaşma ve geri bildirim sınırlarını özetler.

---

## 1. Karşılaştırmalı Yetki Tablosu

| Özellik / Yetki | Standart Süper Admin (`can_manage_admins = false`) | Tam Yetkili Süper Admin (`can_manage_admins = true`) | Kurucu Admin (`saidnumancaliskan1@gmail.com`) |
| :--- | :--- | :--- | :--- |
| **Kişi Kotası** | **En fazla 3 kişi** (DB + Arayüz kilitli) | Kurucu hariç **en fazla 2 kişi** (DB + Arayüz kilitli) | **Kota dışıdır** |
| **Sistemden Çıkarılabilme** | Çıkarılabilir | Çıkarılabilir | **Asla çıkarılamaz** (Kurucu kilidi) |
| **Takımlar, Üyeler, İSG, Onaylar, Kulüp Notları** | Tam erişim (doğrudan işlem & onay) | Tam erişim (doğrudan işlem & onay) | Tam erişim (doğrudan işlem & onay) |
| **T.C. Kimlik No (Aktif Üyeler & Eski Üyeler)** | **GÖREMEZ / EKLEYEMEZ** *(Veritabanı RLS ile kilitli)* | **Görür / Ekler / Düzenler** | **Görür / Ekler / Düzenler** |
| **Drive Güncelle & Dışa Aktar (Excel / PDF)** | **Kapalı** (Arayüz + DB) | **Açık** *(Excel'de T.C. var, PDF'de yok)* | **Açık** *(Excel'de T.C. var, PDF'de yok)* |
| **Dönem / Sezon Geçişi** | **Kapalı** | **Açık** | **Açık** |
| **Admin Ekleme / Silme** | Doğrudan yapamaz; Kurucu + Tam Yetkili onay havuzuna talep düşer | İzin istemeden normal Süper Admin ekleyip silebilir; Standart admin taleplerini onaylar/reddeder | İzin istemeden yapabilir; tüm talepleri onaylar/reddeder; **"Tam Yetki"** rozetinin kontrolü ondadır |
| **"Gözüyle Gör" (Önizleme Modu)** | **Açık** *(veritabanına yazmaz)* | **Açık** *(veritabanına yazmaz)* | **Açık** *(veritabanına yazmaz)* |
| **"Gözüyle Gör"de Mesaj Kutularına Erişim** | **Kapalı** | **Kapalı** | **Açık** *(yalnızca salt-okunur inceleme)* |
| **Birebir (1-1) İzole Mesajlaşma** | Yalnızca **Süper Adminler** ve **Takım Kaptanları** *(Üyelere kapalı)* | **Herkes** (Tüm Üyeler, Kaptanlar, Süper Adminler) | **Herkes** (Tüm Üyeler, Kaptanlar, Süper Adminler) |
| **Grup Sohbet Kanalları** | Yalnızca **Süper Admin Ortak Grubu** *(Takım gruplarına kapalı)* | **Süper Admin Ortak Grubu** + **Tüm Takım Ortak Grupları** | **Süper Admin Ortak Grubu** + **Tüm Takım Ortak Grupları** |
| **Mesaj Geçmişi Silme** | Benden Temizle + Kendi mesajını silme | Benden Temizle + Kendi mesajını silme | Benden Temizle + Kendi mesajını silme + **Kalıcı DB Silme** *(çift doğrulamalı)* |
| **Hata & Geri Bildirim Sistemi** | Hata / Geri bildirim **gönderir** | Hata / Geri bildirim **gönderir** | **Tek alıcıdır** (*"Hata & Geri Bildirimler"* kutusu: okundu/çözüldü, kişiye mesaj at, kalıcı sil) |
| **Alt Bar (Footer) İletişim Listesi** | İkona tıklayınca açılan listede görünür | İkona tıklayınca açılan listede görünür | Doğrudan alt barda e-postası görünür ve listede ilk sıradadır |

---

## 2. Kritik Güvenlik ve Erişim Sınırları

### T.C. Kimlik No Koruması
* **Yetkili Kademeler:** Yalnızca **Kurucu Admin** ve **Tam Yetkili Süper Adminler** T.C. Kimlik No bilgisini görebilir, ekleyebilir ve düzenleyebilir.
* **Standart Süper Admin Yasağı:** Standart Süper Adminler ne aktif üye listesinde ne de **Eski Üyeler (`former_members`)** sekmesinde T.C. verisine erişebilir (veritabanı seviyesinde kilitlidir).
* **Kayıpsız Arşivleme:** Bir Standart Süper Admin bir üyeyi sildiğinde, o üyenin mevcut T.C. kaydı arka planda (`SECURITY DEFINER` RPC ile) Standart Admin'e gösterilmeden kayıpsız olarak `former_members` arşivine aktarılır.
* **Dışa Aktarım:** Excel (`.xlsx`) çıktılarında T.C. yer alır (sadece Kurucu ve Tam Yetkili erişebilir); PDF çıktılarında hiçbir yetki seviyesinde T.C. yer almaz.

### "Gözüyle Gör" (Önizleme Modu) Sınırı
* **Kimlerde Görünür:** Tüm Süper Admin kademelerinde (Kurucu, Tam Yetkili, Standart) görünür. Takım Kaptanları ve Normal Üyelerde yer almaz.
* **Mesaj Gizliliği:** "Gözüyle Gör" modundayken diğer kullanıcıların mesaj kutularını (salt-okunur olarak) görebilme yetkisi **yalnızca Kurucu Admin'e** aittir. Tam Yetkili Süper Adminler dahil diğer tüm adminlerde önizleme modunda mesaj kutusu kapalıdır.

### İzole Mesajlaşma ve Silme Kuralları
* Her birebir sohbet veritabanı/RLS seviyesinde **%100 izoledir**; yalnızca sohbetin katılımcıları okuyabilir.
* Kaptan değişikliği veya üye ayrılışı durumunda ilgili eski 1-1 sohbetler silinmez, **salt okunur Arşiv** bölümüne taşınır.
* **Standart Süper Adminler** normal üyelerle birebir mesajlaşamaz ve **Takım Ortak Sohbet Grupları**na erişemez.
* Her kullanıcı kendi ekranından **"Benden Temizle"** yapabilir ve kendi gönderdiği mesajı silebilir (`content = ''`). Sohbetleri, arşivleri veya geri bildirimleri **veritabanından kalıcı olarak silme** yetkisi yalnızca **Kurucu Admin**'dedir.

### Hata & Geri Bildirim Sistemi
* Kurucu Admin hariç tüm kullanıcılar (Tam Yetkili Admin, Standart Admin, Takım Kaptanı, Normal Üye) hem sistem hatalarında çıkan **"Hatayı Kurucu Admine İlet"** butonuyla hem de sayfa alt barındaki **"Sorun / Geri Bildirim Bildir"** butonuyla bildirim gönderebilir.
* Tüm bildirimler tek yönlü olarak yalnızca **Kurucu Admin**'in Mesajlar sekmesindeki **"Hata & Geri Bildirimler"** kutusuna düşer.