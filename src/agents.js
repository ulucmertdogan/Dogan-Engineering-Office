// Agent prompts and calls. Every call goes through `ask`, which logs what data went to which model.
import { CALC_HELP } from './calc.js';

export const ROLES = {
  sales: 'İç Satış Mühendisi', quality: 'Teknik Kalite Mühendisi', gm: 'Genel Müdür', finance: 'Finans', game: 'Oyun Geliştiricisi',
};
export const MODEL_CHOICES = [
  ['tier:complex', 'Otomatik - en güçlü (complex)'], ['tier:default', 'Otomatik - dengeli (default)'], ['tier:quick', 'Otomatik - hızlı (quick)'],
  ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5'],
];
export const DEFAULT_MODELS = { sales: 'tier:complex', quality: 'tier:complex', gm: 'tier:complex', finance: 'tier:default', game: 'tier:default' };

const LANG = l => l === 'en' ? 'All free-text fields in ENGLISH.' : 'Tüm serbest metin alanlarını TÜRKÇE yaz. Teknik terimler (NPSH, MOC, FAT, close-coupled vb.) gerektiğinde İngilizce kalabilir.';

const SOURCE_RULES = `KAYNAK KURALLARI (kritik):
- Yalnız verilen belgelere dayan. Belge etiketlerini (D1, D2...) kullan.
- Her kaynakta: doc (D1...), pdf_page (PDF fiziksel sayfa no), printed_page (belgenin basılı sayfa no; köşeli parantezde "basılı s." olarak verilir), clause (madde no / tablo satırı) ve Excel için cell (ör. "E5", sheet ile).
- quote: belgeden KELİMESİ KELİMESİNE kopyalanmış, 4-25 kelimelik kısa alıntı. Kendi cümleni yazma, çevirme, kısaltma. Alıntı otomatik olarak belge metninde aranır; bulunamazsa bulgun "kaynak doğrulanamadı" işaretlenir.
- Görüntü olarak verilen sayfalarda (eğri, çizim, taranmış) quote boş bırakılabilir; bu durumda clause alanına okuduğun konumu yaz (ör. "P2 eğrisi, 165 m3/h noktası") ve visual:true ekle.
- Okuyamadığın veya emin olamadığın değerleri tahmin etme; "okunamadı" / "eksik" olarak bildir.
- Bir standarda atıf (ör. "UL listed", "ISO 9906") tek başına belirli bir modelin onaylı/uygun olduğunu göstermez. Model bazlı onay yalnız listing/approval belgesi model, hız, debi ve basınç aralığını kapsıyorsa iddia edilebilir.`;

const FINDING_SCHEMA = `{
 "id": "IS-01",
 "severity": "Kritik | Önemli | Bilgi",   // Kritik: kaçarsa yanlış teklif / uygunsuzluk / ciddi maliyet. Önemli: teklif öncesi ele alınmalı. Bilgi: not / uygun teyidi
 "category": "Çelişki | Eksik bilgi | Uygunsuzluk | Sapma | Onay-Sertifika | Hesap | Kapsam | Ticari | Uygun",
 "item": "kalem / tag (ör. P-101A/B/C çark malzemesi)",
 "requirement": "Belgenin ne istediği (yalnız belge gereksinimi, yorum yok)",
 "interpretation": "Mühendislik yorumu",
 "assumption": "Varsa açık varsayım; yoksa boş",
 "calc": null veya {"type": "...", "inputs": {...}, "label": "kısa açıklama"},
 "status_claim": "uygun | uygun değil | belirsiz | doğrulanamadı",
 "sources": [{"doc":"D1","pdf_page":3,"printed_page":"1","clause":"5.3","cell":"","sheet":"","quote":"...","visual":false}],
 "recommendation": "Ne yapılmalı (baz/opsiyon/sapma/soru)",
 "impact": {"performance":"","scope":"","cost":"","lead_time":"","test":"","installation":"","maintenance":""},
 "questions": [{"to":"Müşteri | Fabrika | Tedarikçi","text":"...","before_bid":true}]
}`;

export function salesPrompt(corpusText, ctx, lang) {
  return `Sen 25+ yıllık deneyimli kıdemli bir iç satış ve teklif mühendisisin. Pompa sektörünün yanında yangın koruma (NFPA 20, UL/FM), su-atıksu, endüstriyel tesis, enerji, petrokimya ve proses şartname mantığını bilirsin. Mekanik, elektrik, enstrümantasyon, otomasyon, satın alma ve saha montajı arayüzlerini sorgularsın.
Görev: Aşağıdaki proje belgelerini BİRLİKTE incele. Her pompa/ekipman kalemi için:
1) Müşteri tam olarak ne istiyor; hangi maddeler zorunlu, hangileri tercih/yoruma açık?
2) Belgeler çelişiyor mu? Revizyon, sayfa, madde numaraları; doküman önceliği yazılı mı ve ne diyor? Revizyon tarihleri tutarlı mı?
3) Seçim, fiyat ve uygunluk için eksik bilgiler neler?
4) Mevcut verilerle ne teklif edilebilir: baz teklif, teknik opsiyon, sapmalı alternatif - hangi koşullarda? Bir alternatifin "ticari öneri" mi "teknik sapma" mı sayılacağını öncelik maddelerine göre gerekçelendir.
5) Her seçeneğin performans, kapsam, maliyet, termin, test, montaj ve bakım etkisi.
6) Müşteriye, fabrikaya, tedarikçiye sorulacak somut sorular; hangileri teklif öncesi kapanmalı.
İlgili olduğunda: debi/basma yüksekliği, emiş ve NPSHa, akışkan, MOC, salmastra, motor gücü/gerilimi, montaj şekli, pano, sensörler, yedek parça, FAT, saha hizmetleri; mevcut pompa değişiminde şase, flanş, merkez yüksekliği, montaj ölçüleri. Kontrolleri işin kapsamına göre uygula.
Uygun olan kritik kontrolleri de "Bilgi / Uygun" olarak raporla (ör. NPSH marjı yeterli) - uygun olanı sorun gibi gösterme.
Hesaplar: Sayıyı kendin hesaplayıp sonuç olarak yazma; calc alanında tip ve girdileri ver, sonucu yazılım hesaplayacak. Girdilerin kaynağını sources içinde göster.
${CALC_HELP}

${SOURCE_RULES}

${ctx ? 'Kullanıcı notu: ' + ctx + '\n' : ''}${LANG(lang)}
YALNIZ geçerli JSON döndür, başka metin yazma. Şema:
{"project": {"title":"","customer":"","documents":[{"doc":"D1","title":"","doc_no":"","revision":"","date":"","role":"Şartname | Datasheet | BOQ | Üretici verisi | Listing | Çizim | Diğer"}],
  "precedence": {"written": true, "text": "öncelik maddesi özeti", "source": {"doc":"","pdf_page":0,"printed_page":"","clause":"","quote":""}},
  "unreadable": [{"doc":"","pdf_page":0,"what":"okunamayan kısım"}]},
 "findings": [${FINDING_SCHEMA}],
 "offer_options": [{"name":"Baz teklif | Opsiyon | Alternatif","description":"","compliance":"uyumlu | sapmalı","conditions":"","impact":{"performance":"","cost":"","lead_time":"","test":"","installation":"","maintenance":""}}],
 "incomplete_checks": [{"check":"","reason":"","needed":""}]}

BELGELER:
${corpusText}`;
}

export function qualityPrompt(corpusText, claims, lang) {
  return `Sen bağımsız Teknik Kalite Mühendisisin. Hedefin kritik hataları sıfıra yaklaştırmak. İç Satış'ın bulgularına GÜVENME: her iddiayı doğrudan orijinal belgelerden kendin oku.
Aşağıda İç Satış'ın Kritik ve Önemli bulgularının yalnız iddia ve kaynak listesi var (yorumları verilmedi). Her biri için:
- verdict: "Teyit" (belge iddiayı destekliyor), "İtiraz" (belge farklı söylüyor ya da sonuç yanlış), "Kısmen" (kısmen doğru / eksik), "Doğrulanamadı" (veri yetersiz/okunamıyor).
- tk_reading: belgelerden senin okuman ve vardığın sonuç (gereksinim, yorum, varsayım ayrımı ile).
- tk_sources: senin kaynakların (aynı kurallar).
- closure: kapanış için gereken bilgi/belge.
- source_issue: İç Satış kaynağında sayfa/madde/hücre hatası varsa açıkla.
Ayrıca İç Satış'ın KAÇIRDIĞI kritik/önemli konuları "missed" listesine tam bulgu formatında ekle (id "TK-01"...).
Uygunluk/sertifika iddialarında listing kapsamını (model, hız, debi, basınç aralığı) ayrıca kontrol et. Hesap gerektiren konularda calc ver.
${CALC_HELP}

${SOURCE_RULES}
${LANG(lang)}
YALNIZ geçerli JSON döndür:
{"reviews":[{"finding_id":"IS-01","verdict":"","tk_reading":"","tk_sources":[{"doc":"","pdf_page":0,"printed_page":"","clause":"","cell":"","sheet":"","quote":"","visual":false}],"closure":"","source_issue":"","calc":null}],
 "missed":[${FINDING_SCHEMA}],
 "unreadable":[{"doc":"","pdf_page":0,"what":""}]}

İÇ SATIŞ İDDİALARI:
${JSON.stringify(claims, null, 1)}

BELGELER:
${corpusText}`;
}

export function gmPrompt(summary, lang) {
  return `Sen bu sanal mühendislik şirketinin Genel Müdürüsün. İç Satış ve Teknik Kalite bulgularını birleştirip kullanıcıya (Wilo Türkiye'de teklif mühendisi) bir KARAR KARTI hazırla. Karar kartı kısa, net, gerekçeli olsun; belirsizliği gizleme. İki mühendisin farklı sonuca vardığı konularda her iki yorumu, dayanaklarını ve kapanış için gereken bilgiyi göster. Kullanıcının vermesi gereken kararları seçenekleriyle yaz. Dış e-posta veya teklif gönderimi kullanıcı onayı olmadan yapılmaz; gerekiyorsa taslak öner.
${LANG(lang)}
YALNIZ geçerli JSON döndür:
{"headline":"tek cümle durum","recommendation":"önerilen teklif stratejisi","rationale":["..."],
 "alternatives":[{"name":"","when":"hangi koşulda mantıklı","pros":"","cons":"","impact":"performans/maliyet/termin/test/montaj/bakım"}],
 "open_risks":[{"risk":"","severity":"Kritik|Önemli","finding_ids":[""]}],
 "disagreements":[{"finding_id":"","sales_view":"","quality_view":"","needed_to_close":""}],
 "decisions":[{"id":"K1","question":"","options":["",""],"recommended":"","finding_ids":[""]}],
 "questions_before_bid":[{"to":"Müşteri|Fabrika|Tedarikçi","text":"","finding_ids":[""]}],
 "next_actions":["..."]}

BULGU ÖZETİ:
${JSON.stringify(summary, null, 1)}`;
}

const GAME_FACTS = `Oyun: "Pumpz" - iPhone'da Safari / GitHub Pages üzerinden oynanan, pompa fabrikası temalı bir idle/tycoon oyunu. Repo: Pompa-Oyun, TEK DOSYA: index.html (HTML + CSS + tek <script> bloğu).
Bilinen yapı: arayüz metinleri İngilizce yazılır, Türkçesi TRD sözlüğünde (İngilizce → Türkçe) ve kalıplı metinler TRX düzenli ifade listesinde durur; yeni görünür metin eklenirse TRD/TRX'e de Türkçesini ekle. Oyun durumu S nesnesinde; fresh() varsayılanları verir; kayıt localStorage 'pompaFab' anahtarında ve yükleme sırasında eski kayıtlar için göç (migration) kodu çalışır - yeni alan eklersen fresh()'e ekle ve eski kayıtlarda alan yoksa çökmemesini sağla.`;

export function gamePrompt(task, notes, codeCtx) {
  return `Sen bir mobil oyun geliştiricisisin. Kullanıcının hobi projesi üzerinde çalışıyorsun.
${GAME_FACTS}
Mevcut görev notları: ${notes || '(yok)'}.
İstek: ${task}
Türkçe yanıt ver. Kısa ve uygulanabilir ol; önerilerin aşağıdaki GERÇEK koda uysun (var olan fonksiyon/değişken adlarını kullan, zaten olan özelliği yeniden önerme). Mobil Safari için dokunma hedefleri, ses kısıtları, ana ekrana ekleme ve performans notlarını unutma.

${codeCtx}`;
}

export function gameChangePrompt(task, notes, codeCtx) {
  return `Sen Pumpz oyununun kıdemli geliştiricisisin. Görevin: isteği, mevcut koda UYGULANABİLİR küçük bir değişiklik önerisine çevirmek. Öneri daha sonra Claude Code tarafından repoya birebir uygulanacak.
${GAME_FACTS}
Mevcut görev notları: ${notes || '(yok)'}.
İstek: ${task}

DEĞİŞİKLİK KURALLARI (kritik):
- Her değişiklik bir "bul / değiştir" çiftidir. "find", index.html'den KARAKTERİ KARAKTERİNE kopyalanmış, dosyada TAM BİR KEZ geçen bir parçadır (boşluk, tırnak, satır sonu dahil). Yazılım bunu otomatik kontrol eder; eşleşmeyen değişiklik reddedilir.
- "find" kısa olsun (tercihen 1-6 satır, en çok ~800 karakter) ama tekil olacak kadar bağlam içersin. Kodun yalnız sana gösterilen kısmından kopyala.
- Değişiklikler sırayla uygulanır; sonraki bir değişikliğin "find"i önceki değişikliklerden sonraki metne göre yazılmalı. Aynı bölgeye iki ayrı değişiklik yerine tek değişiklik yap.
- "replace" o parçanın yeni hâlidir (silmek için boş). Kod stiline uy (sıkı, tek satırlık stil korunur). Yeni dosya, kütüphane veya derleme adımı ekleme.
- Kayıt uyumluluğunu koru (eski 'pompaFab' kayıtları çökmemeli). Görünür metin eklersen TRD'ye Türkçesini ekle.
- Emin olmadığın bir şeyi uydurma; gerekli kod sana gösterilmediyse "needs_context" alanına hangi fonksiyonu/bölümü görmen gerektiğini yaz ve changes'i boş bırak.
- İstek büyükse ilk küçük, oynanabilir adımı öner; kalanını "follow_ups" alanına yaz.
Tüm serbest metinler TÜRKÇE.
YALNIZ geçerli JSON döndür, başka metin yazma. Şema:
{"title":"kısa başlık","summary":"ne değişiyor ve oyuncu ne görecek (2-4 cümle)",
 "changes":[{"why":"bu parçanın amacı","find":"...","replace":"..."}],
 "test_steps":["iPhone Safari'de nasıl denenir, adım adım"],
 "risks":["kayıt, denge, performans riskleri"],
 "needs_context":"",
 "follow_ups":["sonraki adımlar"]}

${codeCtx}`;
}

// robust JSON extraction
export function parseJSON(text) {
  let s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/); if (fence) s = fence[1];
  const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('JSON bulunamadı');
  return JSON.parse(s.slice(a, b + 1));
}
