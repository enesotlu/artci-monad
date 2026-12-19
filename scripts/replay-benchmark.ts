// Live Monad Testnet replay of the 6 February 2023 earthquakes + MIP-8 layout benchmark.
//
// Everything written to web/public/data/benchmark-results.json comes from real transactions:
// gasUsed / gas limit / block / tx hash from receipts, latency = wall-clock from broadcasting the
// signed tx to holding its receipt. Nothing is estimated or synthesised.
//
// Workload (identical for both contracts, interleaved tx by tx):
//   1. pick real USGS H3 cells (feb6-shakemap.json): CELLS_MMI7 cells with MMI ≥ VII + 1 cell with MMI VI
//   2. buy POLICIES_PER_CELL policies per cell in ArtciPool and in ArtciNaiveBenchmark
//   3. P-wave freeze on an extra cell (2-of-3 sigs) → front-run buy sent on-chain → REVERT (CellFrozen)
//   4. reportShaking with the real MMI classes (2-of-3 ECDSA sigs)
//   5. settle every cell in both contracts
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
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
const EXPLORER = process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://testnet.monadvision.com";
const CELLS_MMI7 = Number(process.env.REPLAY_CELLS_MMI7 ?? 3);
const POLICIES_PER_CELL = Number(process.env.REPLAY_POLICIES_PER_CELL ?? 10);
const PREMIUM = parseEther(process.env.REPLAY_PREMIUM_MON ?? "0.001");
const GAS_BUFFER_BPS = 10_500n; // gas limit = estimate × 1.05 (Monad bills the declared limit)

const deployment = JSON.parse(readFileSync(join(ROOT, "contracts", "deployments", "10143.json"), "utf8"));
const POOL = deployment.ArtciPool as Hex;
const NAIVE = deployment.ArtciNaiveBenchmark as Hex;
const shakemap = JSON.parse(readFileSync(join(ROOT, "web", "public", "data", "feb6-shakemap.json"), "utf8"));

const deployer = privateKeyToAccount(need("DEPLOYER_PRIVATE_KEY") as Hex);
const oracles = [1, 2, 3].map((i) => privateKeyToAccount(need(`ORACLE_${i}_PRIVATE_KEY`) as Hex));
const chain = { ...monadTestnet, rpcUrls: { default: { http: [RPC] } } };
const pub = createPublicClient({ chain, transport: http(RPC) });
const wallet = createWalletClient({ account: deployer, chain, transport: http(RPC) });

type TxRecord = {
  label: string;
  contract: "ArtciPool" | "ArtciNaiveBenchmark";
  hash: Hex;
  status: "success" | "reverted";
  blockNumber: string;
  gasUsed: number; // receipt gasUsed — on Monad this equals the declared (billed) gas limit
  gasLimit: number;
  gasEstimate: number | null; // eth_estimateGas from the Monad node right before sending
  latencyMs: number;
  sendMethod: "eth_sendRawTransactionSync" | "eth_sendRawTransaction+receipt";
  revertReason?: string;
};

let syncSupported = true;
let lastEstimate: bigint | null = null;
let nonce = 0;

async function send(
  label: string,
  contract: TxRecord["contract"],
  to: Hex,
  data: Hex,
  value = 0n,
  fixedGas?: bigint,
): Promise<{ rec: TxRecord; receipt: TransactionReceipt }> {
  const estimate = fixedGas ? null : await pub.estimateGas({ account: deployer, to, data, value });
  const gas = fixedGas ?? (estimate! * GAS_BUFFER_BPS) / 10_000n + 1n;
  lastEstimate = estimate;
  const fees = await pub.estimateFeesPerGas();
  const signed = await wallet.signTransaction({
    to,
    data,
    value,
    gas,
    nonce: nonce++,
    maxFeePerGas: fees.maxFeePerGas,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    chain,
  } as any);

  const hash = keccak256(signed);
  const t0 = performance.now();
  if (syncSupported) {
    try {
      const receipt = await (pub as any).sendRawTransactionSync({ serializedTransaction: signed, timeout: 10_000 });
      return finish(label, contract, receipt, gas, performance.now() - t0, "eth_sendRawTransactionSync");
    } catch (e: any) {
      // A reverted tx can surface as an error here; if the node has the tx, just read its receipt.
      const known = await pub.getTransaction({ hash }).catch(() => null);
      if (known) {
        const receipt = await pub.waitForTransactionReceipt({ hash, pollingInterval: 50 });
        return finish(label, contract, receipt, gas, performance.now() - t0, "eth_sendRawTransactionSync");
      }
      syncSupported = false;
      console.log(`  (eth_sendRawTransactionSync unavailable: ${String(e?.shortMessage ?? e?.message ?? e).slice(0, 90)} → falling back)`);
    }
  }
  const t1 = performance.now();
  try {
    await pub.sendRawTransaction({ serializedTransaction: signed });
  } catch (e: any) {
    // "already known" / "nonce too low" means the first attempt was accepted: fall through to the receipt.
    const known = await pub.getTransaction({ hash }).catch(() => null);
    if (!known) throw e;
  }
  const receipt = await pub.waitForTransactionReceipt({ hash, pollingInterval: 50 });
  return finish(label, contract, receipt, gas, performance.now() - t1, "eth_sendRawTransaction+receipt");
}

function finish(
  label: string,
  contract: TxRecord["contract"],
  receipt: TransactionReceipt,
  gas: bigint,
  latency: number,
  method: TxRecord["sendMethod"],
) {
  const rec: TxRecord = {
    label,
    contract,
    hash: receipt.transactionHash,
    status: receipt.status,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: Number(receipt.gasUsed),
    gasLimit: Number(gas),
    gasEstimate: lastEstimate === null ? null : Number(lastEstimate),
    latencyMs: Math.round(latency),
    sendMethod: method,
  };
  console.log(
    `  ${rec.status === "success" ? "✓" : "✗"} ${label.padEnd(44)} gas ${String(rec.gasUsed).padStart(9)}  ${String(rec.latencyMs).padStart(5)} ms  ${rec.hash}`,
  );
  return { rec, receipt };
}

function digest(kind: "SHAKING" | "PWAVE", eventId: bigint, cells: bigint[], tail: number[] | bigint): Hex {
  const enc =
    kind === "SHAKING"
      ? encodeAbiParameters(parseAbiParameters("uint256, address, string, uint64, uint64[], uint8[]"), [
          BigInt(chain.id),
          POOL,
          kind,
          eventId,
          cells,
          tail as number[],
        ])
      : encodeAbiParameters(parseAbiParameters("uint256, address, string, uint64, uint64[], uint64"), [
          BigInt(chain.id),
          POOL,
          kind,
          eventId,
          cells,
          tail as bigint,
        ]);
  return keccak256(enc);
}

const sign = (i: number, h: Hex) => oracles[i].signMessage({ message: { raw: h } });

const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {
    count: s.length,
    total: s.reduce((a, b) => a + b, 0),
    avg: Math.round(s.reduce((a, b) => a + b, 0) / s.length),
    min: s[0],
    p50: q(0.5),
    p95: q(0.95),
    max: s[s.length - 1],
  };
};

async function cellFree(cellId: bigint, now: bigint) {
  const [st, poolCount, naiveCount] = await Promise.all([
    pub.readContract({ address: POOL, abi: ArtciPoolAbi, functionName: "cellStates", args: [cellId] }),
    pub.readContract({ address: POOL, abi: ArtciPoolAbi, functionName: "getCellPoliciesCount", args: [cellId] }),
    pub.readContract({ address: NAIVE, abi: ArtciNaiveBenchmarkAbi, functionName: "getCellPoliciesCount", args: [cellId] }),
  ]);
  const [freezeUntil, , , , riskTier] = st as readonly [bigint, number, number, bigint, number];
  return freezeUntil <= now && poolCount === 0n && naiveCount === 0n && riskTier === 0;
}

async function main() {
  const startedAt = new Date().toISOString();
  const chainId = await pub.getChainId();
  if (chainId !== 10143) throw new Error(`wrong chain ${chainId}`);
  nonce = await pub.getTransactionCount({ address: deployer.address, blockTag: "pending" });
  const balanceBefore = await pub.getBalance({ address: deployer.address });
  const now = (await pub.getBlock()).timestamp;
  console.log(`ArtciPool ${POOL}\nNaive     ${NAIVE}\ndeployer  ${deployer.address}  ${formatEther(balanceBefore)} MON`);

  // 1. Select real cells (medium tier so both contracts use the same 5x cover; untouched before).
  type Cell = { h3: string; cellId: string; mmi: number; mmiClass: number; lat: number; lng: number };
  const all: Cell[] = shakemap.cells;
  const pick = async (pred: (c: Cell) => boolean, n: number, skip: Set<string>) => {
    const out: Cell[] = [];
    for (const c of all) {
      if (out.length >= n) break;
      if (!pred(c) || skip.has(c.h3)) continue;
      if (await cellFree(BigInt(c.cellId), now)) out.push(c);
    }
    if (out.length < n) throw new Error("not enough fresh cells");
    return out;
  };
  const used = new Set<string>();
  const strong = await pick((c) => c.mmiClass >= 7, CELLS_MMI7, used);
  strong.forEach((c) => used.add(c.h3));
  const moderate = await pick((c) => c.mmiClass === 6, 1, used);
  moderate.forEach((c) => used.add(c.h3));
  const [frontRunCell] = await pick((c) => c.mmiClass >= 7, 1, used);
  const cells = [...strong, ...moderate];
  console.log("cells:", cells.map((c) => `${c.h3} MMI ${c.mmi} (${c.mmiClass})`).join(", "));

  const eventId = BigInt(Math.floor(Date.now() / 1000)); // unique per replay run
  const txs: TxRecord[] = [];

  // 2. Interleaved buys.
  console.log(`\n[1/4] buying ${POLICIES_PER_CELL} policies × ${cells.length} cells in each contract`);
  for (const c of cells) {
    const id = BigInt(c.cellId);
    for (let i = 0; i < POLICIES_PER_CELL; i++) {
      const pd = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "buyPolicy", args: [id] });
      txs.push((await send(`ArtciPool.buyPolicy ${c.h3} #${i}`, "ArtciPool", POOL, pd, PREMIUM)).rec);
      const nd = encodeFunctionData({ abi: ArtciNaiveBenchmarkAbi, functionName: "buyPolicy", args: [id] });
      txs.push((await send(`Naive.buyPolicy ${c.h3} #${i}`, "ArtciNaiveBenchmark", NAIVE, nd, PREMIUM)).rec);
    }
  }

  // 3. P-wave freeze + on-chain front-run attempt.
  console.log("\n[2/4] P-wave freeze → seismic front-run attempt");
  const frId = BigInt(frontRunCell.cellId);
  const freezeDur = 120n;
  const ph = digest("PWAVE", eventId, [frId], freezeDur);
  const pwData = encodeFunctionData({
    abi: ArtciPoolAbi,
    functionName: "reportPWaveFreeze",
    args: [eventId, [frId], freezeDur, [await sign(1, ph), await sign(2, ph)]],
  });
  const pwave = (await send(`ArtciPool.reportPWaveFreeze ${frontRunCell.h3}`, "ArtciPool", POOL, pwData)).rec;
  const frData = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "buyPolicy", args: [frId] });
  let simulatedRevert = "";
  try {
    await pub.call({ account: deployer, to: POOL, data: frData, value: PREMIUM });
  } catch (e: any) {
    const raw = e?.walk?.((x: any) => typeof x?.data === "string")?.data ?? e?.data;
    try {
      const d = decodeErrorResult({ abi: ArtciPoolAbi, data: raw });
      simulatedRevert = `${d.errorName}(${d.args?.map(String).join(", ") ?? ""})`;
    } catch {
      simulatedRevert = String(e?.shortMessage ?? e).slice(0, 120);
    }
  }
  // Broadcast it anyway with a fixed gas limit so the revert is recorded on-chain.
  const fr = (await send(`front-run buyPolicy ${frontRunCell.h3}`, "ArtciPool", POOL, frData, PREMIUM, 80_000n)).rec;
  fr.revertReason = simulatedRevert;
  console.log(`  front-run status: ${fr.status}  reason: ${simulatedRevert}`);

  // 4. Oracle shaking report with the real USGS MMI classes.
  console.log("\n[3/4] 2-of-3 oracle reportShaking");
  const reportCells = [...cells, frontRunCell];
  const ids = reportCells.map((c) => BigInt(c.cellId));
  const mmis = reportCells.map((c) => c.mmiClass);
  const sh = digest("SHAKING", eventId, ids, mmis);
  const shData = encodeFunctionData({
    abi: ArtciPoolAbi,
    functionName: "reportShaking",
    args: [eventId, ids, mmis, [await sign(0, sh), await sign(1, sh)]],
  });
  const shaking = (await send(`ArtciPool.reportShaking (${ids.length} cells)`, "ArtciPool", POOL, shData)).rec;
  const tReport = performance.now();

  // 5. Settle.
  console.log("\n[4/4] settle");
  const payouts: Array<{ h3: string; mmiClass: number; paidPolicies: number; paidTotalMon: string; tx: Hex }> = [];
  for (const c of cells) {
    const id = BigInt(c.cellId);
    const sd = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "settleCellBatch", args: [eventId, id, 200n] });
    const { rec, receipt } = await send(`ArtciPool.settleCellBatch ${c.h3}`, "ArtciPool", POOL, sd);
    txs.push(rec);
    const logs = parseEventLogs({ abi: ArtciPoolAbi, logs: receipt.logs });
    const batch = logs.find((l) => l.eventName === "BatchSettled") as any;
    payouts.push({
      h3: c.h3,
      mmiClass: c.mmiClass,
      paidPolicies: logs.filter((l) => l.eventName === "PolicyPaid").length,
      paidTotalMon: formatEther(batch?.args.paidTotal ?? 0n),
      tx: rec.hash,
    });
    const nd = encodeFunctionData({
      abi: ArtciNaiveBenchmarkAbi,
      functionName: "settleCellBatch",
      args: [id, c.mmiClass, 200n],
    });
    txs.push((await send(`Naive.settleCellBatch ${c.h3}`, "ArtciNaiveBenchmark", NAIVE, nd)).rec);
  }
  const reportToLastPayoutMs = Math.round(performance.now() - tReport);

  // ── aggregate
  const sel = (contract: TxRecord["contract"], prefix: string) =>
    txs.filter((t) => t.contract === contract && t.label.includes(prefix) && t.status === "success");
  const summarize = (list: TxRecord[]) => ({
    gasEstimate: stats(list.map((t) => t.gasEstimate ?? 0)),
    gasBilled: stats(list.map((t) => t.gasUsed)),
    latencyMs: stats(list.map((t) => t.latencyMs)),
  });
  const pBuy = summarize(sel("ArtciPool", "buyPolicy"));
  const nBuy = summarize(sel("ArtciNaiveBenchmark", "buyPolicy"));
  const pSet = summarize(sel("ArtciPool", "settleCellBatch"));
  const nSet = summarize(sel("ArtciNaiveBenchmark", "settleCellBatch"));
  const pct = (naive: number, packed: number) => Math.round(((naive - packed) / naive) * 10_000) / 100;
  const allTx = [...txs, pwave, fr, shaking];
  const confirmed = allTx.filter((t) => t.status === "success");
  const balanceAfter = await pub.getBalance({ address: deployer.address });

  const results = {
    generatedAt: new Date().toISOString(),
    startedAt,
    network: { name: "Monad Testnet", chainId, rpc: RPC, explorer: EXPLORER },
    contracts: { ArtciPool: POOL, ArtciNaiveBenchmark: NAIVE },
    sendMethod: syncSupported ? "eth_sendRawTransactionSync" : "eth_sendRawTransaction + receipt polling (50 ms)",
    dataSource: shakemap.source.events.map((e: any) => `${e.id} M${e.magnitude} ${e.timeUtc}`),
    workload: {
      eventId: eventId.toString(),
      policiesPerCell: POLICIES_PER_CELL,
      premiumMon: formatEther(PREMIUM),
      holder: deployer.address,
      cells: cells.map((c) => ({ h3: c.h3, cellId: c.cellId, mmi: c.mmi, mmiClass: c.mmiClass, payoutRate: c.mmiClass >= 7 ? 1 : 0.5 })),
      frontRunCell: { h3: frontRunCell.h3, cellId: frontRunCell.cellId, mmiClass: frontRunCell.mmiClass },
    },
    benchmark: {
      artciPool: { buy: pBuy, settle: pSet },
      naiveMapping: { buy: nBuy, settle: nSet },
      savingsPct: {
        buy: pct(nBuy.gasBilled.total, pBuy.gasBilled.total),
        settle: pct(nSet.gasBilled.total, pSet.gasBilled.total),
        endToEnd: pct(nBuy.gasBilled.total + nSet.gasBilled.total, pBuy.gasBilled.total + pSet.gasBilled.total),
        endToEndByNodeEstimate: pct(
          nBuy.gasEstimate.total + nSet.gasEstimate.total,
          pBuy.gasEstimate.total + pSet.gasEstimate.total,
        ),
      },
    },
    seismicLock: {
      pwaveFreeze: pwave,
      frontRunAttempt: fr,
      blocksAfterFreeze: Number(BigInt(fr.blockNumber) - BigInt(pwave.blockNumber)),
    },
    oracle: { reportShaking: shaking, quorum: "2-of-3 EIP-191 ECDSA (oracle1 + oracle2)" },
    payouts,
    reportToLastPayoutMs,
    latencyAllConfirmedTxMs: stats(confirmed.map((t) => t.latencyMs)),
    blocksSpanned: Number(BigInt(confirmed.at(-1)!.blockNumber) - BigInt(confirmed[0].blockNumber)) + 1,
    totalTx: allTx.length,
    monSpent: formatEther(balanceBefore - balanceAfter),
    notes: [
      "All numbers are read from Monad Testnet receipts of this run; latency = wall-clock from broadcast to receipt measured from the script's machine (includes internet RTT to the public RPC).",
      "Monad charges the declared gas limit and its receipts report gasUsed = gas limit. The script declares eth_estimateGas × 1.05; gasBilled = receipt gasUsed, gasEstimate = the Monad node's own estimate (Monad gas schedule).",
      "Both contracts used the same holder wallet, premium, cells and interleaved order; ArtciNaiveBenchmark settles with the MMI passed in (no oracle check), which slightly favours the naive contract.",
      "The front-run tx was broadcast with a fixed 80k gas limit so its revert is recorded on-chain; the revert reason comes from eth_call against the same state.",
    ],
    transactions: allTx,
  };

  const out = join(ROOT, "web", "public", "data", "benchmark-results.json");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(results, null, 2));
  console.log(`\n→ ${out}`);
  console.log(JSON.stringify({ savingsPct: results.benchmark.savingsPct, reportToLastPayoutMs, latency: results.latencyAllConfirmedTxMs, spent: results.monSpent }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
