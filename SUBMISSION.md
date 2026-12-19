# ARTÇI — Monad Blitz Kayseri v2 Submission

> Copy each block into the matching field on blitz.devnads.com. Fill in the two `<…>` fields yourself
> (team, live demo URL). Every number below comes from real Monad Testnet transactions or `forge test`
> output in this repo.

---

## 🇬🇧 English

**Project name:** ARTÇI

**Tagline:** Your home insurer pays for your house. ARTÇI pays for your first 72 hours.

**Team:** <names>

**GitHub:** https://github.com/enesotlu/artci-monad

**Live demo:** <Vercel URL>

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

### Verified contracts (Monad Testnet, chain 10143, Sourcify exact_match)

- ArtciPool: `0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd`
  - https://testnet.monadvision.com/address/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
- ArtciNaiveBenchmark (benchmark only): `0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a`
  - https://testnet.monadvision.com/address/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a

### Proof

- **30/30 Foundry tests** pass (27 from the spec + 3 hardening tests).
- **190+ real testnet transactions:**
  - 91 in the 6 February 2023 replay
  - 89 in the tight settlement benchmark
  - 5 in the live UI flow
  - 8 in the gas probe
- The 6 February 2023 replay uses real USGS ShakeMap data (M7.8 us6000jllz + M7.5 us6000jlqa): 1,239 H3
  cells, 316 of them at MMI VII+.
- Live UI flow:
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

**Canlı demo:** <Vercel URL>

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

### Doğrulanmış kontratlar (Monad Testnet, chain 10143, Sourcify exact_match)

- ArtciPool: `0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd`
  - https://testnet.monadvision.com/address/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd
- ArtciNaiveBenchmark (yalnızca karşılaştırma): `0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a`
  - https://testnet.monadvision.com/address/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a
  - https://sourcify-api-monad.blockvision.org/v2/contract/10143/0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a

### Kanıt

- **30/30 Foundry testi** geçiyor (27 şartname testi + 3 sağlamlaştırma testi).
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

### Yol haritası

1. Şehir ve STK'lar için izole, izinsiz havuzlar kuran bir factory.
2. AFAD, Kandilli ve USGS imzalı oracle beslemeleri.
3. USDC/TRYB teminatı, LP pay tokenı ve reasürans.
4. Sel, don ve kuraklık parametreleri.
