// Shared vault scenarios: one place that knows how a guardian sets a vault up and
// how the owner's device turns a typed PIN into a withdraw call. Used by the
// tests, the statistical harness, the proving bench and the app's Simulator mode.
// Browser-safe (no node: imports).
import {
  type VaultSetup,
  makeVaultSetup,
  ownerTagOf,
  publicKey,
  randomBytes,
  sampleScalar,
  selectBundle,
} from '@silent-alarm/crypto';
import { type Actor, Phase, VaultSimulator } from './simulator.js';

export type Pins = { normal: string; duress: [string, string, string] };
export const DEMO_PINS: Pins = { normal: '111111', duress: ['222222', '333333', '444444'] };

/** Default margin added to the minimum unlock time: covers build + prove + inclusion. Must stay < maxSkew (600). */
export const UNLOCK_MARGIN = 300n;

export interface VaultFixture {
  sim: VaultSimulator;
  guardianSk: bigint;
  ownerSecret: Uint8Array;
  setup: VaultSetup;
  pins: Pins;
  recovery: { bytes: Uint8Array };
}

export interface NewVaultOptions {
  delaySecs?: bigint;
  cap?: bigint;
  /** Deposited right after deploy (and after guardian registration when `register`). */
  deposit?: bigint;
  register?: boolean;
  pins?: Pins;
  now?: number;
}

export async function newVault(opts: NewVaultOptions = {}): Promise<VaultFixture> {
  const { delaySecs = 900n, cap = 1_000n, deposit = 0n, register = true, pins = DEMO_PINS, now } = opts;
  const guardianSk = sampleScalar();
  const ownerSecret = randomBytes(32);
  const recovery = { bytes: randomBytes(32) };
  const setup = makeVaultSetup({ pk: publicKey(guardianSk), pins });
  const sim = await VaultSimulator.deploy(
    {
      ownerTag: ownerTagOf(ownerSecret),
      commits: setup.commits,
      guardianPk: publicKey(guardianSk),
      recovery,
      delaySecs,
      cap,
    },
    {
      owner: { ownerSecret, bundles: setup.bundles },
      guardian: { guardianSk },
      // A stranger has a key and a secret of its own, just not the right ones.
      stranger: { guardianSk: sampleScalar(), ownerSecret: randomBytes(32), bundles: setup.bundles },
    },
    now,
  );
  if (register) await sim.call('guardian', 'registerGuardian');
  if (deposit > 0n) await sim.call('stranger', 'deposit', deposit);
  return { sim, guardianSk, ownerSecret, setup, pins, recovery };
}

export function minUnlockAt(sim: VaultSimulator, margin: bigint = UNLOCK_MARGIN): bigint {
  return BigInt(sim.now) + sim.ledger.delay + margin;
}

/**
 * The owner's device: find the bundle the typed PIN opens (all four computed),
 * withdraw, then forget the selection. A wrong PIN still reaches the circuit
 * (with some bundle), so the rejection is the contract's own.
 */
export async function typePinAndWithdraw(
  sim: VaultSimulator,
  pin: string,
  dest: { bytes: Uint8Array },
  amount: bigint,
  unlockAt: bigint = minUnlockAt(sim),
  actor: Actor = 'owner',
): Promise<void> {
  const ps = sim.privateState(actor);
  const bundles = ps.bundles ?? [];
  const bundle = selectBundle(bundles, pin, sim.ledger.slotCommit) ?? bundles[0];
  if (!bundle) throw new Error('no slot bundles on this device');
  sim.setPrivateState(actor, { ...ps, selection: { pin, bundle } });
  try {
    await sim.call(actor, 'withdraw', dest, amount, unlockAt);
  } finally {
    // Drop the key entirely: the stored private state must look the same before and after.
    const { selection: _used, ...rest } = sim.privateState(actor);
    sim.setPrivateState(actor, rest);
  }
}

/** Ids of withdrawals still pending, in id order. */
export function pendingIds(sim: VaultSimulator): bigint[] {
  return [...sim.ledger.pending].filter(([, p]) => p.phase === Phase.pending).map(([id]) => id);
}
