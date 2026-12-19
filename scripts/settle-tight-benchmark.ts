// Settle benchmark with TIGHT gas limits: ArtciPool (MIP-8 packed) vs ArtciNaiveBenchmark.
//
// Why: Monad bills the declared gas limit and reports receipt gasUsed = limit. For settleCellBatch
// the node's eth_estimateGas grows with the MON paid out (see probe-settle-gas.ts), so
// "estimate × 1.05" limits do not show the execution cost of settle.
//
// Method, per settle:
//   1. Binary-search the lowest gas limit at which eth_call of the settle succeeds and settles every
//      policy (against the live testnet state, 1% precision) = "minimum execution gas".
//   2. Broadcast the real tx with limit = minimum × 1.03 ("tight limit"); the receipt bills this.
//   3. Verify on-chain that every payout was PUSHED (ArtciPool: PolicyPaid events, no
//      PolicyFallbackPending; Naive: pendingClaims[holder] unchanged), so no work was skipped.
// The node's eth_estimateGas is recorded next to it for comparison.
//
// Workload: fresh real USGS cells from feb6-shakemap.json (3 × MMI ≥ VII, 1 × MMI VI), POLICIES
// policies per cell in both contracts, same holder / premium / order. Output:
// web/public/data/settle-tight-results.json
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import {
  createPublicClient,
  decodeFunctionData,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  formatEther,
  http,
  keccak256,
  parseAbiParameters,
  parseEther,
  parseEventLogs,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { monadTestnet } from "viem/chains";
import { ArtciPoolV1Abi as ArtciPoolAbi } from "./abi/ArtciPoolV1.js"; // v1 pool (benchmark baseline)
import { ArtciNaiveBenchmarkAbi } from "./abi/ArtciNaiveBenchmark.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
config({ path: join(ROOT, ".env"), quiet: true });
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`missing ${k} in .env`);
  return v;
};
const RPC = need("MONAD_RPC_URL");
const POLICIES = Number(process.env.TIGHT_POLICIES_PER_CELL ?? 10);
const PREMIUM = parseEther("0.001");
const TIGHT_BPS = 10_300n;

const dep = JSON.parse(readFileSync(join(ROOT, "contracts", "deployments", "10143.json"), "utf8"));
const POOL = dep.ArtciPool as Hex;
const NAIVE = dep.ArtciNaiveBenchmark as Hex;
const shakemap = JSON.parse(readFileSync(join(ROOT, "web", "public", "data", "feb6-shakemap.json"), "utf8"));

const deployer = privateKeyToAccount(need("DEPLOYER_PRIVATE_KEY") as Hex);
const oracles = [1, 2].map((i) => privateKeyToAccount(need(`ORACLE_${i}_PRIVATE_KEY`) as Hex));
const pub = createPublicClient({ chain: monadTestnet, transport: http(RPC, { retryCount: 8, retryDelay: 600 }) });
// For the binary search: no transport retries, so an RPC error (HTTP 429) is never mistaken for
// "not enough gas"; it is retried explicitly below instead.
const raw = createPublicClient({ chain: monadTestnet, transport: http(RPC, { retryCount: 0 }) });
// Resume after an interrupted run: RESUME_REPORT_TX = hash of the run's reportShaking tx.
const RESUME = process.env.RESUME_REPORT_TX as Hex | undefined;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let nonce = 0;
let fees: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint };

type Tx = { label: string; hash: Hex; status: string; block: string; gasLimit: number; latencyMs: number };
const txs: Tx[] = [];

async function send(label: string, to: Hex, data: Hex, value: bigint, gas: bigint) {
  const signed = await deployer.signTransaction({
    type: "eip1559",
    chainId: 10143,
    to,
    data,
    value,
    gas,
    nonce: nonce++,
    maxFeePerGas: fees.maxFeePerGas,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
  });
  const t0 = performance.now();
  let receipt: TransactionReceipt;
  try {
    receipt = await pub.sendRawTransactionSync({ serializedTransaction: signed, timeout: 15_000 });
  } catch {
    receipt = await pub.waitForTransactionReceipt({ hash: keccak256(signed), pollingInterval: 100 });
  }
  const rec: Tx = {
    label,
    hash: receipt.transactionHash,
    status: receipt.status,
    block: receipt.blockNumber.toString(),
    gasLimit: Number(gas),
    latencyMs: Math.round(performance.now() - t0),
  };
  txs.push(rec);
  console.log(`  ${rec.status === "success" ? "✓" : "✗"} ${label.padEnd(46)} limit ${String(rec.gasLimit).padStart(9)}  ${rec.hash}`);
  await sleep(350);
  return receipt;
}

async function estimate(to: Hex, data: Hex, value = 0n) {
  const e = await pub.estimateGas({ account: deployer, to, data, value });
  await sleep(350);
  return e;
}

/** Lowest gas limit at which eth_call succeeds AND settles `expected` policies (1% precision). */
async function minGas(to: Hex, data: Hex, abi: typeof ArtciPoolAbi | typeof ArtciNaiveBenchmarkAbi, expected: bigint, hi: bigint) {
  const ok = async (gas: bigint): Promise<boolean> => {
    for (let attempt = 0; ; attempt++) {
      try {
        const { data: out } = await raw.call({ account: deployer, to, data, gas });
        const settled = decodeFunctionResult({ abi, functionName: "settleCellBatch", data: out! }) as bigint;
        return settled === expected;
      } catch (e) {
        const http = (e as { walk?: (f: (x: unknown) => boolean) => unknown }).walk?.(
          (x) => (x as { name?: string })?.name === "HttpRequestError",
        );
        if (!http) return false; // execution failed (out of gas / revert) at this limit
        if (attempt >= 20) throw e;
        await sleep(1500); // rate-limited: wait and retry the same gas limit
      } finally {
        await sleep(400);
      }
    }
  };
  if (!(await ok(hi))) throw new Error(`settle fails even at ${hi}`);
  let lo = 21_000n;
  while (hi - lo > hi / 100n) {
    const mid = (lo + hi) / 2n;
    if (await ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

async function fresh(cellId: bigint, now: bigint) {
  const [st, a, b] = (await pub.multicall({
    allowFailure: false,
    contracts: [
      { address: POOL, abi: ArtciPoolAbi, functionName: "cellStates", args: [cellId] },
      { address: POOL, abi: ArtciPoolAbi, functionName: "getCellPoliciesCount", args: [cellId] },
      { address: NAIVE, abi: ArtciNaiveBenchmarkAbi, functionName: "getCellPoliciesCount", args: [cellId] },
    ],
  })) as [readonly [bigint, number, number, bigint, number], bigint, bigint];
  await sleep(300);
  return st[0] <= now && a === 0n && b === 0n && st[4] === 0;
}

async function main() {
  nonce = await pub.getTransactionCount({ address: deployer.address, blockTag: "pending" });
  fees = await pub.estimateFeesPerGas();
  const balanceBefore = await pub.getBalance({ address: deployer.address });
  const now = (await pub.getBlock()).timestamp;

  type Cell = { h3: string; cellId: string; mmi: number; mmiClass: number };
  const all: Cell[] = shakemap.cells;
  const picked: Cell[] = [];
  let eventId: bigint;
  if (RESUME) {
    const t = await pub.getTransaction({ hash: RESUME });
    const d = decodeFunctionData({ abi: ArtciPoolAbi, data: t.input });
    if (d.functionName !== "reportShaking") throw new Error("RESUME_REPORT_TX is not a reportShaking tx");
    const [ev, cellIds] = d.args as readonly [bigint, readonly bigint[], readonly number[], readonly Hex[]];
    eventId = ev;
    for (const id of cellIds) picked.push(all.find((c) => BigInt(c.cellId) === id)!);
    // Earlier txs of the interrupted run, taken from its log (labels, limits, hashes).
    const prev = readFileSync(join(ROOT, "data", "settle-tight-run.part1.log"), "utf8");
    for (const m of prev.matchAll(/^\s+([✓✗]) (.+?)\s+limit\s+(\d+)\s+(0x[0-9a-f]{64})$/gm)) {
      txs.push({ label: m[2], hash: m[4] as Hex, status: m[1] === "✓" ? "success" : "reverted", block: "", gasLimit: Number(m[3]), latencyMs: 0 });
    }
    console.log(`resuming event ${eventId}, ${txs.length} earlier txs from part 1`);
  } else {
  // Skip the strongest cells (used by earlier runs) by walking the list from the end.
  for (const want of [7, 7, 7, 6]) {
    for (const c of [...all].reverse()) {
      if (picked.some((p) => p.h3 === c.h3)) continue;
      if ((want === 7 ? c.mmiClass >= 7 : c.mmiClass === 6) && (await fresh(BigInt(c.cellId), now))) {
        picked.push(c);
        break;
      }
    }
  }
  if (picked.length !== 4) throw new Error("not enough fresh cells");
  console.log("cells:", picked.map((c) => `${c.h3} MMI ${c.mmi} (${c.mmiClass})`).join(", "));

  console.log(`\n[1/3] buying ${POLICIES} × ${picked.length} policies in each contract`);
  let buyGas = { pool: 0n, naive: 0n };
  for (const c of picked) {
    const id = BigInt(c.cellId);
    const pd = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "buyPolicy", args: [id] });
    const nd = encodeFunctionData({ abi: ArtciNaiveBenchmarkAbi, functionName: "buyPolicy", args: [id] });
    if (!buyGas.pool) buyGas = { pool: ((await estimate(POOL, pd, PREMIUM)) * 105n) / 100n, naive: ((await estimate(NAIVE, nd, PREMIUM)) * 105n) / 100n };
    for (let i = 0; i < POLICIES; i++) {
      // Later buys in a cell write warm-ish slots; give a margin over the first estimate.
      await send(`ArtciPool.buyPolicy ${c.h3} #${i}`, POOL, pd, PREMIUM, (buyGas.pool * 12n) / 10n);
      await send(`Naive.buyPolicy ${c.h3} #${i}`, NAIVE, nd, PREMIUM, (buyGas.naive * 12n) / 10n);
    }
  }
  const failedBuys = txs.filter((t) => t.status !== "success");
  if (failedBuys.length) throw new Error(`${failedBuys.length} buys reverted`);

  console.log("\n[2/3] 2-of-3 oracle reportShaking");
  eventId = BigInt(Math.floor(Date.now() / 1000));
  const ids = picked.map((c) => BigInt(c.cellId));
  const mmis = picked.map((c) => c.mmiClass);
  const h = keccak256(
    encodeAbiParameters(parseAbiParameters("uint256, address, string, uint64, uint64[], uint8[]"), [10143n, POOL, "SHAKING", eventId, ids, mmis]),
  );
  const sigs = await Promise.all(oracles.map((o) => o.signMessage({ message: { raw: h } })));
  const sd = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "reportShaking", args: [eventId, ids, mmis, sigs] });
  await send("ArtciPool.reportShaking (4 cells)", POOL, sd, 0n, ((await estimate(POOL, sd)) * 105n) / 100n);
  await sleep(1500); // let the report land in "latest" for eth_call
  }

  console.log("\n[3/3] settle: binary-searched minimum → tight limit (×1.03) → verify pushes");
  type Side = { nodeEstimate: number; minExecutionGas: number; tightLimit: number; status: string };
  const rows: Array<{ h3: string; mmiClass: number; policies: number; artciPool: Side & { pushed: number; fallback: number; tx: Hex }; naiveMapping: Side & { pushedAll: boolean; tx: Hex } }> = [];
  for (const c of picked) {
    const id = BigInt(c.cellId);
    const n = BigInt(POLICIES);

    const pData = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "settleCellBatch", args: [eventId, id, 200n] });
    const pEst = await estimate(POOL, pData);
    const pMin = await minGas(POOL, pData, ArtciPoolAbi, n, pEst);
    const pLimit = (pMin * TIGHT_BPS) / 10_000n;
    const pRc = await send(`ArtciPool.settleCellBatch ${c.h3}`, POOL, pData, 0n, pLimit);
    const pLogs = parseEventLogs({ abi: ArtciPoolAbi, logs: pRc.logs });
    const pPushed = pLogs.filter((l) => l.eventName === "PolicyPaid").length;
    const pFallback = pLogs.filter((l) => l.eventName === "PolicyFallbackPending").length;

    const nData = encodeFunctionData({ abi: ArtciNaiveBenchmarkAbi, functionName: "settleCellBatch", args: [id, c.mmiClass, 200n] });
    const nEst = await estimate(NAIVE, nData);
    const nMin = await minGas(NAIVE, nData, ArtciNaiveBenchmarkAbi, n, nEst);
    const nLimit = (nMin * TIGHT_BPS) / 10_000n;
    const claimsBefore = (await pub.readContract({ address: NAIVE, abi: ArtciNaiveBenchmarkAbi, functionName: "pendingClaims", args: [deployer.address] })) as bigint;
    const nRc = await send(`Naive.settleCellBatch ${c.h3}`, NAIVE, nData, 0n, nLimit);
    const claimsAfter = (await pub.readContract({ address: NAIVE, abi: ArtciNaiveBenchmarkAbi, functionName: "pendingClaims", args: [deployer.address] })) as bigint;

    const row = {
      h3: c.h3,
      mmiClass: c.mmiClass,
      policies: POLICIES,
      artciPool: {
        nodeEstimate: Number(pEst),
        minExecutionGas: Number(pMin),
        tightLimit: Number(pLimit),
        status: pRc.status,
        pushed: pPushed,
        fallback: pFallback,
        tx: pRc.transactionHash,
      },
      naiveMapping: {
        nodeEstimate: Number(nEst),
        minExecutionGas: Number(nMin),
        tightLimit: Number(nLimit),
        status: nRc.status,
        pushedAll: claimsAfter === claimsBefore,
        tx: nRc.transactionHash,
      },
    };
    console.log(`    pool  est ${pEst}  min ${pMin}  pushed ${pPushed}/${POLICIES} fallback ${pFallback}`);
    console.log(`    naive est ${nEst}  min ${nMin}  pushedAll ${row.naiveMapping.pushedAll}`);
    rows.push(row);
  }

  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const totals = {
    artciPool: { nodeEstimate: sum((r) => r.artciPool.nodeEstimate), minExecutionGas: sum((r) => r.artciPool.minExecutionGas), tightLimit: sum((r) => r.artciPool.tightLimit) },
    naiveMapping: { nodeEstimate: sum((r) => r.naiveMapping.nodeEstimate), minExecutionGas: sum((r) => r.naiveMapping.minExecutionGas), tightLimit: sum((r) => r.naiveMapping.tightLimit) },
  };
  const pct = (naive: number, pool: number) => Math.round(((naive - pool) / naive) * 10_000) / 100;
  const allVerified = rows.every(
    (r) => r.artciPool.status === "success" && r.artciPool.pushed === POLICIES && r.artciPool.fallback === 0 && r.naiveMapping.status === "success" && r.naiveMapping.pushedAll,
  );
  const results = {
    generatedAt: new Date().toISOString(),
    network: { name: "Monad Testnet", chainId: 10143 },
    contracts: { ArtciPool: POOL, ArtciNaiveBenchmark: NAIVE },
    method:
      "minExecutionGas = lowest gas limit at which eth_call of settleCellBatch succeeds and settles every policy (binary search, 1% precision, live state). tightLimit = minExecutionGas × 1.03, broadcast for real; receipt gasUsed = tightLimit (Monad bills the limit). Every payout verified as pushed on-chain.",
    workload: { eventId: eventId.toString(), policiesPerCell: POLICIES, premiumMon: formatEther(PREMIUM), cells: rows.length },
    rows,
    totals,
    savingsPct: {
      minExecutionGas: pct(totals.naiveMapping.minExecutionGas, totals.artciPool.minExecutionGas),
      tightLimit: pct(totals.naiveMapping.tightLimit, totals.artciPool.tightLimit),
      nodeEstimate: pct(totals.naiveMapping.nodeEstimate, totals.artciPool.nodeEstimate),
    },
    estimateInflation: {
      artciPool: Math.round((totals.artciPool.nodeEstimate / totals.artciPool.minExecutionGas) * 100) / 100,
      naiveMapping: Math.round((totals.naiveMapping.nodeEstimate / totals.naiveMapping.minExecutionGas) * 100) / 100,
    },
    allPayoutsPushedAndVerified: allVerified,
    totalTx: txs.length,
    monSpent: formatEther(balanceBefore - (await pub.getBalance({ address: deployer.address }))),
    transactions: txs,
  };
  const out = join(ROOT, "web", "public", "data", "settle-tight-results.json");
  writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`\n→ ${out}`);
  console.log(JSON.stringify({ totals, savingsPct: results.savingsPct, estimateInflation: results.estimateInflation, allVerified, totalTx: txs.length, spent: results.monSpent }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
