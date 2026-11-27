// One interface over a vault: on chain (Preview by default) through the 1AM wallet in the
// app, and the in-process Simulator (real compiled circuits, no proofs) in the unit tests.
import type { Ct, Flag } from '@silent-alarm/crypto';
import type { OwnerBundle } from '../lib/bundle';
import type { Network } from '../types';

export type PhaseName = 'pending' | 'done' | 'clawed' | 'swept';
export const PHASES: PhaseName[] = ['pending', 'done', 'clawed', 'swept'];

export interface PendingView {
  id: bigint;
  dest: Uint8Array;
  amount: bigint;
  unlockAt: number;
  phase: PhaseName;
  flag: Ct;
}

export interface VaultView {
  address: string;
  delay: number;
  cap: bigint;
  balance: bigint;
  outstanding: bigint;
  frozen: boolean;
  taintFrom: number;
  guardianReady: boolean;
  slotCommit: Uint8Array[];
  pending: PendingView[];
}

export type Circuit = 'deploy' | 'registerGuardian' | 'deposit' | 'withdraw' | 'clawback' | 'sweep' | 'finalize' | 'rearm';

export interface TxEvent {
  vaultId: string;
  circuit: Circuit;
  ok: boolean;
  message: string;
  at: number;
  /** On chain only. */
  txHash?: string;
  block?: number;
  /** Wall time the call took, building + proving + submitting. */
  ms: number;
}

/** Progress of a call in flight, for the screen. */
export type CallStage = 'building' | 'proving' | 'signing' | 'submitting' | null;

export interface VaultClient {
  readonly id: string;
  readonly name: string;
  readonly network: Network;
  /** Seconds before unlockAt at which the guardian app claws back on its own. */
  readonly clawbackLead: number;
  readonly hasOwnerKeys: boolean;
  readonly hasGuardianKey: boolean;
  /** Last known state (sync). */
  view(): VaultView;
  refresh(): Promise<VaultView>;
  /** Current time on this vault's clock, unix seconds. */
  now(): number;
  onStage?: (s: CallStage) => void;

  deposit(amount: bigint): Promise<TxEvent>;
  withdraw(pin: string, dest: Uint8Array, amount: bigint): Promise<TxEvent>;
  finalize(id: bigint): Promise<TxEvent>;
  registerGuardian(): Promise<TxEvent>;
  readFlag(p: PendingView): Flag | null;
  clawback(id: bigint): Promise<TxEvent>;
  sweep(id: bigint): Promise<TxEvent>;
  /** Fresh PINs and templates; returns the new PINs for the guardian to pass on. */
  rearm(): Promise<{ event: TxEvent; pins?: { normal: string; duress: string[] } }>;
  /** Owner, after a re-arm: keep the guardian's new slot bundle. On chain only. */
  loadOwnerBundle?(bundle: OwnerBundle): Promise<void>;

  /** Simulator only (tests). */
  fastForward?(seconds: number): void;
  demoPins?: { normal: string; duress: string[] };
}
