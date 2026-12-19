"use client";

import { useCallback, useEffect, useState } from "react";
import { FileJson, FileSpreadsheet, Loader2, RefreshCw } from "lucide-react";
import { CHAIN_ID, POOL_ADDRESS, txUrl } from "@/lib/config";
import type { AuditReceipt, CitizenState } from "@/lib/types";
import { Ext, short } from "./ui";

type AuditResponse = {
  ok: true;
  pool: string;
  summary: { receipts: number; totalPaidMon: string; entries: number };
  served: { fromEntry: number; entries: number };
  receipts: AuditReceipt[];
  generatedAt: string;
};

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const KIND_TR: Record<AuditReceipt["kind"], string> = {
  settle: "otomatik ödeme",
  claimFallback: "pull talep",
  claimByRecovery: "aile kurtarma",
};
const ZERO = "0x0000000000000000000000000000000000000000";

function download(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Tab 3 · State / MASAK audit ledger, built only from on-chain PayoutAuditReceipt events. */
export default function AuditLog({
  receiptCount,
  citizens,
}: {
  receiptCount: number | undefined;
  citizens?: CitizenState[];
}) {
  // District of a (fictional) demo KYC identity, matched by its on-chain hash; unknown hashes show "—".
  const district = (h: string) => citizens?.find((c) => c.identityHash.toLowerCase() === h.toLowerCase())?.label.split(" · ")[1];
  const [data, setData] = useState<AuditResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const j = await (await fetch("/api/audit", { cache: "no-store" })).json();
      if (j.ok) {
        setData(j);
        setErr(null);
      } else setErr(j.error);
    } catch (e) {
      setErr(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Reload when the on-chain receipt counter (from the 4 s pool poll) moves.
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, receiptCount]);

  const rows = data?.receipts ?? [];
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

  const exportJson = () =>
    download(
      `artci-denetim-raporu-${stamp}.json`,
      JSON.stringify(
        {
          report: "ARTÇI · Resmi Denetim Raporu (PayoutAuditReceipt)",
          network: { name: "Monad Testnet", chainId: CHAIN_ID },
          contract: POOL_ADDRESS,
          source: "PayoutAuditReceipt events + on-chain getAuditSummary / getAuditIndex",
          kvkk: "identityHash = keccak256(national id || KYC salt); raw identity is never on-chain",
          summary: data?.summary,
          generatedAt: new Date().toISOString(),
          receipts: rows.map((r) => ({ ...r, explorerUrl: txUrl(r.txHash) })),
        },
        null,
        2,
      ),
      "application/json",
    );

  const exportCsv = () => {
    const head = [
      "timestamp_utc",
      "event_id",
      "h3_cell",
      "kind",
      "beneficiary",
      "identity_hash",
      "sponsor",
      "mmi",
      "amount_mon",
      "block",
      "tx_hash",
      "explorer_url",
    ];
    const lines = rows.map((r) =>
      [
        new Date(r.timestamp * 1000).toISOString(),
        r.eventId,
        r.h3Cell,
        r.kind,
        r.beneficiary,
        r.identityHash,
        r.sponsor,
        r.mmi,
        r.amountMon,
        r.blockNumber,
        r.txHash,
        txUrl(r.txHash),
      ]
        .map(csvCell)
        .join(","),
    );
    // BOM so Excel (tr-TR) opens UTF-8 correctly.
    download(`artci-denetim-raporu-${stamp}.csv`, "\uFEFF" + [head.join(","), ...lines].join("\n"), "text/csv");
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-[#0e131b]/90">
      <header className="flex flex-wrap items-center justify-between gap-4 px-5 pb-4 pt-5">
        <div>
          <h3 className="text-lg font-semibold tracking-tight">Devlet / MASAK Şeffaf Denetim Defteri</h3>
          <p className="mt-0.5 text-sm text-muted">
            {data
              ? `${data.summary.receipts} ödeme makbuzu · toplam ${Number(data.summary.totalPaidMon).toFixed(3)} MON · kaynak: zincirdeki PayoutAuditReceipt olayları`
              : "zincirden okunuyor…"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={load}
            disabled={loading}
            className="rounded-lg border border-white/10 p-2 text-muted transition hover:text-white disabled:opacity-50"
            title="Yenile"
            aria-label="Yenile"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
          <button
            onClick={exportCsv}
            disabled={!data}
            className="flex items-center gap-2 rounded-lg bg-ok px-3.5 py-2 text-sm font-semibold text-[#06110b] transition hover:brightness-110 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" /> CSV İndir
          </button>
          <button
            onClick={exportJson}
            disabled={!data}
            className="flex items-center gap-2 rounded-lg border border-cyan/40 bg-cyan/10 px-3.5 py-2 text-sm font-semibold text-cyan transition hover:bg-cyan/20 disabled:opacity-50"
          >
            <FileJson className="h-4 w-4" /> JSON İndir
          </button>
        </div>
      </header>

      {err && <p className="px-5 pb-2 font-mono text-xs text-quake">{err}</p>}

      <div className="max-h-[440px] overflow-auto border-t border-white/10">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead lang="en" className="sticky top-0 bg-[#111722] text-xs text-muted">
            <tr>
              <th className="px-5 py-3 font-medium">Zaman</th>
              <th className="px-4 py-3 font-medium">Alıcı</th>
              <th className="px-4 py-3 font-medium">identityHash</th>
              <th className="px-4 py-3 font-medium">İlçe · hücre</th>
              <th className="px-4 py-3 font-medium">Sponsor</th>
              <th className="px-4 py-3 font-medium">MMI</th>
              <th className="px-4 py-3 text-right font-medium">Tutar</th>
              <th className="px-5 py-3 font-medium">MonadVision</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-5 py-10 text-center text-muted">
                  {data ? "Henüz ödeme yok. Canlı Kayseri sekmesinde 1 → 4 adımlarıyla ilk makbuzu üretin." : "Yükleniyor…"}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={`${r.txHash}-${r.beneficiary}-${r.identityHash}`} className="border-t border-white/[0.06] hover:bg-white/[0.02]">
                <td className="px-5 py-3.5">
                  <div className="text-white/90">{new Date(r.timestamp * 1000).toLocaleString("tr-TR")}</div>
                  <div className="text-xs text-muted">{KIND_TR[r.kind]}</div>
                </td>
                <td className="px-4 py-3.5 font-mono text-xs" title={r.beneficiary}>
                  {short(r.beneficiary, 4)}
                </td>
                <td className="px-4 py-3.5 font-mono text-xs text-violet" title={r.identityHash}>
                  {r.identityHash.slice(0, 10)}…{r.identityHash.slice(-4)}
                </td>
                <td className="px-4 py-3.5">
                  <div className="text-white/90">{district(r.identityHash) ?? "—"}</div>
                  <div className="font-mono text-xs text-muted">{r.h3Cell}</div>
                </td>
                <td className="px-4 py-3.5 font-mono text-xs" title={r.sponsor}>
                  {r.sponsor === ZERO ? <span className="font-sans text-muted">kendisi</span> : short(r.sponsor, 4)}
                </td>
                <td className="px-4 py-3.5">
                  <span className="rounded-md bg-quake/15 px-2 py-0.5 font-mono text-xs font-semibold text-quake">
                    {ROMAN[r.mmi] ?? r.mmi}
                  </span>
                </td>
                <td className="px-4 py-3.5 text-right font-semibold text-ok">{Number(r.amountMon).toFixed(4)} MON</td>
                <td className="px-5 py-3.5 font-mono text-xs">
                  <Ext href={txUrl(r.txHash)}>{short(r.txHash, 4)}</Ext>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-white/10 px-5 py-3 text-xs leading-relaxed text-muted">
        Kimlik yalnızca hash olarak görünür (KVKK); MASAK, KYC kurumundaki salt ile hash&apos;i yeniden üreterek alıcıyı doğrular.
        İlçe, kurgusal demo kimliğinin KYC kaydından gelir. Son {data?.served.entries ?? "…"} denetim kaydı gösterilir.
      </p>
    </section>
  );
}
