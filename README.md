# Öğrenci Bütçe Takibi

Öğrencilerin gelirini, harcamalarını ve birikimini takip edip ne kadar harcanabilir parası kaldığını görmesini sağlayan basit bir web uygulaması. Arayüz Türkçe, para birimi Türk lirası (₺). Kurulum veya bağımlılık gerektirmez.

## Özellikler

- Gelen para, toplam harcama, birikim ve kalan harcanabilir para özet kartları
- Bütçe aşıldığında açık uyarı (eksi tutar gizlenmez)
- Gelir ekleme (tutar, tarih, isteğe bağlı açıklama)
- Harcama ekleme (tutar, kategori, tarih, isteğe bağlı açıklama)
- Kategoriler: Okul yemekhane kartı, Ulaşım, Yemek, Abonelikler, Faturalar, Ödemeler, Taksitler
- Birikime ekleme veya birikimi yeni tutarla değiştirme
- Tarihe göre gruplanmış işlem listesi, düzenleme ve silme
- Kategori bazında harcama toplamları
- Türkçe hata mesajları, mobil öncelikli ve erişilebilir tasarım

## Çalıştırma

- **En kolay yol:** `index.html` dosyasını tarayıcıda aç.
- **Yerel sunucuyla (isteğe bağlı):** Python kuruluysa proje klasöründe çalıştır:

  ```bash
  python -m http.server 5173
  ```

  Ardından tarayıcıda `http://localhost:5173` adresini aç.

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| `index.html` | Sayfa yapısı, formlar ve pencereler |
| `styles.css` | Mobil öncelikli tasarım |
| `app.js` | Hesaplamalar, doğrulama, listeleme ve kayıt |

## Veriler nerede saklanır?

Veriler yalnızca tarayıcının `localStorage` alanında, `ogrenciButcem.v1` anahtarı altında tutulur ve hiçbir sunucuya gönderilmez. Tarayıcı verilerini temizlersen veya farklı bir tarayıcı/cihaz kullanırsan kayıtlar görünmez. `file://` ile açılan sayfa ve `http://localhost:5173` farklı adresler sayıldığından kayıtları birbirinden ayrıdır.

## Hesaplama

Kalan harcanabilir para = Gelen para − Toplam harcanan para − Birikim
