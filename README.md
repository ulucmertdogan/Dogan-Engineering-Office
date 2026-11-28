# Doğan Mühendislik Ofisi

Şartname, BOQ ve datasheet paketlerini inceleyen kişisel, yapay zekâ destekli sanal mühendislik ofisi. Arayüz izometrik bir piksel ofis olarak çalışır.

- **Uygulama:** claude.ai üzerinde çalışır (yalnız sahibine açık): https://claude.ai/artifact/GnYGW3JEFT3bqnsGLi6hY1
- **Bu depo:** GitHub Pages kısayol sayfası (`index.html`) ve kaynak kodun yedeği (`src/`).

## Akış
Belge yükle → İç Satış analiz eder → Teknik Kalite bağımsız kontrol eder → Genel Müdür karar kartını sunar → kaynakları satır satır teyit et → Excel ve Word çıktılarını indir.

## Klasörler
- `src/` – uygulama kaynak kodu (piksel ofis, PDF/XLSX okuma, alıntı doğrulama, hesap motoru, Excel/Word çıktıları). claude.ai dışında açılırsa yapay zekâ, kayıt ve indirme kapalı kalır.
- `src/samples/` – kurgusal örnek proje paketleri (ES-01, FP-01, VT-01). Gerçek şartname veya müşteri belgesi bu depoya konmaz.
- `assets/` – simgeler ve ekran görüntüsü.

## Sürüm notları
- **A0** – Üç kurgusal örnek paket ve kontrol anahtarları.
- **A1** – Piksel ofis, uçtan uca analiz akışı, Excel/Word çıktıları.
- **Gece mesaisi** – Oyun odası için her gece 01:41'de (İstanbul) fikir üreten zamanlanmış görev.
