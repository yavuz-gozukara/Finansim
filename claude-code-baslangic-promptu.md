# PROJE BAŞLANGIÇ PROMPTU — Finans + Etkinlik Harcama Yönetimi Uygulaması

> Bu dosyayı Claude Code veya Antigravity'de proje kök dizininde `CLAUDE.md` (ya da eşdeğeri) olarak kaydedin, ya da ilk mesaj olarak doğrudan yapıştırın.

## 0. Hedef

Hem kişisel finans yönetimi hem de grup/etkinlik harcama bölüşümü yapan bir mobil uygulama geliştir. **Nihai hedef: uygulamayı Google Play ve Apple App Store'da yayınlamak.** Bu yüzden en baştan store gereksinimlerine (izinler, gizlilik politikası, hesap silme, veri güvenliği bildirimleri) uygun bir şekilde geliştir.

---

## 1. Teknoloji Stack (kesinleşti — değiştirme, gerekçe istemeden değiştirirsen önce sor)

- **Mobil:** React Native + **Expo** (EAS Build ile hem Google Play hem App Store'a tek koddan derlenebilir)
- **Backend:** Node.js + NestJS (TypeScript)
- **Veritabanı:** PostgreSQL
- **ORM:** Prisma
- **Dosya depolama:** S3 uyumlu (Cloudflare R2) — fiş/fotoğraf için presigned URL
- **Cache/Rate limit:** Redis
- **Push bildirim:** Firebase Cloud Messaging (Expo Notifications üzerinden)
- **Auth:** JWT (access + refresh token)

---

## 2. Kesinleşmiş İş Kuralları

### 2.1 Para birimi ve hassasiyet
Tüm parasal alanlar veritabanında **en küçük birim cinsinden integer** (kuruş) olarak tutulur. Asla float kullanma. Bölüşümde küsürat kalırsa artık kuruşlar deterministik bir kurala göre (örn. ödeyene) dağıtılır, toplam her zaman orijinal tutara eşit kalmalı.

### 2.2 Harcama onay/red akışı (kritik mantık)
1. Harcama oluşturulunca dahil edilen katılımcılar arasında eşit bölünür. Ödeyen kişi kendi payı için otomatik `ACCEPTED` sayılır.
2. Diğer katılımcılara `PENDING` onay isteği gider.
3. Bir katılımcı **reddederse (`REJECTED`)**:
   - O kişi harcamadan tamamen çıkarılır.
   - Kalan tutar, **henüz reddetmemiş** katılımcılar arasında (ödeyen dahil) yeniden eşit bölüştürülür.
   - Yeni tutarla karşılaşan, daha önce `ACCEPTED` durumda olan katılımcıların onayı **sıfırlanır**, tekrar `PENDING`'e düşer ve yeni bildirim gider.
   - Bu işlem zincirleme tetiklenebilir (biri daha reddedebilir). Sadece ödeyen kişi kalana kadar devam eder; o noktada tüm tutar otomatik kesinleşmiş sayılır.
   - Sonsuz döngü riskine karşı: her yeniden bölüştürmede "reddetmiş" kullanıcılar kümesi sadece büyür, asla küçülmez — bu yüzden algoritma sonlu adımda kesin sonlanır.
4. Settlement hesaplaması sadece `ACCEPTED` durumdaki paylar üzerinden yapılır; `PENDING` olanlar kesinleşmemiş borç sayılmaz.

### 2.3 Settlement (hesaplaşma) algoritması
Net bakiye hesabı (`ödediği - kabul edilmiş payı`) → açgözlü (greedy) borç minimizasyonu: en büyük borçlu ile en büyük alacaklıyı eşleştir, `min(|borç|,|alacak|)` kadar öner, biri sıfırlanana kadar tekrarla. O(n log n).

### 2.4 Ödeme kapanışı (settlement'ta "ödedim" işaretleme) — ÇİFT TARAFLI ONAY
- Borçlu "Ödedim" der → kayıt `PENDING_CONFIRMATION` durumuna geçer, alacaklıya bildirim gider.
- Alacaklı "Aldım, onaylıyorum" der → kayıt `CONFIRMED` olur.
- Alacaklı reddederse (yanlışlıkla işaretlendiyse) → kayıt `PENDING_PAYMENT`'a geri döner, borçluya bildirim gider.
- Bu, tek taraflı yanlış/kötüniyetli işaretlemeyi engeller.

### 2.5 Etkinliğe katılım — HER İKİ YOL DA SAHİBİ ONAYI GEREKTİRİR
- Doğrudan davet: sahibi kullanıcıyı davet eder → kullanıcı kabul/red eder (ekstra onay gerekmez, davet zaten sahibinden geliyor).
- Kod ile katılım: kullanıcı kodu girer → bu bir **join-request** oluşturur → sahibine bildirim gider → sahibi kabul/red eder. Sahibi kabul etmeden kullanıcı etkinliğe erişemez.

### 2.6 Harcama düzenleme/silme
Onaylanmış (`ACCEPTED`) bir harcama düzenlenirse, ilgili tüm onaylar sıfırlanır ve yeniden onay istenir (2.2'deki mantıkla aynı prensip).

### 2.7 Etkinlikten ayrılma
Kullanıcının kesinleşmiş (`ACCEPTED`) borcu veya alacağı yoksa etkinlikten ayrılabilir. Varsa, önce settlement'ta borcu/alacağı kapanmalı.

### 2.8 Misafir katılımcı, çoklu para birimi, gelişmiş bölüşüm
Bu sürümde **yok**. Veri modelinde ileride eklenebilecek şekilde yer bırak (örn. `currency` alanı baştan olsun, ama UI'da sadece TL göster; `ExpenseParticipant`'a ileride `share_type` eklenebilir ama MVP'de sadece eşit bölüşüm).

### 2.9 İşlem türü ayrımı (kişisel finans)
`INCOME`, `EXPENSE`, `TRANSFER`, `CC_PURCHASE`, `CC_PAYMENT`, `INVEST_BUY`, `INVEST_SELL` — bu enum'lar birbirine karışmayacak şekilde ayrı ayrı modellenmeli. `CC_PAYMENT` asla ikinci kez `EXPENSE` olarak sayılmamalı; `TRANSFER` asla harcama istatistiğine girmemeli.

### 2.10 Hesap silme akışı (Apple/Google zorunlu tutuyor — Faz 1'de olmalı)
1. **Profil > Hesabı Sil** → uyarı modalı: "Bu işlem geri alınamaz" + aktif borç/alacak varsa engelle ("Önce açık borçlarını/alacaklarını kapatman gerekiyor" mesajıyla — 2.7'deki etkinlikten ayrılma kuralıyla aynı mantık).
2. Engel yoksa → **soft delete**: `User.status = PENDING_DELETION`, `deletion_requested_at` damgalanır, kullanıcı anında oturumdan çıkarılır ve giriş yapamaz.
3. **30 günlük vazgeçme süresi**: bu sürede kullanıcı destek üzerinden hesabı geri isteyebilir (MVP'de manuel destek talebi yeterli, otomatik "geri al" ekranı Faz 3'e ertelenebilir).
4. Süre dolunca arka plan job'ı çalışır: kişisel veriler (ad, soyad, e-posta, IBAN, profil fotoğrafı, telefon) anonimleştirilir/silinir; ancak kullanıcının dahil olduğu **geçmiş etkinlik harcama kayıtları silinmez** — diğer katılımcıların settlement geçmişinin bütünlüğü bozulmasın diye "Silinmiş Kullanıcı" olarak görünmeye devam eder. Bu, KVKK'nın "veri minimizasyonu" ilkesiyle "üçüncü kişilerin haklı menfaati" dengesini gözetir.
5. Aktif banka hesabı/kredi kartı/yatırım verileri tamamen silinir (bunlar sadece kullanıcıya özeldir, başkasını etkilemez).
6. Silme işlemi backend'de idempotent ve loglanabilir olmalı (KVKK md. 12 kapsamında ispat yükümlülüğü için).

---

## 3. Veri Modeli (özet — detaylı şema Prisma'da oluşturulacak)

```
User, Profile, BankAccount, CreditCard, Transaction, Transfer,
InvestmentAccount, InvestmentAsset, Notification,
Event, EventMember, EventJoinRequest, EventExpense,
ExpenseParticipant, ExpenseApproval, Receipt, GalleryItem, Settlement
```
Tüm parasal alanlar: `amount_minor_units INTEGER` + `currency CHAR(3)`.

---

## 4. Store Yayın Gereksinimleri (baştan dikkat edilecek)

**İkisi için de ortak:**
- Gizlilik politikası ve kullanım şartları URL'i (uygulama IBAN, harcama, finansal veri işlediği için zorunlu).
- Hesap silme özelliği **uygulama içinden** yapılabilmeli (Apple 2022'den beri zorunlu tutuyor, Google Play de talep ediyor).
- KVKK (Türkiye) ve muhtemelen GDPR uyumu: kullanıcı verisi export/silme talebi akışı düşünülmeli.
- Uygulama açıklamasında **net şekilde belirtilmeli: gerçek para transferi yapılmıyor**, sadece "kim kime ne kadar borçlu" hesaplanıyor — bu, finansal/ödeme uygulaması kategorisinde ekstra inceleme riskini azaltır.
- Kamera/galeri izni sadece fiş yükleme özelliği kullanılırken istenmeli (runtime permission, "neden gerekli" açıklamasıyla).

**Google Play özel:**
- Data Safety formu (hangi veri toplanıyor, paylaşılıyor mu, şifreleniyor mu) — geliştirme sırasında hangi verinin toplandığını net listele ki form doldurmak kolay olsun.
- Hedef API seviyesi güncel tutulmalı (Expo/EAS bunu genelde otomatik yönetir).

**App Store özel:**
- App Store Review Guideline 3.1.5 (ödeme/para transferi uygulamaları) — biz gerçek transfer yapmadığımız için bu maddeye takılmamalıyız, ama başvuru metninde bunu açıkça belirtmek gerekiyor.
- "Sign in with Apple" seçeneği — eğer başka üçüncü parti girişi (Google Sign-In vb.) eklenirse Apple genelde Apple ile girişi de zorunlu kılıyor; bu MVP'de sadece e-posta/şifre olduğu için şimdilik sorun değil, ama sosyal girişi ileride eklerken hatırla.
- Privacy Nutrition Label (App Store Connect'te doldurulacak veri kategorileri).

---

## 5. Geliştirme Kuralları (Claude Code / Antigravity buna uymalı)

1. Tek seferde devasa kod yazma. Her fazda: önce ne yapılacağını ve neden bu mimarinin seçildiğini açıkla, dosya yapısını göster, sonra kodu yaz.
2. Eksik/sahte fonksiyon bırakma ("burayı sonra doldur" yok).
3. Her aşama için test senaryosu yaz ve çalıştığını doğrula, sonraki faza öyle geç.
4. Para hesaplamalarında floating point kullanma; her zaman integer (kuruş) + test edilmiş bölüştürme mantığı.
5. Aşağıdaki uç durumları mutlaka test et: 2/3/10+ kişilik etkinlik, tek kişinin tüm harcamaları ödemesi, farklı kişilerin farklı harcamalar ödemesi, 2 ve 5 kişi arası bölünen harcamalar, harcama reddi ve zincirleme yeniden bölüşüm, etkinlikten ayrılma, karşılıklı borç mahsuplaşması, çift taraflı ödeme onayı.

---

## 6. MVP Faz Planı

**Faz 1:** Auth + Profil (IBAN/foto opsiyonel) + Etkinlik oluştur/davet/kod-ile-katıl (sahibi onaylı) + Harcama ekle + Onay/Red (zincirleme yeniden bölüşüm dahil) + Settlement ekranı (çift taraflı onay) + **Gizlilik politikası metni** + **Uygulama içi hesap silme akışı** (bkz. 2.10 ve 8).
**Faz 2:** Banka hesabı, kredi kartı, gelir/gider, transfer, kredi kartı borcu ödeme, yatırım (manuel).
**Faz 3:** Fiş yükleme, galeri, push bildirim, gelişmiş grafikler, fiyat API'si, eşit olmayan bölüşüm, misafir katılımcı, çoklu para birimi.

---

## 7. Gizlilik Politikası Taslağı (KVKK uyumlu — Faz 1'de yayınlanacak URL'e konulacak)

> Bu taslak başlangıç noktasıdır; şirket/geliştirici bilgileri netleşince (unvan, adres, iletişim) doldurulmalı ve mümkünse bir hukuk danışmanına gösterilmeli. Yine de MVP'yi store'a göndermeden önce bu metnin bir web sayfasında (statik HTML/markdown yeterli) yayında olması gerekiyor.

```
GİZLİLİK POLİTİKASI

Son güncelleme: [tarih]

1. Veri Sorumlusu
[Uygulama adı] uygulamasının veri sorumlusu [ad/unvan]'dır.
İletişim: [e-posta]

2. Toplanan Veriler
- Kimlik/iletişim verisi: ad, soyad, e-posta, kullanıcı adı
- Opsiyonel: profil fotoğrafı, IBAN
- Finansal veri: kişisel hesap/kart/yatırım bilgileri, etkinlik harcama kayıtları
- Etkinlik verisi: oluşturduğunuz/katıldığınız etkinlikler, harcama onay geçmişi
- Teknik veri: cihaz bilgisi, uygulama kullanım logları (hata ayıklama amaçlı)
Not: Uygulama konum verisi toplamaz. Uygulama gerçek para transferi yapmaz;
yalnızca kullanıcılar arası borç/alacak hesaplaması sunar.

3. Verilerin İşlenme Amacı
- Hesap oluşturma ve kimlik doğrulama
- Etkinlik ve harcama bölüşüm işlevlerinin sağlanması
- Kişisel finans takibi işlevlerinin sağlanması
- Hizmet güvenliğinin sağlanması (dolandırıcılık/kötüye kullanım önleme)

4. Verilerin Paylaşımı
IBAN ve diğer finansal bilgiler yalnızca aynı etkinlikte olan ve size finansal
olarak borçlu/alacaklı olan kullanıcılarla paylaşılır. Verileriniz reklam
amacıyla üçüncü taraflarla paylaşılmaz veya satılmaz.

5. Verilerin Saklanma Süresi
Hesabınız aktif olduğu sürece verileriniz saklanır. Hesap silme talebinde
bulunduğunuzda [uygulamanın hesap silme akışı] işletilir (bkz. madde 7).

6. Veri Güvenliği
Şifreleriniz geri döndürülemez şekilde hash'lenerek saklanır. Veriler
şifreli bağlantılar (HTTPS) üzerinden iletilir.

7. Haklarınız (KVKK md. 11)
- Verilerinizin işlenip işlenmediğini öğrenme
- İşlenmişse buna ilişkin bilgi talep etme
- Düzeltilmesini isteme
- Silinmesini/yok edilmesini isteme (uygulama içinden "Hesabı Sil" ile
  talep edilebilir; bkz. madde 8)
- İşlenen verilerin üçüncü kişilere aktarıldığı hallerde bunların bilgisine
  başvurma

8. Hesap Silme
Uygulama içinden Profil > Hesabı Sil yolunu izleyerek hesabınızı ve kişisel
verilerinizi silme talebinde bulunabilirsiniz. Açık borç/alacağınız varsa
önce bunların kapatılması istenir. Talebiniz 30 gün içinde işleme alınır.

9. İletişim
Sorularınız için: [e-posta]
```

---

## 8. İlk Adım

Faz 1.1 ile başla: proje iskeleti (Expo app + NestJS API + Prisma şeması) kur, klasör yapısını göster, Auth modülünü (kayıt/giriş/JWT) geliştir ve test et. Onaydan sonra Etkinlik modülüne geç.
