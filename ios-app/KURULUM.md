# Kürşat Finans — iPhone / iPad Kurulum Rehberi

Bu klasördeki `KeloFinans.xcodeproj` projesi, **Atelier Wealth** tasarımını sıfır dış bağımlılıkla gerçek bir Apple (iOS 16+) uygulamasına dönüştürür ve şu native özellikleri ekler:

- **Gerçek Face ID / Touch ID Kilidi** + Çoklu Görev ekranında otomatik bakiye gizleme
- **Apple Keychain** içinde donanım şifreli GitHub Token saklama
- **iPhone Haptic (Titreşim)** geri bildirimi
- **iOS Paylaşım Menüsü** ile CSV / JSON yedek paylaşımı
- **Offline-first** dahili `kft://app/` paketlemesi + canlı `prices.json` çekimi

---

## iPhone'a Kurulum (5 Adım)

1. **Xcode'u İndirin:** Mac App Store'dan ücretsiz **Xcode**'u kurun ve ilk açılışta iOS Platform bileşeninin yüklenmesine izin verin.
2. **Projeyi Açın:** `ios-app/KeloFinans.xcodeproj` dosyasına çift tıklayın.
3. **Apple ID İmzasını Seçin:**
   - Sol panelden en üstteki **KeloFinans** proje ikonuna → **Signing & Capabilities** sekmesine girin.
   - **Team** alanından kendi Apple ID'nizi (Personal Team) seçin.
   - Eğer Bundle Identifier hatası verirse `com.kursat.kelofinans` değerini örn. `com.kursat.kelofinans2026` gibi benzersiz bir ada değiştirin.
4. **iPhone'u Hazırlayın & Çalıştırın:**
   - iPhone'u kablo ile Mac'e bağlayın (veya aynı Wi-Fi'da eşleyin).
   - iPhone'da **Ayarlar → Gizlilik ve Güvenlik → Geliştirici Modu (Developer Mode)** seçeneğini açın.
   - Xcode üst barından hedef cihaz olarak kendi iPhone'unuzu seçip **▶ Run (`⌘R`)** tuşuna basın.
5. **İlk Açılışta Sertifikaya Güvenin:**
   - iPhone'da uygulama ilk kez açılmadan önce **Ayarlar → Genel → VPN ve Aygıt Yönetimi** altından kendi Apple ID geliştirici profilinize **"Güven"** deyin.

---

## Haftalık İmza Yenileme ve Veri Güncelleme

- **3–6. Günde 10 Saniyede Yenileme:** Sürenin bitmesini beklemeden iPhone Mac ile aynı Wi-Fi'dayken Xcode'da `⌘R` basmanız yeterlidir. Sayaç **tekrar 7 güne sıfırlanır** ve hiçbir veriniz silinmez.
- **Web Tasarımını Güncellediğinizde:** Terminalde `./ios-app/sync-web.sh` çalıştırıp Xcode'dan tekrar `⌘R` yapmanız yeni web kodunu uygulamaya paketler.
