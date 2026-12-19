import { gridDisk, latLngToCell } from "h3-js";

export const CHAIN_ID = 10143;
export const EXPLORER = process.env.NEXT_PUBLIC_EXPLORER_URL ?? "https://testnet.monadvision.com";
// Defaults = the verified Monad Testnet deployment (contracts/deployments/10143.json); env overrides.
export const POOL_ADDRESS = (process.env.NEXT_PUBLIC_ARTCI_POOL_ADDRESS ||
  "0x47AfD1F907483A3A59D329Cf249235F7F97dB2Dd") as `0x${string}`;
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
