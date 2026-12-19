import { encodeFunctionData, formatEther, parseEventLogs } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { POOL_ADDRESS } from "@/lib/config";
import {
  decodeRevert,
  getCtx,
  jsonError,
  newEventId,
  quorumSigs,
  sendTx,
  serialized,
  shakingDigest,
} from "@/lib/server/chain";
import { parseDemoCell, readJson } from "@/lib/server/validate";

/**
 * POST { cell: h3, mmi: 6..10 }
 * Scenario event (simulated Kayseri M6.2, demo oracle keys): reportShaking signed by oracle1 + oracle2,
 * then permissionless settleCellBatch for that cell. Both are real Monad Testnet transactions.
 */
// Two sequential txs + RPC retries stay well under this.
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = await readJson(req);
  const cell = parseDemoCell(body.cell);
  if (!cell) return jsonError("cell must be one of the Kayseri demo H3 cells");
  const mmi = Math.round(Number(body.mmi ?? 7));
  if (!(mmi >= 1 && mmi <= 12)) return jsonError("mmi must be 1..12");

  try {
    return await serialized(async () => {
      const eventId = newEventId();
      const sigs = await quorumSigs(shakingDigest(eventId, [cell.id], [mmi]), 0, 1);
      const reportData = encodeFunctionData({
        abi: ArtciPoolAbi,
        functionName: "reportShaking",
        args: [eventId, [cell.id], [mmi], sigs],
      });
      const t0 = performance.now();
      const report = await sendTx(`reportShaking ${cell.h3} MMI ${mmi}`, POOL_ADDRESS, reportData);
      if (mmi < 6) {
        return Response.json({ ok: true, eventId: eventId.toString(), report: report.result, settle: null, note: "MMI < VI: no payout" });
      }
      const settleData = encodeFunctionData({
        abi: ArtciPoolAbi,
        functionName: "settleCellBatch",
        args: [eventId, cell.id, 200n],
      });
      const settle = await sendTx(`settleCellBatch ${cell.h3}`, POOL_ADDRESS, settleData);
      const totalMs = Math.round(performance.now() - t0);

      const logs = parseEventLogs({ abi: ArtciPoolAbi, logs: settle.receipt.logs });
      const receipts = logs.flatMap((l) => (l.eventName === "PayoutAuditReceipt" ? [l.args] : []));
      const pending = logs.filter((l) => l.eventName === "PolicyFallbackPending");
      const batch = logs.find((l) => l.eventName === "BatchSettled");
      return Response.json({
        ok: true,
        eventId: eventId.toString(),
        scenario: "Simüle Kayseri M6.2 olayı — demo oracle anahtarlarıyla imzalı",
        mmi,
        payoutRate: mmi >= 7 ? 1 : 0.5,
        signers: ["oracle1", "oracle2"],
        report: report.result,
        settle: settle.result,
        paidPolicies: receipts.length,
        auditReceipts: receipts.map((r) => ({
          beneficiary: r.beneficiary,
          identityHash: r.identityHash,
          sponsor: r.sponsor,
          mmi: Number(r.mmi),
          amountMon: formatEther(r.amount),
        })),
        fallbackPending: pending.length,
        paidTotalMon: batch && batch.eventName === "BatchSettled" ? formatEther(batch.args.paidTotal) : "0",
        holder: getCtx().deployer.address,
        reportToPayoutMs: totalMs,
      });
    });
  } catch (e) {
    return jsonError(decodeRevert(e), 500);
  }
}
