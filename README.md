# ARTÇI — Parametrik Deprem Acil Nakit Protokolü (Monad)

> **DASK evinizi öder. ARTÇI ilk 72 saatinizi öder.**

ARTÇI, sahibi olmayan (ownerless) bir parametrik deprem sigortası protokolüdür. Poliçe bir H3 hücresine
(çözünürlük 5, ~250 km²) bağlanır. Deprem olunca 3 bağımsız oracle'dan 2'si o hücrede ölçülen sarsıntı
şiddetini (MMI) imzalar ve kontrat ödemeyi hasar tespiti, form ya da ekspertiz beklemeden doğrudan
cüzdana gönderir:

- MMI VI → teminatın %50'si
- MMI VII ve üstü → teminatın %100'ü

Monad Blitz Kayseri v2 için yapıldı. **Sıfır mock:** bu sayfadaki her gas, gecikme ve işlem sayısı gerçek
`forge test` çıktısından ya da Monad Testnet işlemlerinden (makbuz, hash, blok numarası) gelir.

---

## Doğrulanmış kontratlar · Monad Testnet (chain 10143)

| Kontrat | Adres | Sourcify | MonadVision |
|---|---|---|---|
| **ArtciPool** (3 MON başlangıç likiditesi) | `0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd` | [exact_match](https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd) | [adres](https://testnet.monadvision.com/address/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd) |
| **ArtciNaiveBenchmark** (yalnızca karşılaştırma, 1 MON) | `0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a` | [exact_match](https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a) | [adres](https://testnet.monadvision.com/address/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a) |

| Rol | Adres |
|---|---|
| Deployer / demo cüzdanı / protokol ücret alıcısı | `0x5cda8332484c177Ba492242abD806BBBA03fBCB2` |
| Oracle 1 / 2 / 3 (demo, 2-of-3) | `0x7B8d10622620C0e2Ea5683705552225ba38Cbb6a` · `0xc430DB25c4BdEa3c7b1e888757a7e52092425fcc` · `0x2Af232AA9B63E9FeeD29cd3435E7Bc796e6c1Bb0` |

Derleyici: solc 0.8.30, `evm_version = prague`. Deploy kaydı: [`contracts/deployments/10143.json`](contracts/deployments/10143.json).

---

## Gerçek ölçümler

| Ölçüm | Değer | Kaynak |
|---|---|---|
| Foundry testleri | **30 / 30 geçti** (27 şartname testi + 3 sağlamlaştırma testi) | [`contracts/reports/forge-test-gas-report.txt`](contracts/reports/forge-test-gas-report.txt) |
| Monad ortalama blok süresi | **301–302 ms** (son 1000 bloktan canlı ölçüm) | `/api/pool/state` |
| Sismik front-run denemesi | **CellFrozen REVERT**, 209 ms (arayüz akışı) | [tx 0xa1e9…c64f](https://testnet.monadvision.com/tx/0xa1e9669db18f2e063caa18327ade207ff0e45134e0887a1d71dd3bb4c114c64f) |
| Poliçe alım gas tasarrufu (MIP-8 sıkıştırılmış düzen, naive düzene karşı) | **%44,0**: naive 225.788 → ArtciPool 126.493 gas/alım (40 + 40 alım) | [`benchmark-results.json`](web/public/data/benchmark-results.json) |
| Settle gas tasarrufu (sıkı limit, gerçek yürütme) | **%34,85**: naive 1.373.082 → ArtciPool 894.523 gas (40 + 40 ödeme, hepsi push, zincirde doğrulandı) | [`settle-tight-results.json`](web/public/data/settle-tight-results.json) |
| Uçtan uca gas tasarrufu | **%42,8**: replay alımları + sıkı limitli settle (aynı iş yükü şekli: 4 hücre × 10 poliçe) | iki JSON birleşik |
| Gerçek testnet işlemi | **91** (6 Şubat replay) + **89** (sıkı settle) + 5 (canlı arayüz akışı) + 8 (gas probu) | `data/*.log` |
| Tx gecikmesi (yayın → makbuz, internet dahil) | p50 **339 ms** · p95 **582 ms** (90 onaylı tx) | `benchmark-results.json` |
| Oracle raporundan son ödemeye | **5.722 ms** (4 hücre, 4 settle tx) | `benchmark-results.json` |
| 6 Şubat 2023 verisi | 1.239 H3 hücresi · 316 hücre MMI VII+ · 435 hücre MMI VI · en yüksek MMI 9,5 | USGS ShakeMap us6000jllz (M7.8) + us6000jlqa (M7.5) |

### Canlı arayüz akışı (Kayseri merkez hücresi `852d115bfffffff`)

| Adım | Süre | Gas limiti | Tx |
|---|---|---|---|
| 1 · Poliçe Al (0,01 MON → 0,05 MON teminat) | 450 ms | 120.702 | [0xf460…cf16](https://testnet.monadvision.com/tx/0xf46030c1a04e3071a88b420da23e8d7761c9a0fbb4f87d4c5c232cdda1bfcf16) |
| 2 · P-dalgası kilidi (2-of-3 imza) | 2.033 ms | 90.000 | [0x938e…89f4](https://testnet.monadvision.com/tx/0x938e70eb144ea8b5900652ff09475b8d816daf07dd4a40d719b516a0cca689f4) |
| 3 · Front-run alım denemesi → **REVERT `CellFrozen`** | 209 ms | 80.000 | [0xa1e9…c64f](https://testnet.monadvision.com/tx/0xa1e9669db18f2e063caa18327ade207ff0e45134e0887a1d71dd3bb4c114c64f) |
| 4a · reportShaking (MMI VII) | 521 ms | 151.503 | [0x0b35…b64b](https://testnet.monadvision.com/tx/0x0b35aead3109dd7c4d51ca4c44edca46cb7f6fd3918758d93f26dee458d9b64b) |
| 4b · settleCellBatch → 2 poliçe, 0,10 MON push | 484 ms | 1.036.721 | [0x6747…3f83](https://testnet.monadvision.com/tx/0x6747d1dce1ac9615a9fcc705cd928912da8b0ef09c9b8c5f0a78200ccf5d3f83) |

### Gas ölçümünde bulduğumuz Monad davranışı (`probe-settle-gas.ts`)

Monad, işlemi **beyan edilen gas limiti** üzerinden faturalar ve makbuzdaki `gasUsed` değeri limite eşittir.
`settleCellBatch` gibi dışarıya MON gönderen çağrılarda düğümün `eth_estimateGas` değeri **ödenen tutarla
birlikte büyür**:

- 0,005 MON ödemede tahmin **102.750** gas.
- 0,05 MON ödemede tahmin **494.537** gas.
- Aynı 0,05 MON settle sabit **150.000** limitle başarıyla çalıştı (`PolicyPaid`, [tx](https://testnet.monadvision.com/tx/0x8ed96f02bb23ab4d1f96ba77bde6cf0ae22fa73b368fdf415d44dea214f8f974)).

Kontrol deneyleri: düz transfer ve Multicall3 üzerinden değer gönderme 0,001 / 0,1 / 1 MON için sabit kaldı.
Bu nedenle tahmin × 1,05 ile ölçülen settle rakamları (replay'deki %5,0 settle ve %37,2 uçtan uca tasarruf)
**faturalanan limittir, yürütme maliyeti değildir**. Gerçek yürütme farkı için settle'ı ikili aramayla bulunan
minimum gas'ın %3 fazlası limitle yeniden ölçtük:

| Hücre (MMI) | ArtciPool | Naive | Fark |
|---|---|---|---|
| `852da3abfffffff` (VII) | 221.084 | 339.194 | −%35 |
| `852da3b3fffffff` (VII) | 231.247 | 347.308 | −%33 |
| `852dae0ffffffff` (VII) | 221.084 | 347.308 | −%36 |
| `852d84b3fffffff` (VI) | 221.108 | 339.272 | −%35 |
| **Toplam (40 ödeme)** | **894.523** | **1.373.082** | **−%34,85** |

- Aynı settle'lar için düğüm tahmini: 1.722.978 ve 1.811.369 gas. Yani tahmine bakılsaydı fark yalnızca %4,88 görünecekti.
- Tahmin, ArtciPool'un minimum gas'ını 1,98 kat, naive'inkini 1,36 kat şişiriyor.
- 40 + 40 ödemenin hepsi push edildi: ArtciPool'da `PolicyPaid` event'i var, `PolicyFallbackPending` yok; naive'de `pendingClaims` değişmedi.
- Tx bağlantıları [`settle-tight-results.json`](web/public/data/settle-tight-results.json) içinde.

Kanıtlar: [`scripts/probe-settle-gas.ts`](scripts/probe-settle-gas.ts), [`data/settle-gas-probe.log`](data/settle-gas-probe.log),
[`scripts/settle-tight-benchmark.ts`](scripts/settle-tight-benchmark.ts), [`data/settle-tight-run.log`](data/settle-tight-run.log).

---

## Nasıl çalışır

1. **Poliçe:** `buyPolicy(h3Cell)` ile prim ödenir. Teminat = prim × hücrenin risk çarpanı.
2. **P-dalgası kilidi:** 2-of-3 oracle `reportPWaveFreeze` imzalar. Hücre birkaç blok içinde yeni alımlara
   kapanır, böylece sarsıntıyı önceden görüp poliçe almak (sismik front-run) `CellFrozen` ile revert eder.
3. **Rapor:** 2-of-3 oracle hücre başına MMI değerini `reportShaking` ile imzalar. İmzalar EIP-191 ECDSA
   formatındadır ve `chainid`, kontrat adresi ve olay kimliğine bağlıdır.
4. **Ödeme:** `settleCellBatch` hücrenin poliçelerini sırayla işler. Her ödeme 10k gas ile push edilir;
   push başarısız olursa ödeme pull defterine yazılır (`claimFallback`). Havuz yetersizse ödemeler pro-rata ölçeklenir.

### Monad'a özel tasarım (MIP-8)

- Her H3 hücresinin poliçeleri bitişik bir `Policy[]` dizisinde, 2 slotluk sıkıştırılmış struct olarak tutulur:
  `holder` + `uint96 payout` + `uint32 createdAt` + `status` + `flags`.
- Hücre durumu tek slottadır (`CellState`).
- Settle aynı depolama sayfalarını sırayla okur.
- Naive karşılaştırma kontratı 5 slotluk struct, global sayaç ve dağınık mapping'ler kullanır.

---

## Model

| Özellik | Ne yapar |
|---|---|
| **Owner: NONE** | Owner, admin, pause, sweep, upgrade ve `receive()` yok; parametreler `immutable`. Kasaya protokol dışı erişim yolu yok. |
| **`riskTier`** | Hücre başına 3 kademe, 2-of-3 oracle imzasıyla (`setCellRiskTiers`) ayarlanır: düşük risk **8x**, orta risk **5x** (varsayılan), fay hattı **3x**. Kontrattan canlı okunur: Konya 8x, Kayseri 5x, İstanbul 3x. |
| **`buyPolicyFor`** | Belediye, STK veya fintech, cüzdanı olmayan vatandaş adına poliçe açar. **%0 komisyon** (lehtar ≠ ödeyen). |
| **`recoveryAddress` / `claimByRecovery`** | Telefon enkazda kalırsa, poliçede tanımlı yedek aile adresi `recoveryDelay` (24 saat) sonra ödemeyi kendi cüzdanına alır. |
| **%2 protokol geliri** | Yalnızca kendi adına alımlarda kesilir. Hücre bazlı defterde tutulur ve `claimProtocolFees` ile değişmez alıcı adrese gider. |
| **%98 LP prim getirisi** | Primin kalanı havuzda kalır ve ödeme kapasitesini artırır. Arayüzde canlı gösterilir (Sekme 3). |

### Yol haritası

1. **STK / belediye havuzları:** factory ile şehir ve fon başına izole, izinsiz risk havuzları; sponsorlu alımda %0 komisyon.
2. **Resmi oracle beslemesi:** demo imzacılardan AFAD, Kandilli ve USGS'nin imzaladığı akışa geçiş.
3. **Stablecoin ve reasürans:** USDC / TRYB teminatı, LP pay tokenı, kilit süresini dikkate alan çekim; sel, don ve kuraklık parametreleri.

---

## Dürüst sınırlar

- Testnet MON kullanılıyor, gerçek para değil.
- Oracle anahtarları **demo** anahtarlarıdır (2-of-3). AFAD / Kandilli / USGS imzalı resmi akış henüz yok.
- Kontratlar **denetlenmedi** (audit yok).
- **Baz riski:** ödeme ölçülen MMI'ya göredir, kişisel hasara göre değil.
- LP sermayesi için çekim fonksiyonu yok. %98 prim getirisi şimdilik muhasebe kaydıdır.
- Demo için protokol ücret alıcısı deployer cüzdanıdır (değişmez, ama tek bir EOA).
- Kayseri M6.2 demo olayı **simülasyondur**. 6 Şubat verisi gerçek USGS ShakeMap'tir, ama ödemeler o güne değil bugünkü testnet'e aittir.
- Demo API'si sunucu cüzdanıyla imzalar ve yalnızca 19 Kayseri hücresine izin verir. Arayüzdeki poliçe sahibi demo cüzdanıdır (QR, burner wallet ya da login yok).
- Settle gas'ı: Monad `eth_estimateGas` ödeme tutarıyla şişiyor (yukarıya bakın). Tahmin tabanlı settle rakamları faturalanan limittir.
- 1000 poliçelik tek settle (21,7M gas, 30M tx limitinin altında) forge'un EVM gas tablosuyla ölçüldü, Monad'da değil.
- Gecikmeler, ölçümü yapan makineden açık RPC'ye internet gidiş-dönüşünü içerir.

---

## Depo yapısı

```
contracts/   Foundry: ArtciPool.sol, ArtciNaiveBenchmark.sol, 30 test, deploy script, deployments/10143.json
scripts/     USGS ShakeMap → H3 ayrıştırıcı, canlı replay benchmark, gas probu, sıkı settle benchmark'ı
web/         Next.js 16 + Tailwind v4 + viem + Leaflet + h3-js panel (3 sekme) ve testnet API route'ları
data/        Gerçek çalıştırma logları
```

## Çalıştırma

```bash
# Kontratlar
cd contracts && forge test -vvv --gas-report

# Veri ve benchmark (kök dizinde .env gerekli, bkz. .env.example)
cd scripts && npm install
npx tsx fetch-usgs.ts && npx tsx parse-usgs.ts      # USGS ShakeMap → web/public/data/feb6-shakemap.json
npx tsx replay-benchmark.ts                          # 91 tx MIP-8 vs naive
npx tsx settle-tight-benchmark.ts                    # sıkı limitli settle
npx tsx probe-settle-gas.ts                          # eth_estimateGas probu

# Panel
cd web && npm install && npm run build && npm run start
```

### Vercel

- **Root Directory:** `web`
- **Ortam değişkenleri:** [`web/.env.example`](web/.env.example) dosyasındakiler.
- Sunucu tarafı değişkenler (`MONAD_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ORACLE_1..3_PRIVATE_KEY`) asla
  `NEXT_PUBLIC_` önekiyle tanımlanmamalı.
- Herkese açık bir deploy için ayrı ve düşük bakiyeli bir demo cüzdanı kullanın: siteyi açan herkes demo
  işlemlerini tetikleyebilir.
- `.env` ve `.env.local` repoda yoktur.
