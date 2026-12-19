import { connection } from "next/server";
import { formatEther, getAbiItem } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { POOL_ADDRESS, idToH3 } from "@/lib/config";
import { decodeRevert, getCtx, jsonError } from "@/lib/server/chain";
import type { AuditReceipt } from "@/lib/types";

const RECEIPT = getAbiItem({ abi: ArtciPoolAbi, name: "PayoutAuditReceipt" });
const KINDS = ["settle", "claimFallback", "claimByRecovery"] as const;
const MAX_ENTRIES = 40; // newest audit-index entries served (each = one block of receipts)

// Logs and index entries are immutable once mined: cache them forever, the response for 10 s.
type AuditIndexEntry = { eventId: bigint; h3Cell: bigint; blockNumber: bigint; receipts: number; kind: number };
const byBlock = new Map<string, AuditReceipt[]>();
const indexSeen: AuditIndexEntry[] = [];
let cached: { at: number; body: unknown } | null = null;

export const maxDuration = 30;

/**
 * State / MASAK audit ledger. The contract keeps an on-chain index (getAuditIndex): one entry per
 * settle batch or claim, naming the block whose logs hold its PayoutAuditReceipt events. This route
 * reads the index, then fetches exactly those blocks' logs — no indexer, no wide eth_getLogs scans.
 */
export async function GET() {
  await connection();
  if (cached && Date.now() - cached.at < 10_000) return Response.json(cached.body);
  try {
    const { pub } = getCtx();
    // ONE eth_call per refresh: the summary plus only the index entries we have not seen yet
    // (the index is append-only, so earlier entries never change).
    const [summary, fresh] = (await pub.multicall({
      allowFailure: false,
      contracts: [
        { address: POOL_ADDRESS, abi: ArtciPoolAbi, functionName: "getAuditSummary" },
        {
          address: POOL_ADDRESS,
          abi: ArtciPoolAbi,
          functionName: "getAuditIndex",
          args: [BigInt(indexSeen.length), 200n],
        },
      ],
    })) as [readonly [bigint, bigint, bigint], readonly AuditIndexEntry[]];
    indexSeen.push(...fresh);
    const [receipts, totalPaid, entries] = summary;
    const from = Math.max(0, indexSeen.length - MAX_ENTRIES);
    const index = indexSeen.slice(from);

    const kindAt = new Map(index.map((e) => [`${e.blockNumber}:${e.h3Cell}:${e.eventId}`, KINDS[e.kind] ?? "settle"]));
    for (const bn of [...new Set(index.map((e) => e.blockNumber))]) {
      const key = bn.toString();
      if (byBlock.has(key)) continue;
      const logs = await pub.getLogs({ address: POOL_ADDRESS, event: RECEIPT, fromBlock: bn, toBlock: bn });
      byBlock.set(
        key,
        logs.map((l) => ({
          eventId: l.args.eventId!.toString(),
          h3Cell: idToH3(l.args.h3Cell!),
          beneficiary: l.args.beneficiary!,
          identityHash: l.args.identityHash!,
          sponsor: l.args.sponsor!,
          mmi: Number(l.args.mmi),
          amountMon: formatEther(l.args.amount!),
          timestamp: Number(l.args.timestamp),
          txHash: l.transactionHash,
          blockNumber: key,
          kind: kindAt.get(`${key}:${l.args.h3Cell}:${l.args.eventId}`) ?? "settle",
        })),
      );
    }
    const rows = index
      .map((e) => e.blockNumber.toString())
      .filter((v, k, a) => a.indexOf(v) === k)
      .flatMap((bn) => byBlock.get(bn) ?? [])
      .sort((a, b) => b.timestamp - a.timestamp || Number(b.blockNumber) - Number(a.blockNumber));

    const body = {
      ok: true,
      pool: POOL_ADDRESS,
      summary: { receipts: Number(receipts), totalPaidMon: formatEther(totalPaid), entries: Number(entries) },
      served: { fromEntry: from, entries: index.length },
      receipts: rows,
      generatedAt: new Date().toISOString(),
    };
    cached = { at: Date.now(), body };
    return Response.json(body);
  } catch (e) {
    if (cached) return Response.json(cached.body);
    return jsonError(decodeRevert(e), 500);
  }
}
