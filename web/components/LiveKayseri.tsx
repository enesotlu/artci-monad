"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import {
  Lock,
  ShieldAlert,
  Banknote,
  FileSignature,
  Loader2,
  CheckCircle2,
  XCircle,
  Fingerprint,
  Users,
  Gauge,
  Activity,
  BadgeCheck,
} from "lucide-react";
import { DEMO_CITIZENS, DEMO_PREMIUM_MON, KAYSERI_CENTER_CELL, TIER_REFERENCE, TIERS, h3ToId } from "@/lib/config";
import type { LogEntry, PoolState, TxResult } from "@/lib/types";
import { Badge, Card, Ext, Metric, fmt, short } from "./ui";

const KayseriMap = dynamic(() => import("./KayseriMap"), {
  ssr: false,
  loading: () => <div className="h-full min-h-[420px] w-full animate-pulse rounded-lg bg-panel-2" />,
});

type StepKey = "buy" | "pwave" | "frontrun" | "shaking" | "sybil";

const STEPS: { key: StepKey; n: number; title: string; sub: string; icon: typeof Lock; tone: string }[] = [
  { key: "buy", n: 1, title: `Poliçe Al (${DEMO_PREMIUM_MON} MON)`, sub: "buyPolicy · gerçek testnet tx", icon: FileSignature, tone: "border-cyan" },
  { key: "pwave", n: 2, title: "P-Dalgası Tespit Et", sub: "2-of-3 imza · hücre kilitlenir", icon: Lock, tone: "border-amber" },
  { key: "frontrun", n: 3, title: "Sismik Front-Run Dene", sub: "kilitliyken alım → REVERT kanıtı", icon: ShieldAlert, tone: "border-quake" },
  { key: "shaking", n: 4, title: "2-of-3 Oracle M6.2 Raporla & Öde", sub: "reportShaking + settleCellBatch + denetim makbuzu", icon: Banknote, tone: "border-ok" },
  { key: "sybil", n: 5, title: "Sybil Denemesi", sub: "aynı kimlik, 2. cüzdan, tavan üstü teminat → REVERT", icon: Users, tone: "border-violet-400" },
];

const pct = (bps: number) => `%${(bps / 100).toFixed(1)}`;
const hrs = (s: number) => (s >= 3600 ? `${Math.ceil(s / 3600)} sa` : `${Math.ceil(s / 60)} dk`);

export default function LiveKayseri({
  state,
  nowSec,
  refresh,
}: {
  state: PoolState | null;
  nowSec: number;
  refresh: () => void;
}) {
  const [selected, setSelected] = useState<string>(KAYSERI_CENTER_CELL);
  const [citizenId, setCitizenId] = useState<string>(DEMO_CITIZENS[0].id);
  const [busy, setBusy] = useState<StepKey | null>(null);
  const [mmi, setMmi] = useState(7);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [done, setDone] = useState<Partial<Record<StepKey, Record<string, unknown>>>>({});

  const cell = state?.cells[selected];
  const tier = TIERS[cell?.riskTier ?? 0];
  const frozenFor = cell ? Math.max(0, cell.freezeUntil - nowSec) : 0;
  const mult = cell?.multiplier ?? tier.mult;
  const omoriLeft = cell && nowSec > 0 ? Math.max(0, cell.aftershockUntil - nowSec) : 0;
  const citizen = state?.identity.citizens.find((c) => c.id === citizenId);
  const capMon = Number(state?.identity.capMon ?? 0);
  const idExposure = Number(citizen?.exposureMon ?? 0);
  const activePolicies = cell ? cell.policyCount - cell.nextSettleIndex : 0;

  const push = (e: Omit<LogEntry, "id" | "at">) =>
    setLog((l) => [{ ...e, id: Date.now() + Math.random(), at: new Date().toLocaleTimeString("tr-TR") }, ...l].slice(0, 30));

  const run = useCallback(
    async (key: StepKey) => {
      setBusy(key);
      const url =
        key === "pwave" ? "/api/oracle/pwave" : key === "shaking" ? "/api/oracle/shaking" : "/api/demo/buy-and-frontrun";
      const body =
        key === "pwave"
          ? { cell: selected, durationSec: 60 }
          : key === "shaking"
            ? { cell: selected, mmi }
            : { cell: selected, action: key, citizen: citizenId };
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const j = await res.json();
        if (!j.ok) {
          push({ step: STEPS.find((s) => s.key === key)!.title, status: "ERROR", detail: j.error });
        } else {
          setDone((d) => ({ ...d, [key]: j }));
          const txs: TxResult[] = key === "shaking" ? [j.report, j.settle].filter(Boolean) : [j.tx];
          for (const tx of txs) {
            push({
              step: tx.label,
              status: tx.status === "success" ? "CONFIRMED" : "REVERTED",
              tx,
              detail: tx.revertReason,
            });
          }
        }
      } catch (e) {
        push({ step: key, status: "ERROR", detail: String(e) });
      } finally {
        setBusy(null);
        refresh();
      }
    },
    [selected, mmi, citizenId, refresh],
  );

  const buy = done.buy as { tx: TxResult; payoutMon: string; policyIndex: number } | undefined;
  const pw = done.pwave as { tx: TxResult; freezeUntil: number } | undefined;
  const fr = done.frontrun as { tx: TxResult; reason: string } | undefined;
  const sy = done.sybil as { tx: TxResult; reason: string; attemptedCoverMon: string } | undefined;
  const sh = done.shaking as
    | { report: TxResult; settle: TxResult; paidPolicies: number; paidTotalMon: string; mmi: number; reportToPayoutMs: number; fallbackPending: number }
    | undefined;

  return (
    <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
      <div className="flex flex-col gap-4">
        <Card
          title="Kayseri · H3 çözünürlük 5 · 19 gerçek hücre"
          right={
            <div className="flex gap-2 text-xs text-muted">
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-cyan/40" />boş</span>
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-amber" />aktif poliçe</span>
              <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-quake" />kilitli</span>
            </div>
          }
        >
          <div className="h-[440px]">
            <KayseriMap selected={selected} onSelect={setSelected} cells={state?.cells} nowSec={nowSec} />
          </div>
        </Card>

        <Card title="Seçili hücre (zincirden canlı)">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-lg font-bold">{selected}</span>
            <span className="font-mono text-xs text-muted">uint64 {h3ToId(selected).toString()}</span>
            <Badge tone={tier.tone as "amber"}>
              {tier.label} · {tier.mult}x teminat
            </Badge>
            {omoriLeft > 0 && (
              <Badge tone="amber">
                <Activity className="h-3 w-3" /> Omori artçı penceresi · {mult}x · {hrs(omoriLeft)}
              </Badge>
            )}
            {frozenFor > 0 ? (
              <Badge tone="quake">
                <Lock className="h-3 w-3" /> KİLİTLİ · {frozenFor >= 120 ? `${Math.ceil(frozenFor / 60)} dk` : `${frozenFor} sn`}
              </Badge>
            ) : (
              <Badge tone="ok">Satışa açık</Badge>
            )}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Metric label="Aktif poliçe" value={state ? activePolicies : "…"} />
            <Metric label="Maruziyet" value={cell ? Number(cell.exposureMon).toFixed(3) : "…"} unit="MON" />
            <Metric
              label="Teminat / prim (zincirden)"
              value={`${mult}x`}
              tone={mult < tier.mult ? "amber" : "default"}
              sub={`${DEMO_PREMIUM_MON} MON → ${(Number(DEMO_PREMIUM_MON) * mult).toFixed(2)} MON`}
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
            Risk kademeleri (kontrattan okunur):
            {TIER_REFERENCE.map((r) => {
              const t = TIERS[state?.cells[r.h3]?.riskTier ?? 0];
              return (
                <Badge key={r.h3} tone={t.tone as "amber"}>
                  {r.name} · {t.mult}x
                </Badge>
              );
            })}
          </div>
          {frozenFor > 600 && (
            <p className="mt-2 text-xs text-amber">
              Bu hücre oracle raporu sonrası 1 saat kilitli (kontrat kuralı). Yeni demo için haritadan başka bir hücre seçin.
            </p>
          )}
        </Card>

        <Card
          title="KYC kimliği · KVKK uyumlu"
          right={
            <Badge tone="ok">
              <BadgeCheck className="h-3 w-3" /> KYC doğrulandı
            </Badge>
          }
        >
          <div className="flex flex-wrap gap-2">
            {DEMO_CITIZENS.map((c) => (
              <button
                key={c.id}
                onClick={() => setCitizenId(c.id)}
                className={`rounded-lg border-2 px-3 py-1.5 text-left text-sm ${citizenId === c.id ? "border-cyan bg-cyan/10" : "border-line bg-panel-2"}`}
              >
                <span className="block font-semibold">{c.label}</span>
                <span className="font-mono text-[11px] text-muted">{c.id} (demo)</span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-panel-2 p-3">
            <Fingerprint className="h-5 w-5 shrink-0 text-cyan" />
            <div className="min-w-0">
              <div className="text-xs text-muted">zincire yazılan identityHash = keccak256(TCKN ‖ salt)</div>
              <div className="truncate font-mono text-sm">{citizen?.identityHash ?? "…"}</div>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Ham kimlik numarası zincire hiç yazılmaz. Salt KYC kurumunda kalır; MASAK/devlet sorduğunda kurum, salt ile hash&apos;i
            yeniden üreterek ödemenin kime yapıldığını matematiksel olarak kanıtlar. Demo kimlikleri kurgusaldır.
          </p>
        </Card>

        <Card title="Otomatik mekanizmalar · zincirden canlı">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-line bg-panel-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] uppercase tracking-wider text-muted">
                <span className="flex items-center gap-1"><Gauge className="h-3.5 w-3.5" /> Solvency Guard</span>
                {state && (state.solvency.guardActive ? <Badge tone="quake">AKTİF</Badge> : <Badge tone="ok">satış açık</Badge>)}
              </div>
              <div className="mt-2 whitespace-nowrap font-mono text-xl font-bold">{state ? pct(state.solvency.utilizationBps) : "…"}</div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-white/10">
                <div
                  className={`h-2 ${state?.solvency.guardActive ? "bg-quake" : "bg-ok"}`}
                  style={{ width: `${Math.min(100, (state?.solvency.utilizationBps ?? 0) / 85)}%` }}
                />
              </div>
              <div className="mt-1 text-[11px] text-muted">
                maruziyet / serbest bakiye · eşik %85 · aşılırsa yeni satış durur, depositLiquidity açık kalır
              </div>
            </div>
            <div className="rounded-lg border border-line bg-panel-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] uppercase tracking-wider text-muted">
                <span className="flex items-center gap-1"><Activity className="h-3.5 w-3.5" /> Omori artçı çarpanı</span>
                {omoriLeft > 0 ? <Badge tone="amber">2x</Badge> : <Badge tone="ok">normal</Badge>}
              </div>
              <div className="mt-2 whitespace-nowrap font-mono text-xl font-bold">{mult}x</div>
              <div className="mt-1 text-[11px] text-muted">
                {omoriLeft > 0
                  ? `bu hücrede kalan artçı penceresi: ${hrs(omoriLeft)} (rapor + 1 sa kilit + ${Math.round((state?.aftershockWindowSec ?? 0) / 3600)} sa)`
                  : `sarsıntı raporundan sonra kilit + ${Math.round((state?.aftershockWindowSec ?? 259200) / 3600)} sa boyunca yeni poliçeler sabit 2x teminat alır`}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-panel-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] uppercase tracking-wider text-muted">
                <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" /> Sybil limiti</span>
                {idExposure >= capMon && capMon > 0 ? <Badge tone="quake">dolu</Badge> : <Badge tone="ok">açık</Badge>}
              </div>
              <div className="mt-2 whitespace-nowrap font-mono text-xl font-bold">
                {state ? `${idExposure.toFixed(2)}/${capMon.toFixed(2)}` : "…"} <span className="text-xs text-muted">MON</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-white/10">
                <div className="h-2 bg-cyan" style={{ width: `${capMon ? Math.min(100, (idExposure / capMon) * 100) : 0}%` }} />
              </div>
              <div className="mt-1 text-[11px] text-muted">bu kimliğin tüm cüzdanlardaki aktif teminatı / kimlik tavanı</div>
            </div>
          </div>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card title="Canlı akış · Monad Testnet">
          <div className="grid gap-2">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isDone = !!done[s.key];
              return (
                <button
                  key={s.key}
                  disabled={!!busy || !state}
                  onClick={() => run(s.key)}
                  className={`flex items-center gap-3 rounded-lg border-2 ${s.tone} bg-panel-2 px-4 py-3 text-left transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 font-mono text-lg font-bold">
                    {busy === s.key ? <Loader2 className="h-5 w-5 animate-spin" /> : s.n}
                  </span>
                  <span className="flex-1">
                    <span className="flex items-center gap-2 text-base font-bold">
                      <Icon className="h-4 w-4" /> {s.title}
                    </span>
                    <span className="text-xs text-muted">{s.sub}</span>
                  </span>
                  {isDone && <CheckCircle2 className="h-5 w-5 text-ok" />}
                </button>
              );
            })}
            <label className="mt-1 flex items-center gap-2 text-xs text-muted">
              Oracle&apos;ın raporlayacağı şiddet:
              {[6, 7, 8].map((m) => (
                <button
                  key={m}
                  onClick={() => setMmi(m)}
                  className={`rounded border px-2 py-0.5 font-mono font-bold ${mmi === m ? "border-white text-white" : "border-line"}`}
                >
                  MMI {["VI", "VII", "VIII"][m - 6]}
                </button>
              ))}
              <span>→ ödeme %{mmi >= 7 ? 100 : 50}</span>
            </label>
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-3">
          <Metric
            label="Kilit tx onayı"
            value={pw ? fmt(pw.tx.latencyMs) : "—"}
            unit={pw ? "ms" : undefined}
            tone="amber"
            sub={state ? `ort. blok süresi ${state.avgBlockTimeMs} ms (son 1000 blok)` : undefined}
          />
          <Metric
            label="Front-run"
            value={fr ? (fr.tx.status === "reverted" ? "REVERT" : "GEÇTİ") : "—"}
            tone={fr?.tx.status === "reverted" ? "quake" : "default"}
            sub={fr ? fr.reason.split("(")[0] : "kilitliyken alım denemesi"}
          />
          <Metric
            label="Ödenen"
            value={sh ? Number(sh.paidTotalMon).toFixed(3) : buy ? "0" : "—"}
            unit="MON"
            tone="ok"
            sub={sh ? `${sh.paidPolicies} poliçe · MMI ${sh.mmi} · %${sh.mmi >= 7 ? 100 : 50}` : "eksper yok, form yok"}
          />
          <Metric
            label="Rapor → ödeme"
            value={sh ? fmt(sh.reportToPayoutMs) : "—"}
            unit={sh ? "ms" : undefined}
            tone="cyan"
            sub="2 tx: reportShaking + settleCellBatch"
          />
          <Metric
            label="Sybil denemesi"
            value={sy ? (sy.tx.status === "reverted" ? "REVERT" : "GEÇTİ") : "—"}
            tone={sy?.tx.status === "reverted" ? "quake" : "default"}
            sub={sy ? `${Number(sy.attemptedCoverMon).toFixed(3)} MON teminat · IdentityCapExceeded` : "aynı kimlik, ikinci cüzdan"}
          />
          <Metric
            label="Denetim makbuzu"
            value={state ? state.audit.receipts : "—"}
            tone="ok"
            sub={state ? `PayoutAuditReceipt · toplam ${Number(state.audit.totalPaidMon).toFixed(3)} MON` : undefined}
          />
        </div>

        <Card title="On-chain işlem günlüğü" className="flex-1">
          {log.length === 0 && <p className="text-sm text-muted">Henüz işlem yok. Adım 1 ile başlayın.</p>}
          <ul className="flex max-h-[360px] flex-col gap-2 overflow-auto pr-1">
            {log.map((e) => (
              <li key={e.id} className="rounded-lg border border-line bg-panel-2 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold">
                    {e.status === "CONFIRMED" ? (
                      <CheckCircle2 className="h-4 w-4 text-ok" />
                    ) : (
                      <XCircle className="h-4 w-4 text-quake" />
                    )}
                    <span className={e.status === "CONFIRMED" ? "text-ok" : "text-quake"}>{e.status}</span>
                    <span className="font-mono text-xs text-white">{e.step}</span>
                  </span>
                  <span className="text-xs text-muted">{e.at}</span>
                </div>
                {e.tx && (
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-muted">
                    <span className="text-white">{fmt(e.tx.latencyMs)} ms</span>
                    <span>blok #{e.tx.blockNumber}</span>
                    <span>gas {fmt(e.tx.gasUsed)}</span>
                    <Ext href={e.tx.explorerUrl}>{short(e.tx.hash)}</Ext>
                  </div>
                )}
                {e.detail && <div className="mt-1 font-mono text-xs text-quake">{e.detail}</div>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Süre = sunucudan imzalı tx yayını → makbuz (eth_sendRawTransactionSync), internet gidiş-dönüşü dahil. Senaryo
            olayı (Kayseri M6.2) simülasyondur; demo oracle anahtarlarıyla imzalanır. Poliçe sahibi sunucu demo cüzdanıdır;
            identityHash seçili demo kimliğinden sunucuda üretilir.
          </p>
        </Card>
      </div>
    </div>
  );
}
