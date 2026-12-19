"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { txUrl } from "@/lib/config";
import type { PoolState } from "@/lib/types";
import { Badge, Card, Ext, Metric, fmt, short } from "./ui";
import { mmiColor, roman, type Province, type ShakeCell } from "@/lib/mmi";

const Feb6Map = dynamic(() => import("./Feb6Map"), {
  ssr: false,
  loading: () => <div className="h-full min-h-[520px] w-full animate-pulse rounded-lg bg-panel-2" />,
});

type Stat = { count: number; total: number; avg: number; min: number; p50: number; p95: number; max: number };
type Side = { gasEstimate: Stat; gasBilled: Stat; latencyMs: Stat };
type Tx = { label: string; hash: string; status: string; blockNumber: string; gasUsed: number; latencyMs: number; revertReason?: string };
type Bench = {
  generatedAt: string;
  sendMethod: string;
  totalTx: number;
  blocksSpanned: number;
  monSpent: string;
  reportToLastPayoutMs: number;
  dataSource: string[];
  workload: { policiesPerCell: number; premiumMon: string; cells: { h3: string; mmi: number; mmiClass: number }[]; frontRunCell: { h3: string } };
  benchmark: {
    artciPool: { buy: Side; settle: Side };
    naiveMapping: { buy: Side; settle: Side };
    savingsPct: { buy: number; settle: number; endToEnd: number; endToEndByNodeEstimate: number };
  };
  seismicLock: { pwaveFreeze: Tx; frontRunAttempt: Tx; blocksAfterFreeze: number };
  oracle: { reportShaking: Tx };
  payouts: { h3: string; mmiClass: number; paidPolicies: number; paidTotalMon: string; tx: string }[];
  latencyAllConfirmedTxMs: Stat;
};
type Shake = {
  source: { events: { id: string; magnitude: number; timeUtc: string; description: string; gridPoints: number; url: string }[] };
  summary: { cells: number; cellsMmi7Plus: number; cellsMmi6: number; maxMmi: number };
  provinces: (Province & { maxMmiWithin30km: number | null })[];
  cells: ShakeCell[];
};

// Ethereum L1 parameters read once from a public RPC on 2026-12-19 (block 26,663,166).
const ETH = { blockTimeMs: 12_000, blockGasLimit: 60_000_000, note: "blok #26.663.166, 2026-12-19 okundu" };
const MONAD_TX_GAS_LIMIT = 30_000_000;

function Bar({ label, a, b }: { label: string; a: number; b: number }) {
  const max = Math.max(a, b);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</div>
      {[
        { n: "ArtciPool · paketli Policy[]", v: a, c: "bg-ok" },
        { n: "Naive · dağınık mapping", v: b, c: "bg-quake" },
      ].map((r) => (
        <div key={r.n} className="flex items-center gap-2">
          <div className="w-44 shrink-0 text-xs">{r.n}</div>
          <div className="h-6 flex-1 rounded bg-panel-2">
            <div className={`h-6 rounded ${r.c}`} style={{ width: `${(r.v / max) * 100}%` }} />
          </div>
          <div className="w-24 text-right font-mono text-sm font-bold tabular-nums">{fmt(r.v)}</div>
        </div>
      ))}
    </div>
  );
}

type TightSide = { nodeEstimate: number; minExecutionGas: number; tightLimit: number; status: string; tx: string };
type Tight = {
  generatedAt: string;
  workload: { policiesPerCell: number; cells: number };
  rows: { h3: string; mmiClass: number; artciPool: TightSide & { pushed: number; fallback: number }; naiveMapping: TightSide & { pushedAll: boolean } }[];
  totals: { artciPool: Omit<TightSide, "status" | "tx">; naiveMapping: Omit<TightSide, "status" | "tx"> };
  savingsPct: { minExecutionGas: number; tightLimit: number; nodeEstimate: number };
  estimateInflation: { artciPool: number; naiveMapping: number };
  allPayoutsPushedAndVerified: boolean;
  totalTx: number;
};

export default function Feb6Replay({ state }: { state: PoolState | null }) {
  const [shake, setShake] = useState<Shake | null>(null);
  const [bench, setBench] = useState<Bench | null>(null);
  const [tight, setTight] = useState<Tight | null>(null);

  useEffect(() => {
    fetch("/data/feb6-shakemap.json").then((r) => r.json()).then(setShake);
    fetch("/data/benchmark-results.json").then((r) => r.json()).then(setBench);
    fetch("/data/settle-tight-results.json").then((r) => r.json()).then(setTight);
  }, []);

  const b = bench?.benchmark;
  const totalPolicies = bench ? bench.workload.cells.length * bench.workload.policiesPerCell : 0;
  const tightPolicies = tight ? tight.workload.cells * tight.workload.policiesPerCell : 0;
  // Scale table: prefer the tight-limit (real execution) settle cost; fall back to the billed one.
  const gasPerPolicy = tight
    ? Math.round(tight.totals.artciPool.tightLimit / tightPolicies)
    : b
      ? Math.round(b.artciPool.settle.gasBilled.total / totalPolicies)
      : 0;
  // Same workload shape in both runs (4 cells × 10 policies, 3 × MMI VII + 1 × MMI VI).
  const e2e =
    b && tight
      ? (() => {
          const naive = b.naiveMapping.buy.gasBilled.total + tight.totals.naiveMapping.tightLimit;
          const pool = b.artciPool.buy.gasBilled.total + tight.totals.artciPool.tightLimit;
          return Math.round(((naive - pool) / naive) * 1000) / 10;
        })()
      : null;
  const monadBlockMs = state?.avgBlockTimeMs ?? null;
  const monadBlockGas = state?.blockGasLimit ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Card
          title="6 Şubat 2023 · USGS ShakeMap → H3 res-5"
          right={
            <div className="flex flex-wrap gap-2 text-xs">
              {[8, 7, 6, 5].map((c) => (
                <span key={c} className="flex items-center gap-1">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: mmiColor(c) }} />
                  {c === 8 ? "VIII+" : roman(c)}
                </span>
              ))}
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm border-2 border-cyan" />replay</span>
            </div>
          }
        >
          <div className="h-[540px]">
            {shake && bench ? (
              <Feb6Map
                cells={shake.cells}
                provinces={shake.provinces}
                replayCells={[...bench.workload.cells.map((c) => c.h3), bench.workload.frontRunCell.h3]}
              />
            ) : (
              <div className="h-full w-full animate-pulse rounded-lg bg-panel-2" />
            )}
          </div>
          {shake && (
            <p className="mt-2 text-xs text-muted">
              Kaynak:{" "}
              {shake.source.events.map((e, i) => (
                <span key={e.id}>
                  {i > 0 && " · "}
                  <Ext href={e.url}>
                    {e.id} M{e.magnitude} {e.description.split(",")[0]}
                  </Ext>{" "}
                  ({fmt(e.gridPoints)} nokta)
                </span>
              ))}
              . Hücre MMI = hücredeki en yüksek ızgara değeri (iki deprem); zincire giden sınıf = yuvarlanmış MMI.
            </p>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-3">
            <Metric label="H3 hücresi" value={shake ? fmt(shake.summary.cells) : "…"} />
            <Metric label="MMI VII+ · %100" value={shake ? fmt(shake.summary.cellsMmi7Plus) : "…"} tone="quake" />
            <Metric label="MMI VI · %50" value={shake ? fmt(shake.summary.cellsMmi6) : "…"} tone="amber" />
          </div>
          <Card title="11 il + Kayseri · il merkezi hücresi">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="pb-2">İl</th>
                  <th className="pb-2 text-right">Merkez MMI</th>
                  <th className="pb-2 text-right">Sınıf</th>
                  <th className="pb-2 text-right">Ödeme</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {shake?.provinces.map((p) => (
                  <tr key={p.name} className="border-t border-line">
                    <td className="py-1.5 font-sans font-semibold">{p.name}</td>
                    <td className="py-1.5 text-right">{p.centerMmi ?? "ızgara dışı"}</td>
                    <td className="py-1.5 text-right font-bold" style={{ color: mmiColor(p.centerMmiClass ?? 0) }}>
                      {roman(p.centerMmiClass)}
                    </td>
                    <td className="py-1.5 text-right">
                      {p.centerMmiClass == null ? "—" : p.centerMmiClass >= 7 ? "%100" : p.centerMmiClass === 6 ? "%50" : "%0"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      </div>

      {bench && b && (
        <>
          <div className="grid gap-3 md:grid-cols-4">
            <Metric
              label="Uçtan uca gas tasarrufu"
              value={`%${e2e ?? b.savingsPct.endToEnd}`}
              tone="ok"
              sub={e2e ? "alım (replay) + settle (sıkı limit)" : "alım + ödeme, faturalanan limit"}
            />
            <Metric label="Poliçe alım tasarrufu" value={`%${b.savingsPct.buy}`} tone="ok" sub={`${fmt(b.artciPool.buy.gasBilled.avg)} vs ${fmt(b.naiveMapping.buy.gasBilled.avg)} ort.`} />
            <Metric
              label="Toplu ödeme tasarrufu"
              value={`%${tight ? tight.savingsPct.tightLimit : b.savingsPct.settle}`}
              tone={tight ? "ok" : "amber"}
              sub={tight ? `sıkı limit · tahmine göre yalnızca %${tight.savingsPct.nodeEstimate}` : "faturalanan limit"}
            />
            <Metric
              label="Tx onay süresi p50 / p95"
              value={`${bench.latencyAllConfirmedTxMs.p50} / ${bench.latencyAllConfirmedTxMs.p95}`}
              unit="ms"
              tone="cyan"
              sub={`${bench.latencyAllConfirmedTxMs.count} onaylı tx · eth_sendRawTransactionSync`}
            />
          </div>

          {tight && (
            <Card
              title={`Settle · sıkı gas limiti (gerçek yürütme) · ${tight.totalTx} gerçek tx · ArtciPool v1`}
              right={
                <Badge tone={tight.allPayoutsPushedAndVerified ? "ok" : "quake"}>
                  {tight.allPayoutsPushedAndVerified ? `${tightPolicies} + ${tightPolicies} ödeme push · doğrulandı` : "doğrulanamadı"}
                </Badge>
              }
            >
              <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
                <div className="flex flex-col gap-5">
                  <Bar label={`settleCellBatch · sıkı limit toplamı (${tightPolicies} poliçe)`} a={tight.totals.artciPool.tightLimit} b={tight.totals.naiveMapping.tightLimit} />
                  <Bar label="Aynı settle · düğüm eth_estimateGas toplamı" a={tight.totals.artciPool.nodeEstimate} b={tight.totals.naiveMapping.nodeEstimate} />
                  <p className="text-xs leading-relaxed text-muted">
                    Her settle için gereken en düşük gas, eth_call ile ikili aramayla bulundu (canlı durum, %1 hassasiyet). Tx bu
                    minimumun ×1,03&apos;ü limitle gerçekten yayınlandı; Monad bu limiti faturalar. Her ödemenin push edildiği
                    zincirde doğrulandı: ArtciPool&apos;da PolicyPaid event&apos;i, fallback yok; naive&apos;de pendingClaims değişmedi.
                    Düğüm tahmini ArtciPool settle&apos;ını {tight.estimateInflation.artciPool}x, naive&apos;i{" "}
                    {tight.estimateInflation.naiveMapping}x şişiriyor; bu yüzden tahmine göre fark %{tight.savingsPct.nodeEstimate}{" "}
                    gibi görünüyordu.
                  </p>
                </div>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className="pb-2">H3 hücre</th>
                      <th className="pb-2 text-right">MMI</th>
                      <th className="pb-2 text-right">ArtciPool</th>
                      <th className="pb-2 text-right">Naive</th>
                      <th className="pb-2 text-right">Fark</th>
                      <th className="pb-2 text-right">Tx</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {tight.rows.map((r) => (
                      <tr key={r.h3} className="border-t border-line">
                        <td className="py-1.5">{r.h3}</td>
                        <td className="py-1.5 text-right">{roman(r.mmiClass)}</td>
                        <td className="py-1.5 text-right font-bold text-ok">{fmt(r.artciPool.tightLimit)}</td>
                        <td className="py-1.5 text-right">{fmt(r.naiveMapping.tightLimit)}</td>
                        <td className="py-1.5 text-right text-ok">
                          −%{Math.round((1 - r.artciPool.tightLimit / r.naiveMapping.tightLimit) * 100)}
                        </td>
                        <td className="py-1.5 text-right text-xs">
                          <Ext href={txUrl(r.artciPool.tx)}>pool</Ext> · <Ext href={txUrl(r.naiveMapping.tx)}>naive</Ext>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <div className="grid gap-4 xl:grid-cols-2">
            <Card
              title={`Canlı testnet benchmark · ${bench.totalTx} gerçek tx · ArtciPool v1`}
              right={<Badge tone="cyan">{new Date(bench.generatedAt).toLocaleString("tr-TR")}</Badge>}
            >
              <div className="flex flex-col gap-5">
                <Bar label="Ortalama buyPolicy gas" a={b.artciPool.buy.gasBilled.avg} b={b.naiveMapping.buy.gasBilled.avg} />
                <Bar label={`settleCellBatch toplam gas (${totalPolicies} poliçe) · tahmin × 1,05 limit`} a={b.artciPool.settle.gasBilled.total} b={b.naiveMapping.settle.gasBilled.total} />
              </div>
              <div className="mt-4 rounded-lg border border-amber/60 bg-amber/10 p-3 text-xs leading-relaxed">
                <b className="text-amber">Settle uyarısı:</b> Monad düğümünün eth_estimateGas değeri, dışarıya MON gönderen settle
                çağrılarında ödenen tutarla orantılı büyüyor. 0,05 MON ödemeli tek poliçe için tahmin 494.537 gas, ama aynı settle
                sabit 150.000 limitle başarıyla çalıştı (PolicyPaid,{" "}
                <Ext href={txUrl("0x8ed96f02bb23ab4d1f96ba77bde6cf0ae22fa73b368fdf415d44dea214f8f974")}>tx</Ext>). Settle
                çubukları gerçek yürütme maliyetini değil, faturalanan limiti gösterir; gerçek yürütme farkı yukarıdaki sıkı limit ölçümündedir. Poliçe alımı dışarıya değer göndermediği
                için alım karşılaştırması bundan etkilenmez.
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Aynı hücreler, aynı prim, aynı sahip cüzdan, tx tx sırayla. Monad, beyan edilen gas limitini faturalar ve
                makbuzda gasUsed = limit döner; limit = düğümün eth_estimateGas × 1,05. Naive kontrat MMI&apos;yı parametre
                alır (oracle kontrolü yok) — bu, naive&apos;in lehinedir. Düğüm tahminine göre tasarruf: %{b.savingsPct.endToEndByNodeEstimate}.
              </p>
              <p className="mt-2 rounded-lg border border-line bg-panel-2 p-2 text-xs leading-relaxed text-muted">
                <b className="text-white">v2 notu:</b> Bu ölçümler v1 kontratına aittir. Canlı v2 (KVKK kimlik hash&apos;i, Sybil
                tavanı, denetim makbuzu, solvency guard) forge --isolate ölçümünde alımda naiften hâlâ %31,8 ucuz (148.991 vs 218.598
                gas), settle&apos;da ise uyum kaydı yüzünden %34,7 pahalı (100 poliçe: 3,22M vs 2,39M gas).
              </p>
            </Card>

            <Card title="Monad vs Ethereum · aynı ödeme işi ölçeği">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="pb-2" />
                    <th className="pb-2 text-right">Monad Testnet</th>
                    <th className="pb-2 text-right">Ethereum L1</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  <tr className="border-t border-line">
                    <td className="py-2 font-sans">Blok süresi</td>
                    <td className="py-2 text-right font-bold text-cyan">{monadBlockMs ? `${monadBlockMs} ms` : "…"}</td>
                    <td className="py-2 text-right">12 s</td>
                  </tr>
                  <tr className="border-t border-line">
                    <td className="py-2 font-sans">Blok gas limiti</td>
                    <td className="py-2 text-right font-bold text-cyan">{monadBlockGas ? `${fmt(monadBlockGas / 1e6)}M` : "…"}</td>
                    <td className="py-2 text-right">{fmt(ETH.blockGasLimit / 1e6)}M</td>
                  </tr>
                  <tr className="border-t border-line">
                    <td className="py-2 font-sans">5–15 s sismik pencerede blok</td>
                    <td className="py-2 text-right font-bold text-ok">
                      {monadBlockMs ? `${Math.floor(5000 / monadBlockMs)}–${Math.floor(15000 / monadBlockMs)}` : "…"}
                    </td>
                    <td className="py-2 text-right text-quake">0–1</td>
                  </tr>
                  <tr className="border-t border-line">
                    <td className="py-2 font-sans">Ödeme / saniye (gösterge)</td>
                    <td className="py-2 text-right font-bold text-ok">
                      {monadBlockMs && monadBlockGas ? fmt(Math.floor(monadBlockGas / gasPerPolicy) / (monadBlockMs / 1000)) : "…"}
                    </td>
                    <td className="py-2 text-right">{fmt(Math.floor(ETH.blockGasLimit / gasPerPolicy) / 12)}</td>
                  </tr>
                  <tr className="border-t border-line">
                    <td className="py-2 font-sans">Tek tx&apos;te ödeme (30M tx limiti)</td>
                    <td className="py-2 text-right font-bold">{fmt(Math.floor(MONAD_TX_GAS_LIMIT / gasPerPolicy))}</td>
                    <td className="py-2 text-right">—</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Monad değerleri canlı RPC&apos;den (son 1000 blok ortalaması). Ödeme/saniye, sıkı limitli settle ölçümündeki {fmt(gasPerPolicy)} gas/poliçe
                (tx sabit maliyeti dahil, 10 poliçelik batch) ile blok gas limitinden hesaplanır; büyük batch&apos;lerde poliçe başı maliyet düşer; Ethereum satırı aynı gas/poliçe varsayımıyla göstergedir (Ethereum: {ETH.note}).
              </p>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Sismik front-run kilidi · zincir kanıtı">
              <ul className="flex flex-col gap-2 font-mono text-sm">
                <li className="flex flex-wrap items-center gap-3">
                  <Badge tone="ok">CONFIRMED</Badge> reportPWaveFreeze · {bench.seismicLock.pwaveFreeze.latencyMs} ms
                  <Ext href={txUrl(bench.seismicLock.pwaveFreeze.hash)}>{short(bench.seismicLock.pwaveFreeze.hash)}</Ext>
                </li>
                <li className="flex flex-wrap items-center gap-3">
                  <Badge tone="quake">REVERTED</Badge> front-run buyPolicy · {bench.seismicLock.frontRunAttempt.revertReason?.split("(")[0]}
                  <Ext href={txUrl(bench.seismicLock.frontRunAttempt.hash)}>{short(bench.seismicLock.frontRunAttempt.hash)}</Ext>
                </li>
                <li className="flex flex-wrap items-center gap-3">
                  <Badge tone="ok">CONFIRMED</Badge> reportShaking (2-of-3) · {bench.oracle.reportShaking.latencyMs} ms
                  <Ext href={txUrl(bench.oracle.reportShaking.hash)}>{short(bench.oracle.reportShaking.hash)}</Ext>
                </li>
              </ul>
            </Card>
            <Card title={`Gerçek MMI ile ödeme (v1) · rapordan son ödemeye ${fmt(bench.reportToLastPayoutMs)} ms`}>
              <table className="w-full text-sm">
                <tbody className="font-mono">
                  {bench.payouts.map((p) => (
                    <tr key={p.h3} className="border-t border-line first:border-0">
                      <td className="py-1.5">{p.h3}</td>
                      <td className="py-1.5 font-bold" style={{ color: mmiColor(p.mmiClass) }}>MMI {roman(p.mmiClass)}</td>
                      <td className="py-1.5 text-right">{p.paidPolicies} poliçe</td>
                      <td className="py-1.5 text-right font-bold text-ok">{p.paidTotalMon} MON</td>
                      <td className="py-1.5 text-right">
                        <Ext href={txUrl(p.tx)}>tx</Ext>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
