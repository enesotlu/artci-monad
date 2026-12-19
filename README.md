# ARTÇI — Parametrik Deprem Acil Nakit Protokolü (Monad)

> **DASK evinizi öder. ARTÇI ilk 72 saatinizi öder.**

ARTÇI, sahibi olmayan (ownerless) bir parametrik deprem sigortası protokolüdür. Poliçe bir H3 hücresine
(çözünürlük 5, ~250 km²) bağlanır. Deprem olunca 3 bağımsız oracle'dan 2'si o hücrede ölçülen sarsıntı
şiddetini (MMI) imzalar ve kontrat ödemeyi hasar tespiti, form ya da ekspertiz beklemeden doğrudan
cüzdana gönderir:

- MMI VI → teminatın %50'si
- MMI VII ve üstü → teminatın %100'ü

**Canlı demo:** https://artci-monad.vercel.app · **Takım:** Artçı · **Demo videosu:** 88 sn, aşağıda [Demo videosu](#demo-videosu)

Monad Blitz Kayseri v2 için yapıldı. **Sıfır mock:** bu sayfadaki her gas, gecikme ve işlem sayısı gerçek
`forge test` çıktısından ya da Monad Testnet işlemlerinden (makbuz, hash, blok numarası) gelir.

---

## Doğrulanmış kontratlar · Monad Testnet (chain 10143)

| Kontrat | Adres | Sourcify | MonadVision |
|---|---|---|---|
| **ArtciPool v2** (canlı · KVKK + Sybil + denetim + solvency + Omori · 3 MON likidite) | `0x7e225181d094E716160f14e08ae144b6975B246E` | [exact_match](https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x7e225181d094E716160f14e08ae144b6975B246E) | [adres](https://testnet.monadvision.com/address/0x7e225181d094E716160f14e08ae144b6975B246E) |
| ArtciPool v1 (6 Şubat replay ve MIP-8 benchmark'larının kontratı) | `0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd` | [exact_match](https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd) | [adres](https://testnet.monadvision.com/address/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd) |
| **ArtciNaiveBenchmark** (yalnızca karşılaştırma, 1 MON) | `0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a` | [exact_match](https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a) | [adres](https://testnet.monadvision.com/address/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a) |

| Rol | Adres |
|---|---|
| Deployer / demo cüzdanı / protokol ücret alıcısı | `0x5cda8332484c177Ba492242abD806BBBA03fBCB2` |
| Oracle 1 / 2 / 3 (demo, 2-of-3) | `0x7B8d10622620C0e2Ea5683705552225ba38Cbb6a` · `0xc430DB25c4BdEa3c7b1e888757a7e52092425fcc` · `0x2Af232AA9B63E9FeeD29cd3435E7Bc796e6c1Bb0` |

Derleyici: solc 0.8.30, `evm_version = prague`. Deploy kayıtları: v2 [`contracts/deployments/10143-v2.json`](contracts/deployments/10143-v2.json)
(blok 89.492.601, [deploy tx](https://testnet.monadvision.com/tx/0xbdb8c10e2b35f99a7b5a3b23932a56b271d9fd4439ca7fb7416f2bfaa8755185), [3 MON likidite tx](https://testnet.monadvision.com/tx/0xcc490263dabf6e0484c536f2337bc163754ac754d23e19d15802d88a85ded7fe)),
v1 [`contracts/deployments/10143.json`](contracts/deployments/10143.json). v2 parametreleri: kimlik başına tavan 0,25 MON, artçı penceresi 72 saat,
risk kademeleri zincirden okunur: Konya 8x, Kayseri 5x, İstanbul 3x.

---

## v2 · Jüri eklemeleri: KVKK uyumu, Sybil, MASAK denetimi, Solvency Guard, Omori

| Özellik | Kontratta | Kanıt |
|---|---|---|
| **KVKK kimlik hash'i** | `buyPolicy(h3Cell, identityHash)` ve `buyPolicyFor(..., identityHash)`. `identityHash = keccak256(TCKN ‖ salt)`; ham kimlik zincire hiç yazılmaz. Salt KYC kurumunda kalır; kurum hash'i yeniden üreterek alıcıyı kanıtlar. Sıfır hash `ZeroIdentity` ile revert eder. | `test_Compliance_AuditReceiptAndIdentityHash` |
| **Sybil tavanı** | `identityExposure(bytes32)` kimliğin tüm cüzdanlardaki aktif teminatını tutar; `maxExposurePerIdentity` (immutable, 0,25 MON) aşılırsa `IdentityCapExceeded`. | `test_SybilGuard_RevertWhenIdentityCapExceeded`, canlı [REVERT tx](https://testnet.monadvision.com/tx/0x6661ffbc4689eb154de66b39450e4383801b2451edf37e54cd0c4887fdcf11ba) |
| **Denetim makbuzu** | Her push ödemede, `claimFallback`'te ve `claimByRecovery`'de `PayoutAuditReceipt(eventId, h3Cell, beneficiary, identityHash, sponsor, mmi, amount, timestamp)`. Zincir üstü indeks: `getAuditSummary()` ve `getAuditIndex(from, count)`. | `test_Compliance_ReceiptOnFallbackAndRecoveryClaims`, canlı [settle tx](https://testnet.monadvision.com/tx/0xfa5c8c1d7d7c7956c814a04be623459e6354cf023af812831eb4b7e71a06d023) |
| **Solvency Guard** | Alım sonrası aktif maruziyet serbest bakiyenin %85'ini aşarsa yeni satış `SolvencyGuardActive` ile durur. `depositLiquidity` her zaman açıktır; likidite eklenince satış kendiliğinden açılır. `solvencyStatus()` canlı okunur. | `test_SolvencyGuard_BlocksNewPoliciesBelowThreshold` |
| **Omori artçı fiyatlaması** | `reportShaking` sonrası kilit bitiminden itibaren 72 saat boyunca o hücrede yeni poliçeler risk kademesi yerine sabit **2x** teminat alır (artçı riski yüksek). `multiplierForCell()` canlı okunur. | `test_OmoriAftershockSurge_ReducesMultiplier`, canlıda ödenen hücre 5x → 2x |

Arayüzde: Sekme 1'de KYC kimliği seçimi, "KYC doğrulandı" rozeti, zincire giden identityHash ve canlı
Solvency / Omori / Sybil göstergeleri; 5. adım "Sybil Denemesi" (aynı kimlik, ikinci cüzdan, tavan üstü teminat → zincirde REVERT).
Sekme 3'te "Devlet / MASAK Denetim Defteri": alıcı, identityHash, sponsor, MMI, tutar, MonadVision tx; **Resmi Denetim Raporu İndir (CSV / JSON)**.
Tablo yalnızca zincirdeki `PayoutAuditReceipt` loglarından kurulur (`/api/audit`, kontratın denetim indeksindeki bloklar okunur).

### v2 canlı akış (Monad Testnet, yerel sunucudan, 19 Aralık 2026)

| Adım | Sonuç | Gas limiti | Tx |
|---|---|---|---|
| Poliçe Al (Vatandaş B, 0,01 MON → 0,05 MON) | success · 311 ms | 247.393 | [0x4ab6…521f](https://testnet.monadvision.com/tx/0x4ab6320728a6075dae2ef8351e9fb709cfe285b1d2f7edce4426508cac74521f) |
| Sybil denemesi: aynı kimlik, 2. cüzdan, 0,255 MON teminat | **REVERT `IdentityCapExceeded`** · 286 ms | 150.000 | [0x6661…11ba](https://testnet.monadvision.com/tx/0x6661ffbc4689eb154de66b39450e4383801b2451edf37e54cd0c4887fdcf11ba) |
| P-dalgası kilidi | success · 4.300 ms (RPC 429 yeniden denemesi dahil) | 89.958 | [0x06f3…6250](https://testnet.monadvision.com/tx/0x06f3f5844be55983ad1d91c2426ca1d70066c0f63023c7f6a42bca00365d6250) |
| Front-run alım denemesi | **REVERT `CellFrozen`** · 3.287 ms (RPC 429 dahil) | 100.000 | [0x494c…59d6](https://testnet.monadvision.com/tx/0x494c4a0cf3f6399865c59ca056e63f5eb340acb720a98822880b3eb4f6a159d6) |
| MMI VII rapor + settle (Vatandaş A) → 1 poliçe 0,05 MON push + `PayoutAuditReceipt` | success · settle 438 ms | 515.006 | [0xfa5c…d023](https://testnet.monadvision.com/tx/0xfa5c8c1d7d7c7956c814a04be623459e6354cf023af812831eb4b7e71a06d023) |

Sonrasında zincirden okunan durum: denetim özeti 1 makbuz / 0,05 MON; Vatandaş A `totalPaid` 0,05 MON;
ödenen hücrenin çarpanı 5x → **2x** (Omori, kilit + 72 saat); Solvency kullanımı %1,7.

---

## Gerçek ölçümler

> Aşağıdaki testnet benchmark'ları (6 Şubat replay, sıkı settle, canlı akış tablosu) **v1 kontratına** aittir.
> v2'nin farkı forge satırlarında ve yukarıdaki v2 bölümündedir.

| Ölçüm | Değer | Kaynak |
|---|---|---|
| Foundry testleri (v2) | **35 / 35 geçti** (uyum, Sybil, solvency ve Omori testleri dahil) | [`contracts/reports/forge-test-gas-report.txt`](contracts/reports/forge-test-gas-report.txt) (v1: [`forge-test-gas-report-v1.txt`](contracts/reports/forge-test-gas-report-v1.txt), 30/30) |
| v2 alım gas'ı (forge `--isolate`) | **%31,84** naiften ucuz: 148.991 vs 218.598 | gas raporu |
| v2 settle uyum maliyeti (forge `--isolate`) | 100 poliçe: **3.220.264** vs naive 2.391.191 (**+%34,67**, denetim makbuzu + kimlik defteri) | gas raporu |
| v2 tek tx settle | **900 poliçe = 28.095.489 gas** (31.217 / poliçe, 30M limitin altında) | `test_BatchSettle_900Policies_Within30MGasLimit` |
| Monad ortalama blok süresi | **301–302 ms** (son 1000 bloktan canlı ölçüm) | `/api/pool/state` |
| Sismik front-run denemesi | **CellFrozen REVERT**, 209 ms (arayüz akışı) | [tx 0xa1e9…c64f](https://testnet.monadvision.com/tx/0xa1e9669db18f2e063caa18327ade207ff0e45134e0887a1d71dd3bb4c114c64f) |
| Poliçe alım gas tasarrufu (MIP-8 sıkıştırılmış düzen, naive düzene karşı) | **%44,0**: naive 225.788 → ArtciPool 126.493 gas/alım (40 + 40 alım) | [`benchmark-results.json`](web/public/data/benchmark-results.json) |
| Settle gas tasarrufu (sıkı limit, gerçek yürütme) | **%34,85**: naive 1.373.082 → ArtciPool 894.523 gas (40 + 40 ödeme, hepsi push, zincirde doğrulandı) | [`settle-tight-results.json`](web/public/data/settle-tight-results.json) |
| Uçtan uca gas tasarrufu | **%42,8**: replay alımları + sıkı limitli settle (aynı iş yükü şekli: 4 hücre × 10 poliçe) | iki JSON birleşik |
| Gerçek testnet işlemi | **91** (6 Şubat replay) + **89** (sıkı settle) + 5 (canlı arayüz akışı) + 8 (gas probu) | `data/*.log` |
| Tx gecikmesi (yayın → makbuz, internet dahil) | p50 **339 ms** · p95 **582 ms** (90 onaylı tx) | `benchmark-results.json` |
| Oracle raporundan son ödemeye | **5.722 ms** (4 hücre, 4 settle tx) | `benchmark-results.json` |
| 6 Şubat 2023 verisi | 1.239 H3 hücresi · 316 hücre MMI VII+ · 435 hücre MMI VI · en yüksek MMI 9,5 | USGS ShakeMap us6000jllz (M7.8) + us6000jlqa (M7.5) |

### Canlı arayüz akışı · v1 (Kayseri merkez hücresi `852d115bfffffff`)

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

1. **Poliçe:** `buyPolicy(h3Cell, identityHash)` ile prim ödenir. Teminat = prim × hücrenin risk çarpanı
   (artçı penceresinde sabit 2x). Kimlik tavanı ve Solvency Guard alımda kontrol edilir.
2. **P-dalgası kilidi:** 2-of-3 oracle `reportPWaveFreeze` imzalar. Hücre birkaç blok içinde yeni alımlara
   kapanır, böylece sarsıntıyı önceden görüp poliçe almak (sismik front-run) `CellFrozen` ile revert eder.
3. **Rapor:** 2-of-3 oracle hücre başına MMI değerini `reportShaking` ile imzalar. İmzalar EIP-191 ECDSA
   formatındadır ve `chainid`, kontrat adresi ve olay kimliğine bağlıdır.
4. **Ödeme:** `settleCellBatch` hücrenin poliçelerini sırayla işler. Her ödeme 10k gas ile push edilir;
   push başarısız olursa ödeme pull defterine yazılır (`claimFallback`). Havuz yetersizse ödemeler pro-rata ölçeklenir.
   Her ödeme `PayoutAuditReceipt` yayar ve kontratın denetim indeksine yazılır.

### Monad'a özel tasarım (MIP-8)

- Her H3 hücresinin poliçeleri bitişik bir `Policy[]` dizisinde sıkıştırılmış struct olarak tutulur. v1: 2 slot
  (`holder` + `uint96 payout` + `uint32 createdAt` + `status` + `flags`); v2: 3 slot (+ `sponsor`, + `identityHash`).
- Hücre durumu tek slottadır (`CellState`; v2'de `aftershockUntil` aynı slota sığar).
- v2 settle, kimlik defterini poliçe başına tek okuma / tek yazma ile günceller (ara sıfır değerden kaynaklanan 20k SSTORE tuzağı önlendi).
- Settle aynı depolama sayfalarını sırayla okur.
- Naive karşılaştırma kontratı 5 slotluk struct, global sayaç ve dağınık mapping'ler kullanır.

### Neden zincir, neden Monad?

- **Kasa kimseye emanet değil:** kontratın sahibi, admin'i, pause'u ya da upgrade'i yok. Prim havuzu ancak
  kurallara göre (2-of-3 oracle imzası + hücre MMI'ı) ödemeye çıkabilir; bir şirketin ya da kurumun ödemeyi
  geciktirmesi, iptal etmesi veya parayı başka yere çekmesi mümkün değil.
- **Denetim kendiliğinden:** her ödeme zincirde `PayoutAuditReceipt` bırakır. Devlet / MASAK ayrı bir rapor
  istemeden aynı defteri herkes gibi okur (Sekme 3, CSV/JSON).
- **Sismik front-run yalnızca hızlı blokla kapanır:** P-dalgası uyarısıyla yıkıcı sarsıntı arasında birkaç
  saniye vardır. Kilit bu aralıkta zincire yazılmazsa sarsıntıyı önceden gören biri poliçe alabilir. ~12 sn
  bloklu bir zincirde kilit çoğu zaman sarsıntıdan sonra gelir; Monad'da blok süresi ~300-400 ms ve canlı
  demoda kilitli hücreye alım denemesi `CellFrozen` ile reddedildi.
- **Toplu ödeme ucuz ve tek işlemde:** bir hücredeki yüzlerce poliçe tek `settleCellBatch` ile ödenir. MIP-8
  sayfa düzeni bunu ucuzlatır (v1 testnet: alım %44, sıkı limitli settle %34,85, uçtan uca %42,8 daha az gas).

### Kime, ve hackathon'dan sonra nasıl yaşar?

- **Kullanıcı:** deprem bölgesinde yaşayan, ilk 72 saatte çadır, ilaç ve ulaşım için nakde ihtiyacı olan
  vatandaş. DASK konutu öder; ARTÇI hasar tespitine bağlı olmayan küçük, hızlı nakdi hedefler.
- **Dağıtım:** cüzdanı olmayan vatandaş için belediye, STK veya fintech `buyPolicyFor` ile poliçeyi sponsor
  eder (%0 komisyon); telefon kaybolursa aile `recoveryAddress` ile parayı alır.
- **Ekonomi:** kendi adına alımlarda %2 protokol geliri; primin %98'i havuzda kalır ve LP'nin ödeme kapasitesi
  olur. Gelir hacimle ölçeklenir, ödeme kararı insana bağlı değildir.
- **Sonraki adımlar:** resmi oracle beslemesi (AFAD / Kandilli / USGS imzası), stablecoin teminat, bağımsız
  kontrat denetimi ve şehir bazlı havuzlar (bkz. Yol haritası, Dürüst sınırlar).

### Ne yeni?

Parametrik sigorta yeni bir fikir değil. ARTÇI'de yeni olan birleşim: H3 hücresi (~250 km²) bazında teminat,
P-dalgası ile sismik front-run kilidi, KVKK uyumlu kimlik hash'i ile kişi başı Sybil tavanı, artçı (Omori)
penceresinde otomatik 2x, Solvency Guard ve sahipsiz, zincir üstü denetim defteri — hepsi tek kontratta ve
canlı testnet'te.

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
- v2 tek settle forge'da 900 poliçe için 28,1M gas (30M limitin altında); tx başına ~960 poliçe sığar, daha kalabalık hücreler 2 batch'te ödenir.
  v1'de 1000 poliçe 21,7M gas'tı. Bu ölçümler forge'un EVM gas tablosundandır, Monad'da değil.
- v2'de uyum katmanı settle'ı naiften pahalı yapar (100 poliçe +%34,7). Alım hâlâ naiften ucuzdur (%31,8). v1 testnet tasarruf rakamları (%44 alım, %34,85 settle) v2'ye ait değildir.
- `identityHash` KYC kurumunun beyanıdır: kontrat aynı kişinin farklı salt ile ikinci bir hash almasını engelleyemez. Sybil tavanı KYC kurumunun dürüstlüğüne dayanır.
- Demo kimlikleri (`DEMO-KYS-000x`) kurgusaldır; demo salt'ı herkese açıktır (`KYC_SALT` ile değiştirilebilir). Gerçek TCKN kullanılmaz.
- `totalActiveExposure` her alımda yazılan global bir slottur (Solvency Guard için gerekli); aynı blokta paralel alımlar bu slotta çakışır.
- Pull talebi (`claimFallback` / `claimByRecovery`) birden fazla bekleyen ödemeyi birleştirirse makbuz, en son defterlenen poliçenin olay / MMI / kimlik bilgisini taşır.
- v2'de `PolicyPaid` event'i kaldırıldı; yerini aynı bilgiyi ve fazlasını taşıyan `PayoutAuditReceipt` aldı.
- Gecikmeler, ölçümü yapan makineden açık RPC'ye internet gidiş-dönüşünü içerir.

---

## Demo videosu

Jüri videosu (`demo/artci-demo-90s.mp4`, 88,00 sn, 1920×1080, 30 fps), [`scripts/record-demo-video.ts`](scripts/record-demo-video.ts)
ile **canlı siteden, gerçek Monad Testnet işlemleriyle** kaydedilir. Hiçbir sonuç taklit edilmez: script her
adımın zincirdeki sonucunu (ONAYLANDI / `REVERT IdentityCapExceeded` / `REVERT CellFrozen`) bekler, sonuç
farklıysa kaydı durdurur. Video hızlandırılmaz; yalnızca RPC beklemeleri kırpılır (her işlemde ≤0,8 sn
gönderiliyor göstergesi kalır). İşlem hash'leri `demo/demo-run.json` dosyasına yazılır.

| Süre | Sahne |
|---|---|
| 0:00–0:13 | Açılış · boş bir Kayseri 5x hücresi seçilir, MMI VII |
| 0:13–0:38 | Poliçe Al → Sybil (`IdentityCapExceeded`) → P-dalgası kilidi → Front-run (`CellFrozen`) → Raporla & Öde |
| 0:38–0:45 | Para cüzdanda: MonadVision'da havuz → alıcı cüzdan 0,05 MON iç transferi |
| 0:45–1:00 | 6 Şubat USGS replay, MIP-8 gas tasarrufu, `eth_estimateGas` bulgusu |
| 1:00–1:17 | Kasa & Solvency, ekonomi modeli, güven kartı, MASAK denetim defteri, CSV indirme |
| 1:17–1:28 | Dürüst sınırlar & yol haritası |

Explorer'lar (MonadVision, MonadScan) headless tarayıcılara bot doğrulaması gösterir; bunu atlatmıyoruz. Bu
yüzden ödeme işleminin MonadVision "Internal Txns" sayfası normal bir tarayıcıda ekran görüntüsü olarak alınır
(`demo/monadvision-payout.png`, `demo-run.json → payoutTxUrl`) ve [`scripts/insert-explorer.ts`](scripts/insert-explorer.ts)
ile ödemenin hemen arkasına 7 sn'lik sahne olarak eklenir.

Sybil denemesi P-dalgası kilidinden önce yapılır: kilitli hücrede kontrat önce `CellFrozen` ile reddeder ve
kimlik tavanı kontrolüne hiç ulaşılmaz.

```powershell
cd scripts; npm install; npx tsx record-demo-video.ts         # canlı site, gerçek tx → demo/artci-demo-site.mp4 (81 sn)
# payoutTxUrl?tab=Internal+Txns sayfasının ekran görüntüsünü demo/monadvision-payout.png olarak kaydet
npx tsx insert-explorer.ts --focus 335,462,970,64              # → demo/artci-demo-90s.mp4 (88 sn); focus = transfer satırı (px)
npx tsx make-subtitles.ts                                      # konuşma metni → demo/seslendirme.md + .srt/.ass altyazı
powershell -ExecutionPolicy Bypass -File scripts\mux-audio.ps1   # demo/voiceover.mp3|m4a|wav → demo/artci-demo-90s-voice.mp4
powershell -ExecutionPolicy Bypass -File scripts\burn-subtitles.ps1   # Türkçe altyazı (demo/artci-demo-90s.tr.ass) → demo/artci-demo-90s-altyazi.mp4
```

Video ve ses dosyaları büyük olduğu için repoda yoktur (`.gitignore`); her kayıt yeni gerçek işlemler gönderir.

## Kaynaklar

- **6 Şubat etkilenen nüfus:** T.C. Cumhurbaşkanlığı Strateji ve Bütçe Başkanlığı,
  [2023 Kahramanmaraş ve Hatay Depremleri Raporu](https://www.sbb.gov.tr/2023-Kahramanmaras-ve-hatay-depremleri-raporu/):
  afetten etkilenen 11 ilin nüfusu 14.013.000 (Türkiye nüfusunun %16,4'ü).
- **DASK ödeme süresi:** DASK, [6 Şubat basın bülteni](https://dask.gov.tr/upload/DASK_6%20_Subat_Basin_Bulteni_2025.pdf):
  yaklaşık 630 bin hasar ihbarına toplam 39,7 milyar TL tazminat; ödemelerin büyük kısmı yaklaşık altı ayda
  yapıldı. ARTÇI DASK'ın yerine geçmez; hasar tespitine bağlı olmayan ilk 72 saatlik nakit ihtiyacını hedefler.
- **Sarsıntı verisi:** [USGS ShakeMap](https://earthquake.usgs.gov/) (us6000jllz ve us6000jlqa olayları),
  H3 çözünürlük 5'e ayrıştırılmış hali `web/public/data/feb6-shakemap.json`.

## Depo yapısı

```
contracts/   Foundry: ArtciPool.sol (v2), ArtciNaiveBenchmark.sol, 35 test, deploy script, deployments/10143.json (v1) + 10143-v2.json
scripts/     USGS ShakeMap → H3 ayrıştırıcı, canlı replay benchmark, gas probu, sıkı settle benchmark'ı
web/         Next.js 16 + Tailwind v4 + viem + Leaflet + h3-js panel (3 sekme) ve testnet API route'ları
data/        Gerçek çalıştırma logları
demo/        Demo videosu çıktısı (repoda yok) ve demo-run.json kanıt dosyası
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
npx tsx record-demo-video.ts                         # 88 sn jüri videosu (canlı site, gerçek tx)
# (benchmark script'leri v1 kontratını v1 ABI'si ile ölçer: scripts/abi/ArtciPoolV1.ts)

# v2 deploy + Sourcify (3 MON likidite, mevcut naive benchmark'ı yeniden kullanır)
DEPLOY_RPC_URL=https://monad-testnet.drpc.org bash contracts/deploy-v2.sh

# Panel
cd web && npm install && npm run build && npm run start
```

### Vercel

- **Root Directory:** `web`
- **Ortam değişkenleri:** [`web/.env.example`](web/.env.example) dosyasındakiler.
- Kontrat adresi varsayılan olarak v2'dir (`NEXT_PUBLIC_ARTCI_POOL_V2_ADDRESS` ile değiştirilebilir); eski
  `NEXT_PUBLIC_ARTCI_POOL_ADDRESS` artık okunmaz. İsteğe bağlı `KYC_SALT` demo kimlik hash'inin salt'ıdır.
- Sunucu tarafı değişkenler (`MONAD_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `ORACLE_1..3_PRIVATE_KEY`, `KYC_SALT`) asla
  `NEXT_PUBLIC_` önekiyle tanımlanmamalı.
- Herkese açık bir deploy için ayrı ve düşük bakiyeli bir demo cüzdanı kullanın: siteyi açan herkes demo
  işlemlerini tetikleyebilir.
- `.env` ve `.env.local` repoda yoktur.
