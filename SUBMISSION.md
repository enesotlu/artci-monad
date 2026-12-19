# ARTÇI — Monad Blitz Kayseri v2 Submission

> Copy each block into the matching field on blitz.devnads.com. Fill in the `<…>` team field yourself. Every number below comes from real Monad Testnet transactions or `forge test`
> output in this repo.

---

## 🇬🇧 English

**Project name:** ARTÇI

**Tagline:** Your home insurer pays for your house. ARTÇI pays for your first 72 hours.

**Team:** <names>

**GitHub:** https://github.com/enesotlu/artci-monad

**Live demo:** https://artci-monad.vercel.app

### Short description

ARTÇI is an ownerless parametric earthquake protocol for emergency cash on Monad. Each policy is bound to
an H3 cell (resolution 5). When an earthquake hits, 2 of 3 oracles sign the measured shaking (MMI) for the
cell, and the contract pushes the payout to the wallet in the same flow. There is no claims form and no
loss adjuster: MMI VI pays 50% and MMI VII or higher pays 100%. Turkey's compulsory home insurance (DASK)
rebuilds the house; ARTÇI covers food, shelter and transport in the first 72 hours.

### How it uses Monad

- **300 ms blocks stop a seismic front-run.** A P-wave arrives seconds before the destructive S-wave. The
  oracles freeze the cell with a 2-of-3 signed `reportPWaveFreeze`, and a policy bought after the warning
  reverts with `CellFrozen`. In the live demo the front-run attempt reverted on-chain in **209 ms**. Monad's
  measured average block time is **301–302 ms** (over the last 1000 blocks), which gives 16–49 blocks in a
  5–15 s seismic window. Ethereum gives 0–1.
- **MIP-8 storage layout.** Each cell keeps its policies in a contiguous packed `Policy[]` (2 slots per
  policy) and its state in a single slot. We compared it on testnet against a naive contract that uses a
  5-slot struct and scattered mappings, with the same workload:
  - **Policy purchase: 44.0% less gas** (126,493 vs 225,788 per buy, 40 + 40 buys).
  - **Settlement: 34.85% less execution gas** with tight gas limits (894,523 vs 1,373,082 for 40 + 40
    payouts, all pushed and verified on-chain).
  - **End to end: 42.8% less gas.**
- **We report a Monad gas finding honestly.** Monad bills the declared gas limit. For calls that send MON
  out, the node's `eth_estimateGas` grows with the amount paid: 102,750 gas for a 0.005 MON payout and
  494,537 for 0.05 MON, while the same 0.05 MON settle succeeded with a fixed 150,000 limit. Estimate-based
  limits therefore hide the real gap: by estimate the settlement difference looks like only 4.88%. We
  measured the minimum gas with an `eth_call` binary search and re-ran settlement at 1.03 × that minimum.
  Evidence: `scripts/probe-settle-gas.ts` and `scripts/settle-tight-benchmark.ts`.
- `eth_sendRawTransactionSync`: tx latency from broadcast to receipt is p50 **339 ms**, p95 **582 ms**,
  including internet round-trip. From the oracle report to the last payout took **5.7 s** for 4 cells.

### Key features

- **Owner: NONE.** There is no admin, pause, sweep, upgrade or `receive()`, and all parameters are immutable.
- **2-of-3 EIP-191 ECDSA oracle quorum.** Signatures are bound to `chainid`, the contract address and the
  event id, and replays are blocked.
- **`riskTier` per cell**, set by oracle signature: 8x low risk, 5x medium, 3x fault line. Read live from
  the contract: Konya 8x, Kayseri 5x, İstanbul 3x.
- **`buyPolicyFor`:** a municipality, NGO or fintech can insure citizens who have no wallet, at **0% fee**.
- **`recoveryAddress` / `claimByRecovery`:** if the phone is lost under rubble, a family address can claim
  the payout after 24 h.
- **Transparent economics:** a 2% protocol fee goes only to an immutable recipient, 98% of the premium
  stays as LP yield, and payouts scale pro-rata if the pool is short. The solvency bar is live in the
  dashboard.
- **Push payouts with a pull fallback**, batched settlement, and a transient reentrancy guard.

### v2 additions (compliance and risk controls)

- **KVKK-safe identity:** `buyPolicy(h3Cell, identityHash)` / `buyPolicyFor(…, identityHash)`, where
  `identityHash = keccak256(national id ‖ salt)`. The raw ID never touches the chain. The KYC provider keeps
  the salt and can prove who was paid by recomputing the hash.
- **Sybil cap:** `identityExposure(bytes32)` tracks one identity's active cover across all wallets. Above the
  immutable `maxExposurePerIdentity` (0.25 MON) a purchase reverts with `IdentityCapExceeded`.
- **State / MASAK audit trail:** every push payout, `claimFallback` and `claimByRecovery` emits
  `PayoutAuditReceipt(eventId, h3Cell, beneficiary, identityHash, sponsor, mmi, amount, timestamp)`, and the
  contract keeps an on-chain index (`getAuditSummary`, `getAuditIndex`). The dashboard shows the audit log
  and exports an official report as CSV or JSON.
- **Solvency Guard:** if active exposure would exceed 85% of the free balance, new sales stop with
  `SolvencyGuardActive`. `depositLiquidity` always stays open.
- **Omori aftershock pricing:** for 72 h after the post-report lock, new policies in that cell get a fixed
  **2x** multiplier instead of the tier multiplier.

### Verified contracts (Monad Testnet, chain 10143, Sourcify exact_match)

- **ArtciPool v2 (live):** `0x7e225181d094E716160f14e08ae144b6975B246E`
  - https://testnet.monadvision.com/address/0x7e225181d094E716160f14e08ae144b6975B246E
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x7e225181d094E716160f14e08ae144b6975B246E
- ArtciPool v1 (the contract behind the replay and MIP-8 benchmarks): `0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd`
  - https://testnet.monadvision.com/address/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
- ArtciNaiveBenchmark (benchmark only): `0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a`
  - https://testnet.monadvision.com/address/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a

### Proof

- **35/35 Foundry tests** pass on v2, including compliance, Sybil, solvency guard and Omori tests (v1: 30/30).
- v2 gas (forge `--isolate`): a purchase is still **31.8%** cheaper than the naive layout (148,991 vs 218,598).
  Settlement costs **34.7% more** than naive because of the audit receipt and identity ledger (100 policies:
  3,220,264 vs 2,391,191). One transaction settles 900 policies in 28.1M gas (about 960 fit under 30M).
- v2 live on testnet:
  - Sybil attempt REVERT `IdentityCapExceeded`: [0x6661…11ba](https://testnet.monadvision.com/tx/0x6661ffbc4689eb154de66b39450e4383801b2451edf37e54cd0c4887fdcf11ba)
  - Front-run REVERT `CellFrozen`: [0x494c…59d6](https://testnet.monadvision.com/tx/0x494c4a0cf3f6399865c59ca056e63f5eb340acb720a98822880b3eb4f6a159d6)
  - Payout with `PayoutAuditReceipt`: [0xfa5c…d023](https://testnet.monadvision.com/tx/0xfa5c8c1d7d7c7956c814a04be623459e6354cf023af812831eb4b7e71a06d023)
- The testnet benchmark numbers below (44.0% purchase, 34.85% settlement, 42.8% end to end) were measured on v1.
- **190+ real testnet transactions:**
  - 91 in the 6 February 2023 replay
  - 89 in the tight settlement benchmark
  - 5 in the live UI flow
  - 8 in the gas probe
- The 6 February 2023 replay uses real USGS ShakeMap data (M7.8 us6000jllz + M7.5 us6000jlqa): 1,239 H3
  cells, 316 of them at MMI VII+.
- Live UI flow (v1):
  - Buy: [0xf460…cf16](https://testnet.monadvision.com/tx/0xf46030c1a04e3071a88b420da23e8d7761c9a0fbb4f87d4c5c232cdda1bfcf16)
  - P-wave freeze: [0x938e…89f4](https://testnet.monadvision.com/tx/0x938e70eb144ea8b5900652ff09475b8d816daf07dd4a40d719b516a0cca689f4)
  - Front-run REVERT: [0xa1e9…c64f](https://testnet.monadvision.com/tx/0xa1e9669db18f2e063caa18327ade207ff0e45134e0887a1d71dd3bb4c114c64f)
  - Shaking report: [0x0b35…b64b](https://testnet.monadvision.com/tx/0x0b35aead3109dd7c4d51ca4c44edca46cb7f6fd3918758d93f26dee458d9b64b)
  - Payout: [0x6747…3f83](https://testnet.monadvision.com/tx/0x6747d1dce1ac9615a9fcc705cd928912da8b0ef09c9b8c5f0a78200ccf5d3f83)

### Tech stack

Solidity 0.8.30 (Prague), Foundry, viem, Next.js 16, Tailwind v4, Leaflet, h3-js, USGS ShakeMap, Sourcify.

### Honest limits

- It runs on testnet MON.
- The oracle keys are demo keys; signed AFAD, Kandilli or USGS feeds are on the roadmap.
- The contracts have not been audited.
- There is basis risk: the payout follows measured MMI, not personal damage.
- There is no LP withdrawal yet.
- The Kayseri M6.2 event in the demo is simulated.
- The demo API signs with a server wallet and only allows the 19 Kayseri cells.
- The identity hash is the KYC provider's attestation: the contract cannot stop one person getting a second
  hash with a different salt, so the Sybil cap relies on the KYC provider. Demo identities are fictional.
- v2's compliance layer makes settlement more expensive than the naive layout; cells above ~960 policies
  settle in two batches.

### Roadmap

1. A factory for isolated, permissionless city and NGO pools.
2. Oracle feeds signed by AFAD, Kandilli and USGS.
3. USDC/TRYB collateral, LP share tokens and reinsurance.
4. Flood, frost and drought parameters.

---

## 🇹🇷 Türkçe

**Proje adı:** ARTÇI

**Slogan:** DASK evinizi öder. ARTÇI ilk 72 saatinizi öder.

**Takım:** <isimler>

**GitHub:** https://github.com/enesotlu/artci-monad

**Canlı demo:** https://artci-monad.vercel.app

### Kısa açıklama

ARTÇI, Monad üzerinde çalışan, sahibi olmayan (ownerless) bir parametrik deprem acil nakit protokolüdür.
Poliçe bir H3 hücresine (çözünürlük 5) bağlanır. Deprem olunca 3 oracle'dan 2'si o hücrede ölçülen sarsıntı
şiddetini (MMI) imzalar ve kontrat ödemeyi aynı akışta cüzdana gönderir. Hasar formu ve ekspertiz yoktur:
MMI VI'da teminatın %50'si, MMI VII ve üstünde %100'ü ödenir. DASK evi yeniden yapar; ARTÇI ilk 72 saatin
yiyecek, barınma ve ulaşım ihtiyacını karşılar.

### Monad'ı nasıl kullanıyor

- **300 ms blok, sismik front-run'ı durdurur.** P-dalgası, yıkıcı S-dalgasından saniyeler önce gelir.
  Oracle'lar 2-of-3 imzalı `reportPWaveFreeze` ile hücreyi kilitler; uyarıdan sonra alınan poliçe
  `CellFrozen` ile revert eder. Canlı demoda front-run denemesi zincirde **209 ms**'de revert etti. Ölçülen
  ortalama blok süresi **301–302 ms** (son 1000 blok); bu, 5–15 saniyelik sismik pencerede 16–49 blok
  demektir. Ethereum'da bu sayı 0–1.
- **MIP-8 depolama düzeni.** Her hücrenin poliçeleri bitişik ve sıkıştırılmış bir `Policy[]` dizisinde
  (poliçe başına 2 slot), hücre durumu tek slotta tutulur. Testnet'te aynı iş yüküyle, 5 slotluk struct ve
  dağınık mapping kullanan naive bir kontratla karşılaştırdık:
  - **Poliçe alımında %44,0 daha az gas** (alım başına 126.493 vs 225.788, 40 + 40 alım).
  - **Ödemede (settle) sıkı limitle %34,85 daha az yürütme gas'ı** (40 + 40 ödeme için 894.523 vs
    1.373.082; hepsi push edildi ve zincirde doğrulandı).
  - **Uçtan uca %42,8 daha az gas.**
- **Monad'daki bir gas davranışını şeffafça raporluyoruz.** Monad beyan edilen gas limitini faturalar.
  Dışarıya MON gönderen çağrılarda düğümün `eth_estimateGas` değeri ödeme tutarıyla büyüyor: 0,005 MON
  ödemede 102.750, 0,05 MON ödemede 494.537 gas. Aynı 0,05 MON settle ise sabit 150.000 limitle başarıyla
  çalıştı. Bu yüzden tahmine dayalı limitler gerçek farkı gizliyor: tahmine göre settle farkı yalnızca
  %4,88 görünüyor. Minimum gas'ı `eth_call` ile ikili aramayla bulup settle'ı bu minimumun 1,03 katı
  limitle yeniden ölçtük. Kanıt: `scripts/probe-settle-gas.ts` ve `scripts/settle-tight-benchmark.ts`.
- `eth_sendRawTransactionSync`: yayından makbuza tx gecikmesi p50 **339 ms**, p95 **582 ms** (internet
  gidiş-dönüşü dahil). Oracle raporundan son ödemeye kadar 4 hücre için **5,7 sn** sürdü.

### Öne çıkanlar

- **Owner: NONE.** Admin, pause, sweep, upgrade ve `receive()` yok; tüm parametreler değişmez.
- **2-of-3 EIP-191 ECDSA oracle çoğunluğu.** İmzalar `chainid`, kontrat adresi ve olay kimliğine bağlıdır;
  tekrar kullanım engellenir.
- **Hücre başına `riskTier`**, oracle imzasıyla ayarlanır: düşük risk 8x, orta 5x, fay hattı 3x.
  Kontrattan canlı okunur: Konya 8x, Kayseri 5x, İstanbul 3x.
- **`buyPolicyFor`:** belediye, STK veya fintech, cüzdanı olmayan vatandaş adına **%0 komisyonla** poliçe
  açar.
- **`recoveryAddress` / `claimByRecovery`:** telefon enkazda kalırsa yedek aile adresi ödemeyi 24 saat
  sonra alır.
- **Şeffaf ekonomi:** %2 protokol geliri yalnızca değişmez bir alıcı adrese gider, primin %98'i LP
  getirisi olarak havuzda kalır, havuz yetersizse ödemeler pro-rata ölçeklenir. Solvency barı panelde
  canlıdır.
- **Push ödeme ve pull fallback**, toplu settle ve transient reentrancy koruması.

### v2 eklemeleri (uyum ve risk kontrolleri)

- **KVKK uyumlu kimlik:** `buyPolicy(h3Cell, identityHash)` / `buyPolicyFor(…, identityHash)`;
  `identityHash = keccak256(TCKN ‖ salt)`. Ham kimlik zincire hiç yazılmaz. Salt KYC kurumunda kalır; kurum
  hash'i yeniden üreterek kime ödeme yapıldığını kanıtlar.
- **Sybil tavanı:** `identityExposure(bytes32)` bir kimliğin tüm cüzdanlardaki aktif teminatını tutar.
  Değişmez `maxExposurePerIdentity` (0,25 MON) aşılırsa alım `IdentityCapExceeded` ile revert eder.
- **Devlet / MASAK denetim izi:** her push ödeme, `claimFallback` ve `claimByRecovery`
  `PayoutAuditReceipt(eventId, h3Cell, beneficiary, identityHash, sponsor, mmi, amount, timestamp)` yayar;
  kontrat zincir üstü bir indeks tutar (`getAuditSummary`, `getAuditIndex`). Panel denetim defterini gösterir
  ve resmi raporu CSV veya JSON olarak indirir.
- **Solvency Guard:** aktif maruziyet serbest bakiyenin %85'ini aşacaksa yeni satış `SolvencyGuardActive`
  ile durur. `depositLiquidity` her zaman açıktır.
- **Omori artçı fiyatlaması:** rapor sonrası kilitten itibaren 72 saat boyunca o hücredeki yeni poliçeler
  risk kademesi yerine sabit **2x** teminat alır.

### Doğrulanmış kontratlar (Monad Testnet, chain 10143, Sourcify exact_match)

- **ArtciPool v2 (canlı):** `0x7e225181d094E716160f14e08ae144b6975B246E`
  - https://testnet.monadvision.com/address/0x7e225181d094E716160f14e08ae144b6975B246E
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x7e225181d094E716160f14e08ae144b6975B246E
- ArtciPool v1 (replay ve MIP-8 benchmark'larının kontratı): `0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd`
  - https://testnet.monadvision.com/address/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
- ArtciNaiveBenchmark (yalnızca karşılaştırma): `0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a`
  - https://testnet.monadvision.com/address/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a

### Kanıt

- v2'de **35/35 Foundry testi** geçiyor; uyum, Sybil, solvency guard ve Omori testleri dahil (v1: 30/30).
- v2 gas (forge `--isolate`): alım hâlâ naiften **%31,8** ucuz (148.991 vs 218.598). Settle, denetim makbuzu ve
  kimlik defteri yüzünden naiften **%34,7 pahalı** (100 poliçe: 3.220.264 vs 2.391.191). Tek tx 900 poliçeyi
  28,1M gas'ta öder (30M altına ~960 poliçe sığar).
- v2 testnet'te canlı: Sybil denemesi REVERT `IdentityCapExceeded`
  ([0x6661…11ba](https://testnet.monadvision.com/tx/0x6661ffbc4689eb154de66b39450e4383801b2451edf37e54cd0c4887fdcf11ba)),
  front-run REVERT `CellFrozen` ([0x494c…59d6](https://testnet.monadvision.com/tx/0x494c4a0cf3f6399865c59ca056e63f5eb340acb720a98822880b3eb4f6a159d6)),
  `PayoutAuditReceipt`'li ödeme ([0xfa5c…d023](https://testnet.monadvision.com/tx/0xfa5c8c1d7d7c7956c814a04be623459e6354cf023af812831eb4b7e71a06d023)).
- Aşağıdaki testnet benchmark sayıları (%44,0 alım, %34,85 settle, %42,8 uçtan uca) v1 kontratında ölçüldü.
- **190'dan fazla gerçek testnet işlemi:**
  - 91'i 6 Şubat 2023 replay'inde
  - 89'u sıkı limitli settle ölçümünde
  - 5'i canlı arayüz akışında
  - 8'i gas probunda
- 6 Şubat 2023 replay'i gerçek USGS ShakeMap verisini kullanır (M7.8 us6000jllz + M7.5 us6000jlqa): 1.239 H3
  hücresi, bunların 316'sı MMI VII ve üstü.
- Canlı akışın tx bağlantıları yukarıdaki İngilizce bölümde ve README'de.

### Teknoloji

Solidity 0.8.30 (Prague), Foundry, viem, Next.js 16, Tailwind v4, Leaflet, h3-js, USGS ShakeMap, Sourcify.

### Dürüst sınırlar

- Testnet MON kullanılıyor.
- Oracle anahtarları demo anahtarlarıdır; AFAD, Kandilli ve USGS imzalı beslemeler yol haritasında.
- Kontratlar denetlenmedi (audit yok).
- Baz riski var: ödeme kişisel hasara değil, ölçülen MMI'ya göredir.
- LP için çekim fonksiyonu henüz yok.
- Demodaki Kayseri M6.2 olayı simülasyondur.
- Demo API'si sunucu cüzdanıyla imzalar ve yalnızca 19 Kayseri hücresine izin verir.
- Kimlik hash'i KYC kurumunun beyanıdır: kontrat aynı kişinin farklı salt ile ikinci hash almasını
  engelleyemez; Sybil tavanı KYC kurumuna dayanır. Demo kimlikleri kurgusaldır.
- v2 uyum katmanı settle'ı naiften pahalı yapar; ~960 poliçeden kalabalık hücreler 2 batch'te ödenir.

### Yol haritası

1. Şehir ve STK'lar için izole, izinsiz havuzlar kuran bir factory.
2. AFAD, Kandilli ve USGS imzalı oracle beslemeleri.
3. USDC/TRYB teminatı, LP pay tokenı ve reasürans.
4. Sel, don ve kuraklık parametreleri.
