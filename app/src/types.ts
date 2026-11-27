// Off-chain app data (PRD §7b). Mock-data may fake VaultConfig, Alarm and pending
// rows for simulator mode; it never fakes TxRecord or JudgeSnapshot.

/** 'chain' is the on-chain mode; which Midnight network it uses is DEFAULT_NETWORK (vault/wallet.ts). */
export type Network = 'simulator' | 'chain';
export type Role = 'owner' | 'guardian';

export interface VaultConfig {
  name: string; // "Demo vault · 15 min" | "Policy vault · 24 h"
  network: Network;
  contractAddress: string | null;
  role: Role;
  /** Seconds before unlockAt that the guardian app claws back on its own: 120 (demo), 900 (policy). */
  clawbackLead: number;
}

export type AlarmStatus = 'watching' | 'scheduled' | 'clawed' | 'swept' | 'missed';

export interface Alarm {
  pendingId: bigint;
  vault: string;
  amount: bigint;
  dest: string;
  unlockAt: number;
  detectedAt: number;
  scheduledClawbackAt: number;
  status: AlarmStatus;
}

export interface TxRecord {
  vault: string;
  circuit: string;
  txHash: string;
  block: number;
  timestamp: string;
  outcome: 'confirmed' | 'rejected-at-proving';
  message: string;
  explorerUrl: string;
}

export interface JudgeSnapshot {
  recordedAt: string | null;
  /** The Midnight network the txs below were recorded on ('preview' | 'preprod'). */
  network?: string | null;
  vaults: { name: string; contractAddress: string; delaySecs: number }[];
  txs: TxRecord[];
  quizPair: { txA: string; txB: string; revealTx: string } | null;
  harness: {
    distinguisher: string;
    observer?: string;
    /** Who can measure it: "chain", "owner device", "prover only (…)", "guardian only (by design)". */
    exposure?: string;
    n: number;
    accuracy: number;
    ci95Low: number;
    ci95High: number;
    pass?: boolean;
    control?: boolean;
  }[];
  slotChiSquareP: number | null;
  /** Chi-square p-values for the NORMAL slot's position: on-chain commitments, device bundles, both. */
  slotOrderP?: { commits: number | null; bundles: number | null; joint: number | null } | null;
  testsPassed: number | null;
  provingBench: { circuit: string; k?: number; proverKeyMB: number; seconds: number[] }[];
}
