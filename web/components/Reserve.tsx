"use client";

import { ShieldCheck, Ban, Users, HeartHandshake, KeyRound, Landmark, Fingerprint, Gauge, Activity } from "lucide-react";
import { BENCHMARK_ADDRESS, POOL_ADDRESS, POOL_V1_ADDRESS, addressUrl, sourcifyUrl } from "@/lib/config";
import AuditLog from "./AuditLog";
import type { PoolState } from "@/lib/types";
import { Badge, Card, Ext, Metric } from "./ui";

const mon = (s: string | undefined, d = 4) => (s === undefined ? "…" : Number(s).toFixed(d));

// From contracts/reports/forge-test-gas-report.txt (forge test -vvv --gas-report, v2, local run).
const FORGE = { passed: 35, total: 35, settleN: 900, settleGas: 28_095_489 };

const LIMITS = [
  "Testnet MON — gerçek para değil; stablecoin teminatı yol haritasında.",
  "Oracle anahtarları demo anahtarlarıdır (2-of-3). AFAD / Kandilli / USGS imzalı resmi akış henüz yok.",
  "Kontratlar denetlenmedi (audit yok).",
  "Baz riski: ödeme ölçülen MMI'ya göredir, kişisel hasara göre değil.",
  "LP sermayesi için çekim fonksiyonu yok: %98 prim getirisi şimdilik muhasebe kaydıdır.",
  "Kayseri M6.2 demo olayı simülasyondur; 6 Şubat verisi gerçek USGS ShakeMap'tir.",
  "Kimlik hash'i KYC kurumunun beyanıdır: kontrat aynı kişinin farklı salt ile ikinci hash almasını engelleyemez; Sybil tavanı KYC kurumunun dürüstlüğüne dayanır.",
  "v2 uyum katmanı settle maliyetini artırır (100 poliçe: 3,22M vs naif 2,39M gas); tek tx ~960 poliçe öder, daha büyük hücreler 2 batch'te ödenir.",
  "6 Şubat replay ve MIP-8 benchmark sayıları v1 kontratına aittir; v2'de alım hâlâ naiften %31,8 ucuz (forge).",
  "Demo kimlikleri kurgusaldır; demo salt'ı herkese açıktır. Gerçek TCKN asla kullanılmaz.",
  "Demo API'si sunucu cüzdanıyla imzalar; yalnızca 19 Kayseri hücresine izin verir.",
  "Monad eth_estimateGas, MON gönderen settle'da ödeme tutarıyla şişiyor (0,05 MON → 494k tahmin, 150k ile çalıştı); settle gas'ı faturalanan limittir.",
];

const ROADMAP = [
  { t: "STK / belediye havuzları", d: "Factory ile şehir ve fon başına izole, izinsiz risk havuzları; sponsorlu alımda %0 komisyon." },
  { t: "Resmi oracle beslemesi", d: "Demo 2-of-3 imzacılardan AFAD, Kandilli ve USGS'nin kriptografik olarak imzaladığı akışa geçiş." },
  { t: "Stablecoin & reasürans", d: "USDC / TRYB teminatlı havuzlar, LP pay tokenı ve kilit-farkında çekim; sel, don, kuraklık parametreleri." },
];

export default function Reserve({ state }: { state: PoolState | null }) {
  const p = state?.pool;
  const free = p ? Number(p.balanceMon) - Number(p.fallbackOwedMon) : 0;
  const exposure = p ? Number(p.activeExposureMon) : 0;
  const ratio = p?.coverageRatio ?? null;
  const fees = p ? Number(p.protocolFeesPendingMon) + Number(p.protocolFeesRealizedMon) : 0;
  const lp = p ? Number(p.lpYieldPendingMon) + Number(p.lpYieldRealizedMon) : 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-4">
        <Metric label="Havuz bakiyesi" value={mon(p?.balanceMon, 3)} unit="MON" sub={`LP sermayesi ${mon(p?.liquidityMon, 2)} MON`} />
        <Metric label="Aktif maruziyet" value={mon(p?.activeExposureMon, 3)} unit="MON" tone="amber" sub={`${p?.trackedCells ?? "…"} izlenen hücre`} />
        <Metric label="Protokol Geliri (%2)" value={p ? fees.toFixed(5) : "…"} unit="MON" tone="cyan" sub={`bekleyen ${mon(p?.protocolFeesPendingMon, 5)} · tahsil ${mon(p?.protocolFeesRealizedMon, 5)}`} />
        <Metric label="LP Prim Getirisi (%98)" value={p ? lp.toFixed(4) : "…"} unit="MON" tone="ok" sub={`bekleyen ${mon(p?.lpYieldPendingMon)} · senkron ${mon(p?.lpYieldRealizedMon)}`} />
      </div>

      <Card title="Solvency · serbest bakiye / aktif maruziyet" right={state && <Badge tone="cyan">blok #{state.blockNumber}</Badge>}>
        <div className="flex items-end justify-between">
          <div className={`font-mono text-5xl font-bold ${ratio === null || ratio >= 1 ? "text-ok" : "text-quake"}`}>
            {ratio === null ? "∞" : `${ratio.toFixed(2)}x`}
          </div>
          <div className="text-right text-sm text-muted">
            serbest {free.toFixed(3)} MON · ayrılmış pull alacak {mon(p?.fallbackOwedMon)} MON
          </div>
        </div>
        <div className="mt-3 h-5 w-full overflow-hidden rounded bg-panel-2">
          <div
            className={`h-5 ${ratio === null || ratio >= 1 ? "bg-ok" : "bg-quake"}`}
            style={{ width: `${Math.min(100, ratio === null ? 100 : (exposure / Math.max(free, 1e-9)) * 100)}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">
          Bar: maruziyetin serbest bakiyeye oranı. Yetersizlikte ödemeler pro-rata ölçeklenir; kontrat asla bakiyeden fazlasını vaat etmez.
        </p>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Yönetişim · kontrattan doğrulanabilir">
          <div className="flex flex-wrap gap-2">
            <Badge tone="ok"><ShieldCheck className="h-3.5 w-3.5" /> Owner: NONE (Immutable)</Badge>
            <Badge tone="quake"><Ban className="h-3.5 w-3.5" /> Admin Withdraw: DISABLED</Badge>
            <Badge tone="cyan"><KeyRound className="h-3.5 w-3.5" /> Oracle Quorum: 2-of-3 ECDSA</Badge>
            <Badge tone="amber"><Users className="h-3.5 w-3.5" /> Sponsored Onboarding (buyPolicyFor)</Badge>
            <Badge tone="amber"><HeartHandshake className="h-3.5 w-3.5" /> Emergency Family Recovery (claimByRecovery)</Badge>
            <Badge><Landmark className="h-3.5 w-3.5" /> Risk Tiers 8x / 5x / 3x</Badge>
            <Badge tone="cyan"><Fingerprint className="h-3.5 w-3.5" /> KVKK identityHash · Sybil tavanı {state ? Number(state.identity.capMon) : "…"} MON</Badge>
            <Badge tone={state?.solvency.guardActive ? "quake" : "ok"}><Gauge className="h-3.5 w-3.5" /> Solvency Guard %85 · {state ? `%${(state.solvency.utilizationBps / 100).toFixed(1)}` : "…"}</Badge>
            <Badge tone="amber"><Activity className="h-3.5 w-3.5" /> Omori artçı fiyatlaması 2x · {state ? Math.round(state.aftershockWindowSec / 3600) : "…"} sa</Badge>
          </div>
          <ul className="mt-4 flex flex-col gap-1.5 text-sm text-muted">
            <li>· Kontratta owner, pause, sweep, upgrade, adminWithdraw yok; receive() yok.</li>
            <li>· %2 ücret yalnızca değişmez alıcı adrese gider; ana kasaya erişim yolu yoktur.</li>
            <li>· Belediye / STK / fintech, cüzdanı olmayan vatandaş adına poliçe açar (%0 komisyon).</li>
            <li>· Telefon enkazda kalırsa, yedek aile adresi 24 saat sonra ödemeyi kurtarır.</li>
            <li>· Maruziyet serbest bakiyenin %85&apos;ini aşarsa yeni satış durur; likidite eklemek her zaman açıktır.</li>
            <li>· Her ödeme PayoutAuditReceipt ile alıcı, kimlik hash&apos;i, sponsor, MMI ve tutarı kaydeder.</li>
          </ul>
        </Card>

        <Card title="Doğrulanmış kontratlar · Monad Testnet 10143">
          <ul className="flex flex-col gap-3 text-sm">
            {[
              { n: "ArtciPool v2 (canlı)", a: POOL_ADDRESS },
              { n: "ArtciPool v1 (benchmark referansı)", a: POOL_V1_ADDRESS },
              { n: "ArtciNaiveBenchmark", a: BENCHMARK_ADDRESS },
            ].map((c) => (
              <li key={c.n} className="rounded-lg border border-line bg-panel-2 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{c.n}</span>
                  <Badge tone="ok">Sourcify exact_match</Badge>
                </div>
                <div className="mt-1 break-all font-mono text-xs">{c.a}</div>
                <div className="mt-2 flex gap-4 text-xs">
                  <Ext href={addressUrl(c.a)}>MonadVision</Ext>
                  <Ext href={sourcifyUrl(c.a)}>Sourcify kaydı</Ext>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Metric label="forge test" value={`${FORGE.passed}/${FORGE.total}`} tone="ok" sub="uyum, Sybil, solvency ve Omori testleri dahil" />
            <Metric label={`${FORGE.settleN} poliçe tek tx`} value={`${(FORGE.settleGas / 1e6).toFixed(1)}M`} unit="gas" sub="< 30M · forge --isolate; Monad'da ölçülmedi" />
          </div>
        </Card>
      </div>

      <AuditLog receiptCount={state?.audit.receipts} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Geleceğe dönük yol haritası">
          <ol className="flex flex-col gap-3">
            {ROADMAP.map((r, i) => (
              <li key={r.t} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cyan/15 font-mono font-bold text-cyan">{i + 1}</span>
                <div>
                  <div className="font-semibold">{r.t}</div>
                  <div className="text-sm text-muted">{r.d}</div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Dürüst sınırlar" className="border-amber/50">
          <ul className="flex flex-col gap-1.5 text-sm">
            {LIMITS.map((l) => (
              <li key={l} className="flex gap-2">
                <span className="text-amber">▲</span>
                <span>{l}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
