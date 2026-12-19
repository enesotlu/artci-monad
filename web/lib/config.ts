import { gridDisk, latLngToCell } from "h3-js";

export const CHAIN_ID = 10143;
export const EXPLORER = process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://testnet.monadvision.com";
// ArtciPool v2 (identity hash, Sybil cap, audit receipts, solvency guard, Omori pricing):
// contracts/deployments/10143-v2.json. A new env name on purpose, so a stale v1 value in a hosting
// dashboard cannot point the live site at the old contract.
export const POOL_ADDRESS = (process.env.NEXT_PUBLIC_ARTCI_POOL_V2_ADDRESS ||
  "0x7e225181d094E716160f14e08ae144b6975B246E") as `0x${string}`;
export const POOL_DEPLOY_BLOCK = 89_492_601;
/** v1 pool: baseline of the 6 Feb replay + MIP-8 benchmarks (contracts/deployments/10143.json). */
export const POOL_V1_ADDRESS = "0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd" as const;
export const SITE_URL = "https://artci-monad.vercel.app";
export const BENCHMARK_ADDRESS = (process.env.NEXT_PUBLIC_BENCHMARK_ADDRESS ||
  "0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a") as `0x${string}`;
export const SOURCIFY_API = "https://sourcify-api-monad.blockvision.org";

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const sourcifyUrl = (a: string) => `${SOURCIFY_API}/v2/contract/${CHAIN_ID}/${a}`;

export const H3_RES = 5;
export const KAYSERI_CENTER: [number, number] = [38.7205, 35.4826];
export const KAYSERI_CENTER_CELL = latLngToCell(KAYSERI_CENTER[0], KAYSERI_CENTER[1], H3_RES);
/** Kayseri demo grid: centre cell + 2 rings (19 real H3 res-5 cells). */
export const KAYSERI_CELLS = gridDisk(KAYSERI_CENTER_CELL, 2);

/** Reference cells whose on-chain tier was set in the constructor (read live from the contract). */
export const TIER_REFERENCE = [
  { name: "Konya", h3: latLngToCell(37.8746, 32.4932, H3_RES) },
  { name: "Kayseri", h3: KAYSERI_CENTER_CELL },
  { name: "İstanbul", h3: latLngToCell(41.0082, 28.9784, H3_RES) },
];

export const h3ToId = (h3: string) => BigInt(`0x${h3}`);
export const idToH3 = (id: string | bigint) => BigInt(id).toString(16);

export const TIERS: Record<number, { label: string; mult: number; tone: string }> = {
  0: { label: "Orta Risk", mult: 5, tone: "amber" },
  1: { label: "Düşük Risk", mult: 8, tone: "emerald" },
  2: { label: "Yüksek Risk · Fay Hattı", mult: 3, tone: "red" },
};

export const DEMO_PREMIUM_MON = "0.01";

/**
 * Demo KYC identities. Labels and IDs are fictional (never a real TCKN). The server derives
 * identityHash = keccak256("<id>|<salt>"); only that hash goes on-chain (KVKK).
 */
export const DEMO_CITIZENS = [
  { id: "DEMO-KYS-0001", label: "Vatandaş A · Melikgazi" },
  { id: "DEMO-KYS-0002", label: "Vatandaş B · Kocasinan" },
  { id: "DEMO-KYS-0003", label: "Vatandaş C · Talas" },
] as const;
export type CitizenId = (typeof DEMO_CITIZENS)[number]["id"];
/** Second wallet used by the Sybil demo: same identity, different beneficiary address. */
export const SYBIL_SECOND_WALLET = "0x000000000000000000000000000000000000a2c1" as const;
