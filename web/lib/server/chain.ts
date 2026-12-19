import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  encodeAbiParameters,
  http,
  keccak256,
  parseAbiParameters,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { monadTestnet } from "viem/chains";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { POOL_ADDRESS, txUrl } from "@/lib/config";

export type TxResult = {
  label: string;
  hash: Hex;
  status: "success" | "reverted";
  blockNumber: string;
  gasUsed: number; // Monad receipt gasUsed (= declared, billed gas limit)
  gasEstimate: number | null;
  latencyMs: number; // broadcast → receipt, measured on this server
  method: "eth_sendRawTransactionSync" | "eth_sendRawTransaction+receipt";
  explorerUrl: string;
  revertReason?: string;
};

type Ctx = {
  pub: ReturnType<typeof createPublicClient>;
  wallet: ReturnType<typeof createWalletClient>;
  deployer: PrivateKeyAccount;
  oracles: PrivateKeyAccount[];
  chain: typeof monadTestnet;
};

let ctx: Ctx | null = null;
const stripQuotes = (v: string) => v.trim().replace(/^(['"`])([\s\S]*)\1$/, "$2").trim();

function need(k: string): string {
  const v = stripQuotes(process.env[k] ?? "");
  if (!v) throw new Error(`Server env ${k} is not set`);
  return v;
}

const PRIVATE_KEY_RE = /^0x[0-9a-fA-F]{64}$/;

/**
 * Reads a private key from env and tolerates common paste mistakes (dashboard copy/paste):
 * surrounding whitespace or quotes, a pasted "NAME=0x…" line, a missing 0x prefix, "0X".
 * Error messages NEVER contain the value: only the variable name and the cleaned length.
 */
export function parsePrivateKeyEnv(k: string, raw: string | undefined): Hex {
  let v = stripQuotes(raw ?? "");
  if (!v) throw new Error(`Server env ${k} is not set`);
  const eq = v.indexOf("=");
  if (eq !== -1) v = stripQuotes(v.slice(eq + 1));
  if (/^0X/.test(v)) v = `0x${v.slice(2)}`;
  if (/^[0-9a-fA-F]{64}$/.test(v)) v = `0x${v}`;
  if (!PRIVATE_KEY_RE.test(v)) throw new Error(`Invalid format for ${k} (len=${v.length})`);
  return v as Hex;
}

function accountFromEnv(k: string): PrivateKeyAccount {
  const key = parsePrivateKeyEnv(k, process.env[k]);
  try {
    return privateKeyToAccount(key);
  } catch {
    // e.g. zero / out-of-range scalar: do not forward the library message (it could echo input).
    throw new Error(`Invalid private key for ${k} (len=${key.length})`);
  }
}

/** Secrets live in the repo-root .env (single source, git-ignored); load it on the server at first use. */
function loadRootEnv() {
  if (process.env.MONAD_RPC_URL) return;
  for (const dir of [path.resolve(process.cwd(), ".."), process.cwd()]) {
    if (existsSync(path.join(dir, ".env"))) {
      loadEnvConfig(dir, false, { info: () => {}, error: console.error }, true);
      if (process.env.MONAD_RPC_URL) return;
    }
  }
}

export function getCtx(): Ctx {
  if (ctx) return ctx;
  loadRootEnv();
  const rpc = need("MONAD_RPC_URL");
  const chain = { ...monadTestnet, rpcUrls: { default: { http: [rpc] } } } as typeof monadTestnet;
  const deployer = accountFromEnv("DEPLOYER_PRIVATE_KEY");
  const oracles = [1, 2, 3].map((i) => accountFromEnv(`ORACLE_${i}_PRIVATE_KEY`));
  if (!POOL_ADDRESS) throw new Error("NEXT_PUBLIC_ARTCI_POOL_ADDRESS is not set");
  ctx = {
    chain,
    deployer,
    oracles,
    // The public Monad RPC rate-limits (HTTP 429): retry with backoff.
    pub: createPublicClient({ chain, transport: http(rpc, { retryCount: 6, retryDelay: 400 }) }),
    wallet: createWalletClient({ account: deployer, chain, transport: http(rpc, { retryCount: 6, retryDelay: 400 }) }),
  };
  return ctx;
}

// One wallet sends every demo tx → serialise to keep nonces correct.
let queue: Promise<unknown> = Promise.resolve();
export function serialized<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

let syncSupported = true;
let nextNonce: number | null = null;
let feeCache: { at: number; maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | null = null;

async function fees() {
  const { pub } = getCtx();
  if (!feeCache || Date.now() - feeCache.at > 15_000) {
    const f = await pub.estimateFeesPerGas();
    feeCache = { at: Date.now(), maxFeePerGas: f.maxFeePerGas, maxPriorityFeePerGas: f.maxPriorityFeePerGas };
  }
  return feeCache;
}

/** Sign, broadcast and wait for the receipt. Must be called inside `serialized`. */
export async function sendTx(
  label: string,
  to: Hex,
  data: Hex,
  value = 0n,
  fixedGas?: bigint,
): Promise<{ result: TxResult; receipt: TransactionReceipt }> {
  const { pub, deployer, chain } = getCtx();
  const estimate = fixedGas ? null : await pub.estimateGas({ account: deployer, to, data, value });
  // Monad bills the declared gas limit → keep the buffer small.
  const gas = fixedGas ?? (estimate! * 10_500n) / 10_000n + 1n;
  if (nextNonce === null) {
    nextNonce = await pub.getTransactionCount({ address: deployer.address, blockTag: "pending" });
  }
  const f = await fees();
  const nonce = nextNonce;
  // Sign locally (no extra eth_chainId round-trip).
  const signed = await deployer.signTransaction({
    type: "eip1559",
    chainId: chain.id,
    to,
    data,
    value,
    gas,
    nonce,
    maxFeePerGas: f.maxFeePerGas,
    maxPriorityFeePerGas: f.maxPriorityFeePerGas,
  });
  const hash = keccak256(signed);

  let receipt: TransactionReceipt | null = null;
  let method: TxResult["method"] = "eth_sendRawTransactionSync";
  const t0 = performance.now();
  if (syncSupported) {
    try {
      receipt = await pub.sendRawTransactionSync({ serializedTransaction: signed, timeout: 10_000 });
    } catch {
      const known = await pub.getTransaction({ hash }).catch(() => null);
      if (known) receipt = await pub.waitForTransactionReceipt({ hash, pollingInterval: 50 });
      else syncSupported = false;
    }
  }
  if (!receipt) {
    method = "eth_sendRawTransaction+receipt";
    try {
      await pub.sendRawTransaction({ serializedTransaction: signed });
    } catch (e) {
      const known = await pub.getTransaction({ hash }).catch(() => null);
      if (!known) {
        nextNonce = null; // re-sync from chain on the next tx
        throw e;
      }
    }
    receipt = await pub.waitForTransactionReceipt({ hash, pollingInterval: 50 });
  }
  const latencyMs = Math.round(performance.now() - t0);
  nextNonce = nonce + 1;

  return {
    receipt,
    result: {
      label,
      hash: receipt.transactionHash,
      status: receipt.status,
      blockNumber: receipt.blockNumber.toString(),
      gasUsed: Number(receipt.gasUsed),
      gasEstimate: estimate === null ? null : Number(estimate),
      latencyMs,
      method,
      explorerUrl: txUrl(receipt.transactionHash),
    },
  };
}

export function shakingDigest(eventId: bigint, cells: bigint[], mmis: number[]): Hex {
  const { chain } = getCtx();
  return keccak256(
    encodeAbiParameters(parseAbiParameters("uint256, address, string, uint64, uint64[], uint8[]"), [
      BigInt(chain.id),
      POOL_ADDRESS,
      "SHAKING",
      eventId,
      cells,
      mmis,
    ]),
  );
}

export function pwaveDigest(eventId: bigint, cells: bigint[], duration: bigint): Hex {
  const { chain } = getCtx();
  return keccak256(
    encodeAbiParameters(parseAbiParameters("uint256, address, string, uint64, uint64[], uint64"), [
      BigInt(chain.id),
      POOL_ADDRESS,
      "PWAVE",
      eventId,
      cells,
      duration,
    ]),
  );
}

/** EIP-191 signatures from two distinct demo oracles (indices into oracle1..3). */
export async function quorumSigs(digest: Hex, a: number, b: number): Promise<Hex[]> {
  const { oracles } = getCtx();
  return Promise.all([a, b].map((i) => oracles[i].signMessage({ message: { raw: digest } })));
}

export function decodeRevert(e: unknown): string {
  const any = e as { details?: string; status?: number; url?: string; cause?: { status?: number; details?: string } };
  console.error("[artci] tx error:", any?.details ?? "", any?.status ?? any?.cause?.status ?? "", e);
  const err = e as { walk?: (fn: (x: unknown) => boolean) => unknown; shortMessage?: string; message?: string };
  const node = err?.walk?.((x) => typeof (x as { data?: unknown })?.data === "string") as { data?: Hex } | undefined;
  if (node?.data) {
    try {
      const d = decodeErrorResult({ abi: ArtciPoolAbi, data: node.data });
      return `${d.errorName}(${(d.args ?? []).map(String).join(", ")})`;
    } catch {
      /* fall through */
    }
  }
  return String(err?.shortMessage ?? err?.message ?? e).slice(0, 200);
}

/** Unique uint64 event id per demo action (ms timestamp). */
export const newEventId = () => BigInt(Date.now());

export function jsonError(message: string, status = 400) {
  return Response.json({ ok: false, error: message }, { status });
}
