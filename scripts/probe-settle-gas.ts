// Probe: Monad eth_estimateGas vs. real execution for settleCellBatch (one 0.05 MON payout).
// Buys one policy in a fresh Kayseri cell, reports MMI VII (2-of-3), prints the node estimate, then
// sends settle with a fixed 150k gas limit and prints which events fired (PolicyPaid = push succeeded).
import { config } from "dotenv";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
config({ path: join(dirname(fileURLToPath(import.meta.url)), "..", ".env"), quiet: true });
import { createPublicClient, http, encodeFunctionData, encodeAbiParameters, parseAbiParameters, keccak256, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { monadTestnet } from "viem/chains";
import { latLngToCell, gridDisk } from "h3-js";
import { ArtciPoolV1Abi as ArtciPoolAbi } from "./abi/ArtciPoolV1.js"; // v1 pool (benchmark baseline)
const POOL = process.env.NEXT_PUBLIC_ARTCI_POOL_ADDRESS as Hex;
const pub = createPublicClient({ chain: monadTestnet, transport: http(process.env.MONAD_RPC_URL, { retryCount: 6, retryDelay: 500 }) });
const dep = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as Hex);
const ora = [1, 2].map((i) => privateKeyToAccount(process.env[`ORACLE_${i}_PRIVATE_KEY`] as Hex));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let nonce = await pub.getTransactionCount({ address: dep.address, blockTag: "pending" });
const fees = await pub.estimateFeesPerGas();
async function send(data: Hex, value = 0n) {
  const est = await pub.estimateGas({ account: dep, to: POOL, data, value });
  const tx = await dep.signTransaction({ type: "eip1559", chainId: 10143, to: POOL, data, value, gas: (est * 105n) / 100n, nonce: nonce++, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas });
  const r = await pub.sendRawTransactionSync({ serializedTransaction: tx });
  await sleep(700);
  return { est, status: r.status, hash: r.transactionHash };
}
import { parseEventLogs } from "viem";
async function sendFixed(data: Hex, gas: bigint) {
  const tx = await dep.signTransaction({ type: "eip1559", chainId: 10143, to: POOL, data, value: 0n, gas, nonce: nonce++, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas });
  const r = await pub.sendRawTransactionSync({ serializedTransaction: tx });
  const logs = parseEventLogs({ abi: ArtciPoolAbi, logs: r.logs });
  return { status: r.status, gasUsed: r.gasUsed, events: logs.map((l) => l.eventName), hash: r.transactionHash };
}
const C = BigInt("0x" + gridDisk(latLngToCell(38.7205, 35.4826, 5), 2).slice(-3)[0]);
console.log("cell", C.toString(16));
console.log("buy C 0.01", await send(encodeFunctionData({ abi: ArtciPoolAbi, functionName: "buyPolicy", args: [C] }), parseEther("0.01")));
const ev = BigInt(Date.now());
const h = keccak256(encodeAbiParameters(parseAbiParameters("uint256, address, string, uint64, uint64[], uint8[]"), [10143n, POOL, "SHAKING", ev, [C], [7]]));
const sigs = await Promise.all(ora.map((o) => o.signMessage({ message: { raw: h } })));
console.log("report", await send(encodeFunctionData({ abi: ArtciPoolAbi, functionName: "reportShaking", args: [ev, [C], [7], sigs] })));
const sC = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "settleCellBatch", args: [ev, C, 200n] });
console.log("node estimate:", await pub.estimateGas({ account: dep, to: POOL, data: sC }));
await sleep(700);
console.log("settle C with fixed 150k gas:", await sendFixed(sC, 150_000n));
