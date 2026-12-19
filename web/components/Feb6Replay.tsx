"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { txUrl } from "@/lib/config";
import type { PoolState } from "@/lib/types";
import { Badge, Card, Disclosure, Ext, fmt, short } from "./ui";
import { mmiColor, roman, type Province, type ShakeCell } from "@/lib/mmi";

const Feb6Map = dynamic(() => import("./Feb6Map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-white/[0.03]" />,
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
  const saving = b > 0 ? Math.round((1 - a / b) * 1000) / 10 : 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-white/80">{label}</span>
        <span className="text-sm font-semibold text-ok">−%{fmt(saving, 1)}</span>
      </div>
      {[
        { n: "MIP-8 paketli", v: a, c: "bg-gradient-to-r from-ok/70 to-ok" },
        { n: "Klasik mapping", v: b, c: "bg-gradient-to-r from-quake/50 to-quake/80" },
      ].map((r) => (
        <div key={r.n} className="flex items-center gap-3">
          <div className="w-28 shrink-0 text-xs text-muted">{r.n}</div>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
            <div className={`h-full rounded-full ${r.c}`} style={{ width: `${(r.v / max) * 100}%` }} />
          </div>
          <div className="w-24 text-right font-mono text-xs text-white/85">{fmt(r.v)}</div>
        </div>
      ))}
    </div>
  );
}

function Kpi({ value, label, sub }: { value: string; label: string; sub: string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0e131b]/90 px-6 py-5">
      <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-ok/10 blur-3xl" />
      <div className="text-5xl font-semibold tracking-tight text-ok md:text-6xl">{value}</div>
      <div className="mt-2 text-[15px] font-medium text-white">{label}</div>
      <div className="mt-0.5 text-xs text-muted">{sub}</div>
    </div>
  );
}

const pctTr = (v: number, d: number) => `%${fmt(v, d)}`;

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

  // Real txs on testnet with the v1 contract: replay + tight settle + live UI flow (5) + gas probe (8); see README.
  const totalTx = bench && tight ? bench.totalTx + tight.totalTx + 5 + 8 : null;
  const topProvinces = shake
    ? [...shake.provinces].filter((p) => p.centerMmi != null).sort((x, y) => (y.centerMmi ?? 0) - (x.centerMmi ?? 0))
    : [];

  return (
    <div className="flex flex-col gap-5">
      {b && tight ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Kpi
            value={pctTr(b.savingsPct.buy, 1)}
            label="Daha az gas · poliçe alımı"
            sub={`${fmt(b.artciPool.buy.gasBilled.avg)} vs ${fmt(b.naiveMapping.buy.gasBilled.avg)} gas / alım`}
          />
          <Kpi
            value={pctTr(tight.savingsPct.tightLimit, 2)}
            label="Daha az gas · sıkı limitli ödeme"
            sub={`${fmt(tight.totals.artciPool.tightLimit)} vs ${fmt(tight.totals.naiveMapping.tightLimit)} gas · ${tightPolicies}+${tightPolicies} ödeme`}
          />
          <Kpi
            value={pctTr(e2e ?? b.savingsPct.endToEnd, 1)}
            label="Uçtan uca gas tasarrufu"
            sub={`${totalTx} gerçek Monad Testnet tx · ArtciPool v1`}
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[132px] animate-pulse rounded-2xl border border-white/10 bg-white/[0.02]" />
          ))}
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1.35fr_1fr]">
        <section className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0e131b]/90">
          <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <h3 className="text-[13px] font-semibold tracking-wide text-white/70">6 Şubat 2023 · USGS ShakeMap → H3 (11 il)</h3>
            <div className="flex flex-wrap items-center gap-3 text-xs text-white/75">
              {[8, 7, 6, 5].map((c) => (
                <span key={c} className="flex items-center gap-1.5">
                  <i className="h-2.5 w-2.5 rounded-sm" style={{ background: mmiColor(c) }} />
                  {c === 8 ? "VIII+" : roman(c)}
                </span>
              ))}
              <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm border border-cyan" />replay</span>
            </div>
          </header>
          <div className="h-[520px] border-y border-white/10">
            {shake && bench ? (
              <Feb6Map
                cells={shake.cells}
                provinces={shake.provinces}
                replayCells={[...bench.workload.cells.map((c) => c.h3), bench.workload.frontRunCell.h3]}
              />
            ) : (
              <div className="h-full w-full animate-pulse bg-white/[0.03]" />
            )}
          </div>
          <div className="grid grid-cols-3 divide-x divide-white/10">
            {[
              { l: "H3 hücresi", v: shake?.summary.cells, c: "text-white" },
              { l: "MMI VII+ · %100 ödeme", v: shake?.summary.cellsMmi7Plus, c: "text-quake" },
              { l: "MMI VI · %50 ödeme", v: shake?.summary.cellsMmi6, c: "text-amber" },
            ].map((x) => (
              <div key={x.l} className="px-5 py-3">
                <div className={`text-xl font-semibold ${x.c}`}>{x.v != null ? fmt(x.v) : "…"}</div>
                <div className="text-xs text-muted">{x.l}</div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-5">
          <Card title="MIP-8 paketli Policy[] vs klasik mapping" right={<Badge>gerçek testnet · v1</Badge>}>
            {b && tight ? (
              <div className="flex flex-col gap-6">
                <Bar label="Poliçe alımı · ortalama gas" a={b.artciPool.buy.gasBilled.avg} b={b.naiveMapping.buy.gasBilled.avg} />
                <Bar
                  label={`Toplu ödeme · sıkı limit (${tightPolicies} poliçe)`}
                  a={tight.totals.artciPool.tightLimit}
                  b={tight.totals.naiveMapping.tightLimit}
                />
                <Bar
                  label="Uçtan uca · alım + ödeme"
                  a={b.artciPool.buy.gasBilled.total + tight.totals.artciPool.tightLimit}
                  b={b.naiveMapping.buy.gasBilled.total + tight.totals.naiveMapping.tightLimit}
                />
              </div>
            ) : (
              <div className="h-48 animate-pulse rounded-xl bg-white/[0.03]" />
            )}
          </Card>

          <Card title="En çok etkilenen il merkezleri" className="flex-1">
            <ul className="grid grid-cols-2 gap-x-6 gap-y-1">
              {topProvinces.slice(0, 10).map((p) => (
                <li key={p.name} className="flex items-center justify-between gap-2 border-b border-white/[0.06] py-1.5 text-sm">
                  <span className="truncate">{p.name}</span>
                  <span className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted">{p.centerMmi}</span>
                    <span
                      className="w-12 rounded-md py-0.5 text-center font-mono text-xs font-semibold text-white"
                      style={{ background: mmiColor(p.centerMmiClass ?? 0) }}
                    >
                      {roman(p.centerMmiClass)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">MMI VII+ → %100 · VI → %50 ödeme. Değer: il merkezi H3 hücresinin ölçülen MMI&apos;sı.</p>
          </Card>
        </div>
      </div>

      {bench && b && (
        <Disclosure title="Monad eth_estimateGas Mühendislik Bulgusu & Kanıtlar" right={<Badge tone="amber">jüri detayı</Badge>}>
          <div className="flex flex-col gap-6 text-sm">
            <div className="rounded-xl border border-amber/25 bg-amber/[0.06] p-4 text-[13px] leading-relaxed text-white/85">
              <b className="text-amber">Bulgu:</b> Monad düğümünün eth_estimateGas değeri, dışarıya MON gönderen settle
              çağrılarında ödenen tutarla birlikte büyüyor. 0,05 MON ödemeli tek poliçe için tahmin 494.537 gas, ama aynı settle
              sabit 150.000 limitle başarıyla çalıştı (
              <Ext href={txUrl("0x8ed96f02bb23ab4d1f96ba77bde6cf0ae22fa73b368fdf415d44dea214f8f974")}>tx</Ext>). Monad beyan
              edilen limiti faturaladığı için gerçek yürütme farkını, ikili aramayla bulunan minimum gas × 1,03 limitle yeniden
              ölçtük.
              {tight && (
                <>
                  {" "}Tahmin ArtciPool settle&apos;ını {tight.estimateInflation.artciPool}x, naive&apos;i{" "}
                  {tight.estimateInflation.naiveMapping}x şişiriyor; tahmine bakılsaydı fark yalnızca %
                  {fmt(tight.savingsPct.nodeEstimate, 2)} görünecekti.
                </>
              )}
            </div>

            {tight && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold text-white/70">
                    Sıkı limitli settle · {tight.totalTx} gerçek tx
                  </h4>
                  <Badge tone={tight.allPayoutsPushedAndVerified ? "ok" : "quake"}>
                    {tight.allPayoutsPushedAndVerified ? `${tightPolicies} + ${tightPolicies} ödeme push · zincirde doğrulandı` : "doğrulanamadı"}
                  </Badge>
                </div>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="pb-2 font-medium">H3 hücre</th>
                      <th className="pb-2 text-right font-medium">MMI</th>
                      <th className="pb-2 text-right font-medium">ArtciPool</th>
                      <th className="pb-2 text-right font-medium">Naive</th>
                      <th className="pb-2 text-right font-medium">Fark</th>
                      <th className="pb-2 text-right font-medium">Tx</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {tight.rows.map((r) => (
                      <tr key={r.h3} className="border-t border-white/[0.06]">
                        <td className="py-2">{r.h3}</td>
                        <td className="py-2 text-right">{roman(r.mmiClass)}</td>
                        <td className="py-2 text-right text-ok">{fmt(r.artciPool.tightLimit)}</td>
                        <td className="py-2 text-right">{fmt(r.naiveMapping.tightLimit)}</td>
                        <td className="py-2 text-right text-ok">−%{Math.round((1 - r.artciPool.tightLimit / r.naiveMapping.tightLimit) * 100)}</td>
                        <td className="py-2 text-right text-xs">
                          <Ext href={txUrl(r.artciPool.tx)}>pool</Ext> · <Ext href={txUrl(r.naiveMapping.tx)}>naive</Ext>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-5">
                <h4 className="text-[13px] font-semibold text-white/70">
                  Replay benchmark · {bench.totalTx} gerçek tx · tahmin × 1,05 limit
                </h4>
                <Bar label="Ortalama buyPolicy gas" a={b.artciPool.buy.gasBilled.avg} b={b.naiveMapping.buy.gasBilled.avg} />
                <Bar
                  label={`settleCellBatch toplamı (${totalPolicies} poliçe) · faturalanan`}
                  a={b.artciPool.settle.gasBilled.total}
                  b={b.naiveMapping.settle.gasBilled.total}
                />
                <p className="text-xs leading-relaxed text-muted">
                  Aynı hücreler, prim ve cüzdan; işlemler sırayla. Naive kontrat MMI&apos;yı parametre alır (oracle kontrolü yok), bu
                  naive&apos;in lehinedir. Tx onay süresi p50 {bench.latencyAllConfirmedTxMs.p50} ms · p95{" "}
                  {bench.latencyAllConfirmedTxMs.p95} ms ({bench.latencyAllConfirmedTxMs.count} tx). Rapordan son ödemeye{" "}
                  {fmt(bench.reportToLastPayoutMs)} ms.
                </p>
              </div>

              <div>
                <h4 className="mb-2 text-[13px] font-semibold text-white/70">Monad vs Ethereum · aynı ödeme işi</h4>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="pb-2" />
                      <th className="pb-2 text-right font-medium">Monad Testnet</th>
                      <th className="pb-2 text-right font-medium">Ethereum L1</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-white/[0.06]">
                      <td className="py-2">Blok süresi</td>
                      <td className="py-2 text-right font-mono text-cyan">{monadBlockMs ? `${monadBlockMs} ms` : "…"}</td>
                      <td className="py-2 text-right font-mono">12 s</td>
                    </tr>
                    <tr className="border-t border-white/[0.06]">
                      <td className="py-2">Blok gas limiti</td>
                      <td className="py-2 text-right font-mono text-cyan">{monadBlockGas ? `${fmt(monadBlockGas / 1e6)}M` : "…"}</td>
                      <td className="py-2 text-right font-mono">{fmt(ETH.blockGasLimit / 1e6)}M</td>
                    </tr>
                    <tr className="border-t border-white/[0.06]">
                      <td className="py-2">5–15 s sismik pencerede blok</td>
                      <td className="py-2 text-right font-mono text-ok">
                        {monadBlockMs ? `${Math.floor(5000 / monadBlockMs)}–${Math.floor(15000 / monadBlockMs)}` : "…"}
                      </td>
                      <td className="py-2 text-right font-mono text-quake">0–1</td>
                    </tr>
                    <tr className="border-t border-white/[0.06]">
                      <td className="py-2">Ödeme / saniye (gösterge)</td>
                      <td className="py-2 text-right font-mono text-ok">
                        {monadBlockMs && monadBlockGas ? fmt(Math.floor(monadBlockGas / gasPerPolicy) / (monadBlockMs / 1000)) : "…"}
                      </td>
                      <td className="py-2 text-right font-mono">{fmt(Math.floor(ETH.blockGasLimit / gasPerPolicy) / 12)}</td>
                    </tr>
                    <tr className="border-t border-white/[0.06]">
                      <td className="py-2">Tek tx&apos;te ödeme (30M limit)</td>
                      <td className="py-2 text-right font-mono">{fmt(Math.floor(MONAD_TX_GAS_LIMIT / gasPerPolicy))}</td>
                      <td className="py-2 text-right font-mono">—</td>
                    </tr>
                  </tbody>
                </table>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  Monad değerleri canlı RPC&apos;den. Ödeme/saniye, sıkı limitli ölçümdeki {fmt(gasPerPolicy)} gas/poliçe ile hesaplanır
                  (10 poliçelik batch, tx sabit maliyeti dahil). Ethereum: {ETH.note}.
                </p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <h4 className="mb-2 text-[13px] font-semibold text-white/70">Sismik front-run kilidi · zincir kanıtı</h4>
                <ul className="flex flex-col gap-2 text-sm">
                  <li className="flex flex-wrap items-center gap-2">
                    <Badge tone="ok">onaylandı</Badge> reportPWaveFreeze · {bench.seismicLock.pwaveFreeze.latencyMs} ms
                    <Ext href={txUrl(bench.seismicLock.pwaveFreeze.hash)}>{short(bench.seismicLock.pwaveFreeze.hash, 4)}</Ext>
                  </li>
                  <li className="flex flex-wrap items-center gap-2">
                    <Badge tone="quake">revert</Badge> front-run buyPolicy · {bench.seismicLock.frontRunAttempt.revertReason?.split("(")[0]}
                    <Ext href={txUrl(bench.seismicLock.frontRunAttempt.hash)}>{short(bench.seismicLock.frontRunAttempt.hash, 4)}</Ext>
                  </li>
                  <li className="flex flex-wrap items-center gap-2">
                    <Badge tone="ok">onaylandı</Badge> reportShaking (2-of-3) · {bench.oracle.reportShaking.latencyMs} ms
                    <Ext href={txUrl(bench.oracle.reportShaking.hash)}>{short(bench.oracle.reportShaking.hash, 4)}</Ext>
                  </li>
                </ul>
              </div>
              <div>
                <h4 className="mb-2 text-[13px] font-semibold text-white/70">Gerçek MMI ile ödemeler</h4>
                <table className="w-full text-sm">
                  <tbody className="font-mono">
                    {bench.payouts.map((p) => (
                      <tr key={p.h3} className="border-t border-white/[0.06] first:border-0">
                        <td className="py-1.5">{p.h3}</td>
                        <td className="py-1.5" style={{ color: mmiColor(p.mmiClass) }}>MMI {roman(p.mmiClass)}</td>
                        <td className="py-1.5 text-right">{p.paidPolicies} poliçe</td>
                        <td className="py-1.5 text-right text-ok">{p.paidTotalMon} MON</td>
                        <td className="py-1.5 text-right"><Ext href={txUrl(p.tx)}>tx</Ext></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <p className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs leading-relaxed text-muted">
              <b className="text-white">v1 / v2 notu:</b> Bu sekmedeki testnet ölçümleri v1 kontratına aittir. Canlı v2 (KVKK kimlik
              hash&apos;i, Sybil tavanı, denetim makbuzu, solvency guard) forge --isolate ölçümünde alımda naiften hâlâ %31,8 ucuz
              (148.991 vs 218.598 gas), ödemede ise uyum kaydı yüzünden %34,7 pahalı (100 poliçe: 3,22M vs 2,39M gas).
              {shake && (
                <>
                  {" "}Kaynak:{" "}
                  {shake.source.events.map((e, i) => (
                    <span key={e.id}>
                      {i > 0 && " · "}
                      <Ext href={e.url}>
                        {e.id} M{e.magnitude}
                      </Ext>{" "}
                      ({fmt(e.gridPoints)} nokta)
                    </span>
                  ))}
                  . Hücre MMI = hücredeki en yüksek ızgara değeri.
                </>
              )}
            </p>
          </div>
        </Disclosure>
      )}
    </div>
  );
}
