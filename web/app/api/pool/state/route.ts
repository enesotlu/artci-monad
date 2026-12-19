import { readFile } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";
import { formatEther, parseAbi } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { KAYSERI_CELLS, POOL_ADDRESS, TIER_REFERENCE, h3ToId } from "@/lib/config";
import { decodeRevert, getCtx, jsonError } from "@/lib/server/chain";

type CellTuple = readonly [bigint, number, number, bigint, number];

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
let tracked: string[] | null = null;

async function trackedCells(): Promise<string[]> {
  if (tracked) return tracked;
  const bench = JSON.parse(
    await readFile(path.join(process.cwd(), "public", "data", "benchmark-results.json"), "utf8"),
  ) as { workload: { cells: { h3: string }[]; frontRunCell: { h3: string } } };
  tracked = [
    ...new Set([
      ...KAYSERI_CELLS,
      ...bench.workload.cells.map((c) => c.h3),
      bench.workload.frontRunCell.h3,
      ...TIER_REFERENCE.map((t) => t.h3),
    ]),
  ];
  return tracked;
}

/** Live on-chain pool + cell state. */
export async function GET() {
  await connection(); // always dynamic: live chain data
  if (cached && Date.now() - cached.at < 4_000) return Response.json(cached.body);
  try {
    const { pub, deployer } = getCtx();
    const cells = await trackedCells();
    const ids = cells.map(h3ToId);

    const contracts = [
        { address: POOL_ADDRESS, abi: ArtciPoolAbi, functionName: "getPoolStats" },
        { address: POOL_ADDRESS, abi: ArtciPoolAbi, functionName: "getPendingPremiums", args: [ids] },
        { address: MULTICALL3, abi: multicall3Abi, functionName: "getEthBalance", args: [deployer.address] },
        { address: MULTICALL3, abi: multicall3Abi, functionName: "getBlockNumber" },
        { address: MULTICALL3, abi: multicall3Abi, functionName: "getCurrentBlockTimestamp" },
        { address: MULTICALL3, abi: multicall3Abi, functionName: "getCurrentBlockGasLimit" },
        ...ids.map((id) => ({
          address: POOL_ADDRESS,
          abi: ArtciPoolAbi,
          functionName: "cellStates" as const,
          args: [id] as const,
        })),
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
    const states = res.slice(6) as CellTuple[];

    if (blockTimeMs === null) {
      const past = await pub.getBlock({ blockNumber: blockNumber - 1000n });
      blockTimeMs = Math.round(Number(blockTs - past.timestamp)); // (Δs × 1000 ms) / 1000 blocks
      sample = { n: blockNumber, ts: blockTs };
    } else if (sample && blockTs - sample.ts >= 60n && blockNumber > sample.n) {
      blockTimeMs = Math.round((Number(blockTs - sample.ts) * 1000) / Number(blockNumber - sample.n));
      sample = { n: blockNumber, ts: blockTs };
    }

    const cellMap = Object.fromEntries(
      cells.map((h3, i) => {
        const [freezeUntil, policyCount, nextSettleIndex, totalExposure, riskTier] = states[i];
        return [h3, { freezeUntil: Number(freezeUntil), policyCount, nextSettleIndex, exposureMon: formatEther(totalExposure), riskTier }];
      }),
    );
    const exposure = states.reduce((a, s) => a + s[3], 0n);
    const free = balance - fallbackOwed;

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
        coverageRatio: exposure === 0n ? null : Number((free * 10_000n) / exposure) / 10_000,
        protocolFeesRealizedMon: formatEther(protocolFees),
        lpYieldRealizedMon: formatEther(lpYield),
        protocolFeesPendingMon: formatEther(pendingFees),
        lpYieldPendingMon: formatEther(pendingLp),
        trackedCells: cells.length,
      },
      demoWallet: { address: deployer.address, balanceMon: formatEther(deployerBalance) },
      cells: cellMap,
    };
    cached = { at: Date.now(), body };
    return Response.json(body);
  } catch (e) {
    if (cached) return Response.json(cached.body); // serve last good state on RPC throttling
    return jsonError(decodeRevert(e), 500);
  }
}
