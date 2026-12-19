import { connection } from "next/server";
import { formatEther, parseAbi } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { DEMO_CITIZENS, KAYSERI_CELLS, POOL_ADDRESS, TIER_REFERENCE, h3ToId } from "@/lib/config";
import { decodeRevert, getCtx, jsonError } from "@/lib/server/chain";
import { identityHashFor } from "@/lib/server/identity";

type CellTuple = readonly [bigint, number, number, bigint, number, number];

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const multicall3Abi = parseAbi([
  "function getEthBalance(address) view returns (uint256)",
  "function getBlockNumber() view returns (uint256)",
  "function getCurrentBlockTimestamp() view returns (uint256)",
  "function getCurrentBlockGasLimit() view returns (uint256)",
]);

// The public Monad RPC is strictly rate-limited (HTTP 429): every read of this route is ONE eth_call
// (Multicall3), shared by all pollers for 4 s. Block time is measured once at start-up, then from
// (blockNumber, timestamp) samples taken ≥ 60 s apart.
let cached: { at: number; body: unknown } | null = null;
let blockTimeMs: number | null = null;
let sample: { n: bigint; ts: bigint } | null = null;

const CELLS = [...new Set([...KAYSERI_CELLS, ...TIER_REFERENCE.map((t) => t.h3)])];

export const maxDuration = 30;

/** Live on-chain state of ArtciPool v2: pool, solvency guard, audit summary, identities, cells. */
export async function GET() {
  await connection(); // always dynamic: live chain data
  if (cached && Date.now() - cached.at < 4_000) return Response.json(cached.body);
  try {
    const { pub, deployer } = getCtx();
    const ids = CELLS.map(h3ToId);
    const citizens = DEMO_CITIZENS.map((c) => ({ ...c, identityHash: identityHashFor(c.id) }));
    const pool = { address: POOL_ADDRESS, abi: ArtciPoolAbi } as const;

    const contracts = [
      { ...pool, functionName: "getPoolStats" },
      { ...pool, functionName: "getPendingPremiums", args: [ids] },
      { address: MULTICALL3, abi: multicall3Abi, functionName: "getEthBalance", args: [deployer.address] },
      { address: MULTICALL3, abi: multicall3Abi, functionName: "getBlockNumber" },
      { address: MULTICALL3, abi: multicall3Abi, functionName: "getCurrentBlockTimestamp" },
      { address: MULTICALL3, abi: multicall3Abi, functionName: "getCurrentBlockGasLimit" },
      { ...pool, functionName: "solvencyStatus" },
      { ...pool, functionName: "getAuditSummary" },
      { ...pool, functionName: "maxExposurePerIdentity" },
      { ...pool, functionName: "aftershockWindow" },
      ...citizens.map((c) => ({ ...pool, functionName: "identityLedger" as const, args: [c.identityHash] as const })),
      ...ids.map((id) => ({ ...pool, functionName: "cellStates" as const, args: [id] as const })),
      ...ids.map((id) => ({ ...pool, functionName: "multiplierForCell" as const, args: [id] as const })),
    ];
    const res = (await pub.multicall({
      allowFailure: false,
      multicallAddress: MULTICALL3,
      contracts: contracts as unknown as Parameters<typeof pub.multicall>[0]["contracts"],
    })) as unknown[];

    const [balance, liquidity, protocolFees, lpYield, fallbackOwed] = res[0] as readonly bigint[];
    const [pendingFees, pendingLp] = res[1] as readonly [bigint, bigint];
    const deployerBalance = res[2] as bigint;
    const blockNumber = res[3] as bigint;
    const blockTs = res[4] as bigint;
    const gasLimit = res[5] as bigint;
    const [exposure, available, utilBps, guardActive] = res[6] as readonly [bigint, bigint, bigint, boolean];
    const [receipts, auditedPaid, entries] = res[7] as readonly [bigint, bigint, bigint];
    const idCap = res[8] as bigint;
    const aftershockWindow = Number(res[9]);
    let i = 10;
    const ledgers = citizens.map(() => res[i++] as readonly [bigint, bigint]);
    const states = ids.map(() => res[i++] as CellTuple);
    const mults = ids.map(() => Number(res[i++] as bigint));

    if (blockTimeMs === null) {
      const past = await pub.getBlock({ blockNumber: blockNumber - 1000n });
      blockTimeMs = Math.round(Number(blockTs - past.timestamp)); // (Δs × 1000 ms) / 1000 blocks
      sample = { n: blockNumber, ts: blockTs };
    } else if (sample && blockTs - sample.ts >= 60n && blockNumber > sample.n) {
      blockTimeMs = Math.round((Number(blockTs - sample.ts) * 1000) / Number(blockNumber - sample.n));
      sample = { n: blockNumber, ts: blockTs };
    }

    const cellMap = Object.fromEntries(
      CELLS.map((h3, k) => {
        const [freezeUntil, policyCount, nextSettleIndex, totalExposure, riskTier, aftershockUntil] = states[k];
        return [
          h3,
          {
            freezeUntil: Number(freezeUntil),
            policyCount,
            nextSettleIndex,
            exposureMon: formatEther(totalExposure),
            riskTier,
            aftershockUntil,
            multiplier: mults[k],
          },
        ];
      }),
    );

    const body = {
      ok: true,
      blockNumber: blockNumber.toString(),
      blockTimestamp: Number(blockTs),
      blockGasLimit: Number(gasLimit),
      avgBlockTimeMs: blockTimeMs,
      pool: {
        address: POOL_ADDRESS,
        balanceMon: formatEther(balance),
        liquidityMon: formatEther(liquidity),
        fallbackOwedMon: formatEther(fallbackOwed),
        activeExposureMon: formatEther(exposure),
        coverageRatio: exposure === 0n ? null : Number((available * 10_000n) / exposure) / 10_000,
        protocolFeesRealizedMon: formatEther(protocolFees),
        lpYieldRealizedMon: formatEther(lpYield),
        protocolFeesPendingMon: formatEther(pendingFees),
        lpYieldPendingMon: formatEther(pendingLp),
        trackedCells: CELLS.length,
      },
      demoWallet: { address: deployer.address, balanceMon: formatEther(deployerBalance) },
      solvency: {
        exposureMon: formatEther(exposure),
        availableMon: formatEther(available),
        utilizationBps: utilBps > 1_000_000n ? 1_000_000 : Number(utilBps),
        guardActive,
        guardBps: 8_500,
      },
      audit: { receipts: Number(receipts), totalPaidMon: formatEther(auditedPaid), entries: Number(entries) },
      identity: {
        capMon: formatEther(idCap),
        citizens: citizens.map((c, k) => ({
          id: c.id,
          label: c.label,
          identityHash: c.identityHash,
          exposureMon: formatEther(ledgers[k][0]),
          totalPaidMon: formatEther(ledgers[k][1]),
        })),
      },
      aftershockWindowSec: aftershockWindow,
      cells: cellMap,
    };
    cached = { at: Date.now(), body };
    return Response.json(body);
  } catch (e) {
    if (cached) return Response.json(cached.body); // serve last good state on RPC throttling
    return jsonError(decodeRevert(e), 500);
  }
}
