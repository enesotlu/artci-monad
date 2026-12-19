"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileJson, FileSpreadsheet, Landmark, Loader2, RefreshCw } from "lucide-react";
import { CHAIN_ID, POOL_ADDRESS, txUrl } from "@/lib/config";
import type { AuditReceipt } from "@/lib/types";
import { Badge, Card, Ext, short } from "./ui";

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
export default function AuditLog({ receiptCount }: { receiptCount: number | undefined }) {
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
    <Card
      title="Devlet / MASAK Denetim Defteri (Audit Log)"
      right={
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="cyan">
            <Landmark className="h-3.5 w-3.5" /> {data ? `${data.summary.receipts} makbuz` : "…"} ·{" "}
            {data ? Number(data.summary.totalPaidMon).toFixed(3) : "…"} MON
          </Badge>
          <button
            onClick={load}
            disabled={loading}
            className="rounded-md border border-line p-1.5 text-muted hover:text-white disabled:opacity-50"
            title="Yenile"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          <Download className="h-4 w-4" /> Resmi Denetim Raporu İndir
        </span>
        <button
          onClick={exportCsv}
          disabled={!data}
          className="flex items-center gap-1.5 rounded-md border-2 border-ok/60 bg-ok/10 px-3 py-1.5 text-sm font-bold text-ok hover:bg-ok/20 disabled:opacity-50"
        >
          <FileSpreadsheet className="h-4 w-4" /> CSV
        </button>
        <button
          onClick={exportJson}
          disabled={!data}
          className="flex items-center gap-1.5 rounded-md border-2 border-cyan/60 bg-cyan/10 px-3 py-1.5 text-sm font-bold text-cyan hover:bg-cyan/20 disabled:opacity-50"
        >
          <FileJson className="h-4 w-4" /> JSON
        </button>
        <span className="text-xs text-muted">Kaynak: yalnızca zincirdeki PayoutAuditReceipt olayları; sunucu veri eklemez.</span>
      </div>

      {err && <p className="mb-2 font-mono text-xs text-quake">{err}</p>}

      <div className="max-h-[420px] overflow-auto rounded-lg border border-line">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead lang="en" className="sticky top-0 bg-panel-2 text-xs uppercase tracking-wider text-muted">
            <tr>
              <th className="px-3 py-2">Zaman</th>
              <th className="px-3 py-2">Alıcı</th>
              <th className="px-3 py-2">identityHash</th>
              <th className="px-3 py-2">Sponsor</th>
              <th className="px-3 py-2">MMI</th>
              <th className="px-3 py-2 text-right">Tutar</th>
              <th className="px-3 py-2">MonadVision tx</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  {data ? "Henüz ödeme yok. Canlı Kayseri sekmesinde adım 1 → 4 ile ilk denetim makbuzunu üretin." : "Yükleniyor…"}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={`${r.txHash}-${r.beneficiary}-${r.identityHash}`} className="border-t border-line">
                <td className="px-3 py-2 font-mono text-xs">
                  {new Date(r.timestamp * 1000).toLocaleString("tr-TR")}
                  <div className="text-[11px] text-muted">
                    {KIND_TR[r.kind]} · hücre {r.h3Cell}
                  </div>
                </td>
                <td className="px-3 py-2 font-mono text-xs" title={r.beneficiary}>
                  {short(r.beneficiary)}
                </td>
                <td className="px-3 py-2 font-mono text-xs" title={r.identityHash}>
                  {r.identityHash.slice(0, 10)}…{r.identityHash.slice(-6)}
                </td>
                <td className="px-3 py-2 font-mono text-xs" title={r.sponsor}>
                  {r.sponsor === ZERO ? <span className="text-muted">kendisi</span> : short(r.sponsor)}
                </td>
                <td className="px-3 py-2 font-mono font-bold">{ROMAN[r.mmi] ?? r.mmi}</td>
                <td className="px-3 py-2 text-right font-mono font-bold text-ok">{Number(r.amountMon).toFixed(4)} MON</td>
                <td className="px-3 py-2 font-mono text-xs">
                  <Ext href={txUrl(r.txHash)}>{short(r.txHash)}</Ext>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Her otomatik ödeme, pull talebi ve aile kurtarması bir PayoutAuditReceipt olayı yayar; kontrat ayrıca zincir üstünde bir denetim
        indeksi (getAuditIndex) tutar, bu tablo indeksin işaret ettiği blokların loglarından kurulur. Kimlik yalnızca hash olarak görünür
        (KVKK); MASAK, KYC kurumundaki salt ile hash&apos;i yeniden üreterek alıcıyı doğrular. Son {data?.served.entries ?? "…"} denetim
        kaydı gösterilir.
      </p>
    </Card>
  );
}
