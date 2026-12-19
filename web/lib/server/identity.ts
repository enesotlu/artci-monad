import "server-only";
import { keccak256, stringToBytes, type Hex } from "viem";
import { DEMO_CITIZENS, type CitizenId } from "@/lib/config";

// The KYC institution keeps this salt. Demo default is public on purpose (fictional IDs only);
// set KYC_SALT on the server for anything beyond a demo.
const salt = () => (process.env.KYC_SALT ?? "").trim() || "artci-demo-kyc-salt-v1";

/** KVKK-safe identity: keccak256("<national id>|<salt>"). The raw ID never leaves the server. */
export function identityHashFor(id: CitizenId): Hex {
  return keccak256(stringToBytes(`${id}|${salt()}`));
}

export function parseCitizen(v: unknown): (typeof DEMO_CITIZENS)[number] {
  return DEMO_CITIZENS.find((c) => c.id === v) ?? DEMO_CITIZENS[0];
}
