"use client";

import type { ReactNode } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { BENCHMARK_ADDRESS, POOL_ADDRESS, POOL_V1_ADDRESS, addressUrl, sourcifyUrl } from "@/lib/config";
import type { PoolState } from "@/lib/types";
import AuditLog from "./AuditLog";
import { Badge, Card, Ext, short } from "./ui";

const mon = (s: string | undefined, d = 3) => (s === undefined ? "…" : Number(s).toFixed(d));

// From contracts/reports/forge-test-gas-report.txt (forge test -vvv --gas-report, v2, local run).
const FORGE = { passed: 35, total: 35 };

const LIMITS = [
  "Testnet MON ve demo 2-of-3 oracle anahtarları; resmi AFAD / Kandilli / USGS imzası yok.",
  "Kontratlar denetlenmedi (audit yok).",
  "Baz riski: ödeme ölçülen MMI'ya göre, kişisel hasara göre değil.",
  "Sybil tavanı KYC kurumunun hash'ine güvenir; demo kimlikleri kurgusaldır.",
  "v2 uyum kaydı ödemeyi pahalılaştırır (+%34,7); sekme 2 ölçümleri v1'e aittir.",
];

const ROADMAP = [
  { t: "STK / belediye havuzları", d: "Şehir ve fon başına izole, izinsiz havuzlar." },
  { t: "Resmi oracle beslemesi", d: "AFAD, Kandilli ve USGS imzalı MMI akışı." },
  { t: "Stablecoin & reasürans", d: "USDC / TRYB teminat, LP payı ve çekim." },
  { t: "Yeni parametreler", d: "Sel, don ve kuraklık için aynı motor." },
];

export default function Reserve({ state }: { state: PoolState | null }) {
  const p = state?.pool;
  const s = state?.solvency;
  const util = s ? s.utilizationBps / 100 : 0;
  const fees = p ? Number(p.protocolFeesPendingMon) + Number(p.protocolFeesRealizedMon) : 0;
  const lp = p ? Number(p.lpYieldPendingMon) + Number(p.lpYieldRealizedMon) : 0;

  const trust: { k: string; v: ReactNode }[] = [
    { k: "Owner", v: <span className="font-semibold text-ok">NONE · immutable</span> },
    { k: "Admin withdraw", v: <span className="font-semibold text-ok">yok</span> },
    { k: "Oracle", v: "2-of-3 ECDSA çoğunluk" },
    { k: "Sourcify", v: <Ext href={sourcifyUrl(POOL_ADDRESS)}>exact_match</Ext> },
    { k: "Foundry", v: <span className="font-semibold">{FORGE.passed}/{FORGE.total} test geçti</span> },
    { k: "Sponsorlu alım", v: <code className="font-mono text-xs">buyPolicyFor</code> },
    { k: "Aile kurtarma", v: <code className="font-mono text-xs">claimByRecovery</code> },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 lg:grid-cols-3">
        <Card
          title="Kasa & Solvency"
          right={s && (s.guardActive ? <Badge tone="quake">guard aktif · satış durdu</Badge> : <Badge tone="ok">satış açık</Badge>)}
        >
          <div className="flex items-baseline gap-2">
            <span className="text-5xl font-semibold tracking-tight">{mon(p?.balanceMon, 2)}</span>
            <span className="text-base text-muted">MON</span>
          </div>
          <div className="mt-1 text-sm text-muted">canlı havuz bakiyesi</div>

          <div className="mt-5">
            <div className="mb-1.5 flex justify-between text-xs text-muted">
              <span>Kullanım (maruziyet / serbest bakiye)</span>
              <span className="text-white">%{util.toFixed(1)}</span>
            </div>
            <div className="relative h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={`h-full rounded-full ${s?.guardActive ? "bg-quake" : "bg-gradient-to-r from-ok/70 to-ok"}`}
                style={{ width: `${Math.min(100, util)}%` }}
              />
              <div className="absolute inset-y-0 left-[85%] w-px bg-amber" title="Solvency Guard eşiği %85" />
            </div>
            <div className="mt-1 text-right text-[11px] text-amber">%85 guard eşiği</div>
          </div>

          <dl className="mt-3 grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-4 text-sm">
            <div>
              <dt className="text-xs text-muted">LP likidite</dt>
              <dd className="mt-0.5 font-semibold">{mon(p?.liquidityMon, 2)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Aktif maruziyet</dt>
              <dd className="mt-0.5 font-semibold text-amber">{mon(p?.activeExposureMon)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Bekleyen pull</dt>
              <dd className="mt-0.5 font-semibold">{mon(p?.fallbackOwedMon)}</dd>
            </div>
          </dl>
        </Card>

        <Card title="Ekonomi Modeli">
          <div className="flex flex-col divide-y divide-white/[0.06]">
            {[
              { v: "%98", l: "LP prim getirisi", sub: `birikmiş ${lp.toFixed(4)} MON`, c: "text-ok" },
              { v: "%2", l: "Protokol geliri", sub: `birikmiş ${fees.toFixed(5)} MON · değişmez alıcı`, c: "text-cyan" },
              { v: "%0", l: "STK / belediye komisyonu", sub: "buyPolicyFor ile sponsorlu alım", c: "text-violet" },
            ].map((x) => (
              <div key={x.l} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                <span className={`w-24 shrink-0 text-4xl font-semibold tracking-tight ${x.c}`}>{x.v}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{x.l}</span>
                  <span className="block text-xs text-muted">{x.sub}</span>
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Güven & Doğrulama" right={<ShieldCheck className="h-4 w-4 text-ok" />}>
          <ul className="flex flex-col divide-y divide-white/[0.06] text-sm">
            {trust.map((t) => (
              <li key={t.k} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                <span className="flex items-center gap-2 text-white/75">
                  <Check className="h-3.5 w-3.5 text-ok" /> {t.k}
                </span>
                <span className="text-right">{t.v}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-white/[0.06] pt-3 text-xs text-muted">
            <span>
              v2 <Ext href={addressUrl(POOL_ADDRESS)}>{short(POOL_ADDRESS, 4)}</Ext>
            </span>
            <span>
              v1 <Ext href={addressUrl(POOL_V1_ADDRESS)}>{short(POOL_V1_ADDRESS, 4)}</Ext>
            </span>
            <span>
              naive <Ext href={addressUrl(BENCHMARK_ADDRESS)}>{short(BENCHMARK_ADDRESS, 4)}</Ext>
            </span>
          </div>
        </Card>
      </div>

      <AuditLog receiptCount={state?.audit.receipts} citizens={state?.identity.citizens} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Dürüst Sınırlar">
          <ul className="flex flex-col gap-2.5 text-sm text-white/85">
            {LIMITS.map((l) => (
              <li key={l} className="flex gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />
                <span>{l}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Yol Haritası">
          <ol className="grid gap-3 sm:grid-cols-2">
            {ROADMAP.map((r, i) => (
              <li key={r.t} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet/15 text-xs font-semibold text-violet">
                  {i + 1}
                </span>
                <span>
                  <span className="block text-sm font-medium">{r.t}</span>
                  <span className="block text-xs text-muted">{r.d}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}
