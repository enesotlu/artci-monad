# ARTÇI · 88 sn demo seslendirme metni

Videonun zaman çizelgesine göre yazıldı; aynı metin altyazı olarak videoya yakılır (`scripts/make-subtitles.ts`).


## 1 · Açılış (0:00–0:13)

6 Şubat'ta 11 ilde 14 milyon insan depremin içindeydi. DASK evinizi öder; ama ilk 72 saatte çadır, ilaç ve yol parası için nakit gerekir. ARTÇI bu boşluğu dolduruyor. Kayseri'de orta riskli bir hücre seçiyoruz.

## 2 · Canlı akış (0:13–0:38)

Kimliği KVKK uyumlu bir hash ile doğrulanan vatandaş, 0,01 MON prime beş kat teminatlı poliçe alıyor.
Aynı kimlikle başka bir cüzdandan alım denemesi zincirde reddediliyor: Sybil limiti.
Deprem başlıyor; P-dalgası kilidi hücreyi yeni alımlara kapatıyor.
Sarsıntıyı önceden gören biri son anda poliçe almaya çalışıyor: CellFrozen hatasıyla reddedildi.
Üç oracle'dan ikisi MMI VII'yi imzalıyor ve ödeme yaklaşık bir saniyede gönderiliyor.

## 3 · Para cüzdanda (0:38–0:45)

Ve para cüzdanda: MonadVision'da havuzdan vatandaşın cüzdanına giden 0,05 MON transferi görünüyor. Form yok, ekspertiz yok.

## 4 · 6 Şubat & MIP-8 (0:45–1:00)

Neden Monad? Gerçek 6 Şubat USGS verisini 1.239 H3 hücresine böldük. 193 gerçek testnet işlemiyle ölçtük: poliçe alımında %44, uçtan uca %42,8 daha az gas. Ölçerken bulduğumuz eth_estimateGas davranışını da belgeledik.

## 5 · Kasa & denetim (1:00–1:17)

Kasa şeffaf: Solvency Guard, maruziyet %85'i geçerse satışı durduruyor. Primin %98'i likidite sağlayıcıya, %2'si protokole; sponsorlu alımda komisyon sıfır. Kontratın sahibi yok, admin para çekemiyor. Her ödeme zincirde makbuz bırakıyor; MASAK bunu CSV ya da JSON olarak indirebiliyor.

## 6 · Kapanış (1:17–1:28)

Bu bir testnet prototipi ve sınırlarını açıkça yazdık. Sahipsiz kontrat, 35 Foundry testi, Sourcify doğrulaması. DASK evinizi öder; ARTÇI ilk 72 saatinizi öder.
