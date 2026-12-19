export type CellState = {
  freezeUntil: number;
  policyCount: number;
  nextSettleIndex: number;
  exposureMon: string;
  riskTier: number;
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
