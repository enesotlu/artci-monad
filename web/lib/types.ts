export type CellState = {
  freezeUntil: number;
  policyCount: number;
  nextSettleIndex: number;
  exposureMon: string;
  riskTier: number;
  aftershockUntil: number;
  multiplier: number; // current on-chain multiplier for a new policy (tier, or 2x in the Omori window)
};

export type CitizenState = {
  id: string;
  label: string;
  identityHash: string;
  exposureMon: string;
  totalPaidMon: string;
};

export type AuditReceipt = {
  eventId: string;
  h3Cell: string;
  beneficiary: string;
  identityHash: string;
  sponsor: string;
  mmi: number;
  amountMon: string;
  timestamp: number;
  txHash: string;
  blockNumber: string;
  kind: "settle" | "claimFallback" | "claimByRecovery";
};

export type PoolState = {
  ok: true;
  blockNumber: string;
  blockTimestamp: number;
  blockGasLimit: number;
  avgBlockTimeMs: number;
  pool: {
    address: string;
    balanceMon: string;
    liquidityMon: string;
    fallbackOwedMon: string;
    activeExposureMon: string;
    coverageRatio: number | null;
    protocolFeesRealizedMon: string;
    lpYieldRealizedMon: string;
    protocolFeesPendingMon: string;
    lpYieldPendingMon: string;
    trackedCells: number;
  };
  demoWallet: { address: string; balanceMon: string };
  solvency: { exposureMon: string; availableMon: string; utilizationBps: number; guardActive: boolean; guardBps: number };
  audit: { receipts: number; totalPaidMon: string; entries: number };
  identity: { capMon: string; citizens: CitizenState[] };
  aftershockWindowSec: number;
  cells: Record<string, CellState>;
};

export type TxResult = {
  label: string;
  hash: string;
  status: "success" | "reverted";
  blockNumber: string;
  gasUsed: number;
  gasEstimate: number | null;
  latencyMs: number;
  method: string;
  explorerUrl: string;
  revertReason?: string;
};

export type LogEntry = {
  id: number;
  at: string;
  step: string;
  status: "CONFIRMED" | "REVERTED" | "ERROR";
  tx?: TxResult;
  detail?: string;
};
