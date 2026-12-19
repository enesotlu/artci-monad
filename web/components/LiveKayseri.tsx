"use client";

import dynamic from "next/dynamic";
import { useCallback, useState, type ReactNode } from "react";
import {
  Lock,
  ShieldAlert,
  Banknote,
  FileSignature,
  Loader2,
  CheckCircle2,
  XCircle,
  Users,
  Gauge,
  Activity,
  BadgeCheck,
  AlertTriangle,
} from "lucide-react";
import { DEMO_CITIZENS, DEMO_PREMIUM_MON, KAYSERI_CENTER_CELL, TIER_REFERENCE, TIERS } from "@/lib/config";
import type { LogEntry, PoolState, TxResult } from "@/lib/types";
import { Badge, Disclosure, Ext, fmt, short, type BadgeTone } from "./ui";

const KayseriMap = dynamic(() => import("./KayseriMap"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-2xl bg-white/[0.03]" />,
});

type StepKey = "buy" | "pwave" | "frontrun" | "shaking" | "sybil";

const STEPS: { key: Exclude<StepKey, "sybil">; n: number; title: string; sub: string; icon: typeof Lock; accent: string }[] = [
  { key: "buy", n: 1, title: "Poliçe Al", sub: `${DEMO_PREMIUM_MON} MON prim`, icon: FileSignature, accent: "text-cyan" },
  { key: "pwave", n: 2, title: "P-Dalgası Kilidi", sub: "2-of-3 oracle imzası", icon: Lock, accent: "text-amber" },
  { key: "frontrun", n: 3, title: "Front-Run Dene", sub: "kilitliyken alım", icon: ShieldAlert, accent: "text-quake" },
  { key: "shaking", n: 4, title: "Raporla & Öde", sub: "rapor + toplu ödeme", icon: Banknote, accent: "text-ok" },
];
const TITLES: Record<StepKey, string> = {
  buy: "Poliçe Al",
  pwave: "P-Dalgası Kilidi",
  frontrun: "Front-Run Denemesi",
  shaking: "Raporla & Öde",
  sybil: "Sybil Denemesi",
};

const TIER_TONE: Record<number, BadgeTone> = { 0: "amber", 1: "ok", 2: "quake" };
const SHORT_TIER: Record<number, string> = { 0: "Orta risk", 1: "Düşük risk", 2: "Fay hattı" };

type Last = { key: StepKey; ok: boolean; j: Record<string, unknown>; error?: string };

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
  const [last, setLast] = useState<Last | null>(null);
  const [done, setDone] = useState<Partial<Record<StepKey, true>>>({});

  const cell = state?.cells[selected];
  const tierId = cell?.riskTier ?? 0;
  const tier = TIERS[tierId];
  const frozenFor = cell ? Math.max(0, cell.freezeUntil - nowSec) : 0;
  const activePolicies = cell ? cell.policyCount - cell.nextSettleIndex : 0;
  const mult = cell?.multiplier ?? tier.mult;
  const omoriLeft = cell && nowSec > 0 ? Math.max(0, cell.aftershockUntil - nowSec) : 0;
  const citizen = state?.identity.citizens.find((c) => c.id === citizenId);
  const capMon = Number(state?.identity.capMon ?? 0);
  const idExposure = Number(citizen?.exposureMon ?? 0);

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
          push({ step: TITLES[key], status: "ERROR", detail: j.error });
          setLast({ key, ok: false, j, error: j.error });
        } else {
          setDone((d) => ({ ...d, [key]: true }));
          setLast({ key, ok: true, j });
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
        push({ step: TITLES[key], status: "ERROR", detail: String(e) });
        setLast({ key, ok: false, j: {}, error: String(e) });
      } finally {
        setBusy(null);
        refresh();
      }
    },
    [selected, mmi, citizenId, refresh],
  );

  const disabled = !!busy || !state;

  return (
    <div className="grid gap-5 lg:grid-cols-[58fr_42fr]">
      {/* Map */}
      <section className="relative h-[460px] overflow-hidden rounded-2xl border border-white/10 bg-[#0e131b]/90 lg:h-[calc(100vh-160px)] lg:max-h-[860px] lg:min-h-[600px]">
        <KayseriMap selected={selected} onSelect={setSelected} cells={state?.cells} nowSec={nowSec} />

        <div className="pointer-events-none absolute right-3 top-3 z-[1000] flex items-center gap-3 rounded-full border border-white/10 bg-[#07090d]/80 px-3 py-1.5 text-xs text-white/80 backdrop-blur">
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-amber" />Aktif</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-quake" />Kilitli</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full border border-cyan" />Boş</span>
        </div>

        <div className="absolute bottom-3 left-3 z-[1000] flex flex-wrap items-center gap-1.5 rounded-xl border border-white/10 bg-[#07090d]/80 px-2.5 py-1.5 text-xs backdrop-blur">
          <span className="text-muted">Risk kademesi (zincirden)</span>
          {TIER_REFERENCE.map((r) => {
            const tid = state?.cells[r.h3]?.riskTier ?? 0;
            return (
              <Badge key={r.h3} tone={TIER_TONE[tid]}>
                {r.name} {TIERS[tid].mult}x
              </Badge>
            );
          })}
        </div>
      </section>

      {/* Control panel */}
      <div className="flex min-w-0 flex-col gap-4">
        <section className="rounded-2xl border border-white/10 bg-[#0e131b]/90 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[15px] font-semibold">{selected}</span>
            <Badge tone={TIER_TONE[tierId]}>
              {SHORT_TIER[tierId]} · {mult}x
            </Badge>
            {frozenFor > 0 ? (
              <Badge tone="quake">
                <Lock className="h-3 w-3" /> Kilitli · {frozenFor >= 120 ? `${Math.ceil(frozenFor / 60)} dk` : `${frozenFor} sn`}
              </Badge>
            ) : (
              <Badge tone="ok">Satışa açık</Badge>
            )}
            <Badge>{state ? activePolicies : "…"} poliçe</Badge>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
              {DEMO_CITIZENS.map((c) => {
                const [who, where] = c.label.split(" · ");
                return (
                  <button
                    key={c.id}
                    onClick={() => setCitizenId(c.id)}
                    title={`${c.label} · ${c.id} (kurgusal demo kimliği)`}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      citizenId === c.id ? "bg-white/10 text-white" : "text-muted hover:text-white"
                    }`}
                  >
                    {who.replace("Vatandaş ", "")} · {where}
                  </button>
                );
              })}
            </div>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-ok/30 bg-ok/10 px-2.5 py-0.5 text-xs text-ok"
              title={`identityHash = keccak256(TCKN ‖ salt) = ${citizen?.identityHash ?? ""}`}
            >
              <BadgeCheck className="h-3.5 w-3.5" /> KYC doğrulandı
              <span className="font-mono text-white/80">{citizen ? short(citizen.identityHash, 4) : "…"}</span>
            </span>
          </div>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#0e131b]/90 p-4">
          <div className="grid grid-cols-2 gap-2.5">
            {STEPS.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.key}
                  disabled={disabled}
                  onClick={() => run(s.key)}
                  className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-left transition hover:border-white/25 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] ${s.accent}`}>
                    {busy === s.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="text-muted">{s.n}</span> {s.title}
                      {done[s.key] && <CheckCircle2 className="h-3.5 w-3.5 text-ok" />}
                    </span>
                    <span className="block truncate text-xs text-muted">{s.sub}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Oracle şiddeti</span>
            <div className="flex items-center gap-2">
              <div className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
                {[6, 7, 8].map((m) => (
                  <button
                    key={m}
                    onClick={() => setMmi(m)}
                    className={`rounded-md px-2.5 py-1 font-mono font-semibold transition ${
                      mmi === m ? "bg-white/10 text-white" : "hover:text-white"
                    }`}
                  >
                    MMI {["VI", "VII", "VIII"][m - 6]}
                  </button>
                ))}
              </div>
              <span className="text-white/80">ödeme %{mmi >= 7 ? 100 : 50}</span>
            </div>
          </div>
        </section>

        <ResultCard last={last} busy={busy} />

        <section className="divide-y divide-white/[0.06] rounded-2xl border border-white/10 bg-[#0e131b]/90">
          <MechRow
            icon={<Gauge className="h-4 w-4" />}
            name="Solvency Guard"
            value={state ? pct(state.solvency.utilizationBps) : "…"}
            bar={(state?.solvency.utilizationBps ?? 0) / 8500}
            barTone={state?.solvency.guardActive ? "bg-quake" : "bg-ok"}
            badge={state && (state.solvency.guardActive ? <Badge tone="quake">satış durdu</Badge> : <Badge tone="ok">eşik %85</Badge>)}
            hint="Maruziyet / serbest bakiye. %85 aşılırsa yeni satış durur; likidite eklemek açık kalır."
          />
          <MechRow
            icon={<Activity className="h-4 w-4" />}
            name="Omori Artçı"
            value={`${mult}x`}
            badge={omoriLeft > 0 ? <Badge tone="amber">2x · {hrs(omoriLeft)}</Badge> : <Badge>pasif</Badge>}
            hint={`Sarsıntı raporundan sonra kilit + ${Math.round((state?.aftershockWindowSec ?? 259200) / 3600)} sa boyunca yeni poliçeler sabit 2x teminat alır.`}
          />
          <MechRow
            icon={<Users className="h-4 w-4" />}
            name="Sybil Limiti"
            value={state ? `${idExposure.toFixed(2)} / ${capMon.toFixed(2)}` : "…"}
            unit="MON"
            bar={capMon ? idExposure / capMon : 0}
            barTone="bg-violet"
            badge={
              <button
                disabled={disabled}
                onClick={() => run("sybil")}
                title="Aynı kimlik, ikinci cüzdan, tavan üstü teminat → zincirde REVERT"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-violet/40 bg-violet/10 px-2.5 py-0.5 text-xs font-medium text-violet transition hover:bg-violet/20 disabled:opacity-45"
              >
                {busy === "sybil" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Users className="h-3 w-3" />} Sybil dene
              </button>
            }
            hint="Bu kimliğin tüm cüzdanlardaki aktif teminatı / kimlik tavanı."
          />
        </section>

        <Disclosure
          title={`İşlem Geçmişi${log.length ? ` (${log.length})` : ""}`}
          right={state && <span className="text-xs text-muted">{state.audit.receipts} denetim makbuzu</span>}
        >
          {log.length === 0 && <p className="text-sm text-muted">Henüz işlem yok. 1. adımla başlayın.</p>}
          <ul className="flex max-h-[300px] flex-col divide-y divide-white/[0.06] overflow-auto pr-1">
            {log.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-xs">
                {e.status === "CONFIRMED" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-ok" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-quake" />
                )}
                <span className="font-mono text-white/90">{e.step}</span>
                {e.tx && (
                  <>
                    <span className="text-white">{fmt(e.tx.latencyMs)} ms</span>
                    <span className="text-muted">gas {fmt(e.tx.gasUsed)}</span>
                    <Ext href={e.tx.explorerUrl}>{short(e.tx.hash, 4)}</Ext>
                  </>
                )}
                <span className="ml-auto text-muted">{e.at}</span>
                {e.detail && <span className="w-full truncate font-mono text-quake">{e.detail}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            Süre: sunucudan imzalı işlemin yayınından makbuza kadar (eth_sendRawTransactionSync, internet dahil). Kayseri olayı
            simülasyondur ve demo oracle anahtarlarıyla imzalanır. Poliçe sahibi sunucunun demo cüzdanıdır. identityHash, seçilen
            kurgusal demo kimliğinden sunucuda üretilir.
          </p>
        </Disclosure>
      </div>
    </div>
  );
}

function MechRow({
  icon,
  name,
  value,
  unit,
  badge,
  hint,
  bar,
  barTone = "bg-ok",
}: {
  icon: ReactNode;
  name: string;
  value: string;
  unit?: string;
  badge?: ReactNode;
  hint: string;
  bar?: number;
  barTone?: string;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5" title={hint}>
      <span className="text-muted">{icon}</span>
      <span className="w-28 shrink-0 text-sm text-white/80">{name}</span>
      <span className="whitespace-nowrap font-mono text-sm font-semibold">
        {value}
        {unit && <span className="ml-1 text-xs font-normal text-muted">{unit}</span>}
      </span>
      {bar !== undefined ? (
        <span className="hidden h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-white/[0.06] sm:block">
          <span className={`block h-full ${barTone}`} style={{ width: `${Math.min(100, Math.max(0, bar * 100))}%` }} />
        </span>
      ) : (
        <span className="flex-1" />
      )}
      <span className="shrink-0">{badge}</span>
    </div>
  );
}

function ResultCard({ last, busy }: { last: Last | null; busy: StepKey | null }) {
  if (busy) {
    return (
      <section className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0e131b]/90 px-5 py-5 text-sm text-white/80">
        <Loader2 className="h-5 w-5 animate-spin text-cyan" /> {TITLES[busy]} · Monad Testnet&apos;e gönderiliyor…
      </section>
    );
  }
  if (!last) {
    return (
      <section className="rounded-2xl border border-dashed border-white/10 px-5 py-5 text-sm text-muted">
        Son işlemin sonucu burada görünür: süre, durum ve MonadVision bağlantısı.
      </section>
    );
  }
  if (!last.ok) {
    return (
      <section className="rounded-2xl border border-quake/30 bg-quake/[0.06] px-5 py-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-quake">
          <AlertTriangle className="h-4 w-4" /> {TITLES[last.key]} · HATA
        </div>
        <p className="mt-1 text-sm text-white/80">{last.error}</p>
      </section>
    );
  }

  const j = last.j as {
    tx?: TxResult;
    settle?: TxResult;
    report?: TxResult;
    paidPolicies?: number;
    paidTotalMon?: string;
    reportToPayoutMs?: number;
    payoutMon?: string;
    multiplier?: number;
  };
  const tx = (last.key === "shaking" ? j.settle : j.tx) ?? j.report;
  if (!tx) return null;
  const reverted = tx.status === "reverted";
  const reason = tx.revertReason?.split("(")[0] ?? "";
  const ms = last.key === "shaking" && j.reportToPayoutMs ? j.reportToPayoutMs : tx.latencyMs;
  const extra =
    last.key === "shaking"
      ? `${j.paidPolicies ?? 0} poliçe · ${Number(j.paidTotalMon ?? 0).toFixed(3)} MON ödendi · rapordan ödemeye`
      : last.key === "buy" && j.payoutMon
        ? `teminat ${j.payoutMon} MON · ${j.multiplier}x`
        : last.key === "pwave"
          ? "hücre yeni alımlara kapandı"
          : reverted
            ? "zincirde reddedildi · prim alınmadı"
            : "";

  return (
    <section
      className={`rounded-2xl border px-5 py-4 ${reverted ? "border-quake/35 bg-quake/[0.07]" : "border-ok/25 bg-ok/[0.05]"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-muted">Son işlem · {TITLES[last.key]}</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-4xl font-semibold tracking-tight">{fmt(ms)}</span>
            <span className="text-sm text-muted">ms</span>
          </div>
          {extra && <div className="mt-0.5 truncate text-xs text-white/70">{extra}</div>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          {reverted ? (
            <span className="rounded-full bg-quake px-3 py-1 text-xs font-bold tracking-wide text-white shadow-[0_0_24px_rgb(255_77_79/0.45)]">
              REVERT · {reason}
            </span>
          ) : (
            <span className="rounded-full bg-ok/15 px-3 py-1 text-xs font-bold tracking-wide text-ok">ONAYLANDI</span>
          )}
          <Ext href={tx.explorerUrl} className="text-xs">
            MonadVision
          </Ext>
        </div>
      </div>
      <div className="mt-2 flex gap-4 font-mono text-[11px] text-muted">
        <span>blok #{tx.blockNumber}</span>
        <span>gas {fmt(tx.gasUsed)}</span>
        <span>{short(tx.hash, 5)}</span>
      </div>
    </section>
  );
}
