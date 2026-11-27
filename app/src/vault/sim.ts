// Simulator mode: the real compiled vault circuits running in this browser
// (no ZK proofs, no network). Both devices live in one tab, so the demo can show
// the owner's phone and the guardian's console side by side.
import { makeVaultSetup, ownerTagOf, publicKey, randomBytes, readFlag } from '@silent-alarm/crypto';
import { DEMO_PINS, UNLOCK_MARGIN, type VaultFixture, newVault, typePinAndWithdraw } from '@contract/scenario';
import { type CircuitName, VaultSimulator } from '@contract/simulator';
import type { OwnerBundle } from '../lib/bundle';
import { errorMessage, toUnits } from '../lib/format';
import type { CallStage, Circuit, PendingView, TxEvent, VaultClient, VaultView } from './types';
import { PHASES } from './types';
import { leadFor } from './guardian';

export class SimVaultClient implements VaultClient {
  readonly network = 'simulator' as const;
  readonly hasOwnerKeys = true;
  readonly hasGuardianKey = true;
  onStage?: (s: CallStage) => void;
  demoPins: { normal: string; duress: string[] };
  private offset = 0;

  constructor(
    readonly id: string,
    readonly name: string,
    private readonly f: VaultFixture,
    readonly clawbackLead: number,
  ) {
    this.demoPins = { normal: f.pins.normal, duress: [...f.pins.duress] };
  }

  now(): number {
    return Math.floor(Date.now() / 1000) + this.offset;
  }

  fastForward(seconds: number): void {
    this.offset += seconds;
  }

  /** For seeding history: run `fn` with the clock set `secondsAgo` in the past. */
  async inThePast<T>(secondsAgo: number, fn: () => Promise<T>): Promise<T> {
    this.offset -= secondsAgo;
    try {
      return await fn();
    } finally {
      this.offset += secondsAgo;
    }
  }

  view(): VaultView {
    const l = this.f.sim.ledger;
    const pending: PendingView[] = [...l.pending].map(([id, p]) => ({
      id,
      dest: p.dest.bytes,
      amount: p.amount,
      unlockAt: Number(p.unlockAt),
      phase: PHASES[p.phase],
      flag: p.flag,
    }));
    return {
      address: String(this.f.sim.address),
      delay: Number(l.delay),
      cap: l.cap,
      balance: l.vaultBalance,
      outstanding: l.outstanding,
      frozen: l.frozen,
      taintFrom: Number(l.taintFrom),
      guardianReady: l.guardianReady,
      slotCommit: l.slotCommit,
      pending: pending.sort((a, b) => Number(b.id - a.id)),
    };
  }

  async refresh(): Promise<VaultView> {
    return this.view();
  }

  private async run(circuit: Circuit, work: () => Promise<void>, okMessage: string): Promise<TxEvent> {
    const t0 = performance.now();
    this.f.sim.now = this.now();
    this.onStage?.('building');
    try {
      await work();
      return { vaultId: this.id, circuit, ok: true, message: okMessage, at: this.now(), ms: performance.now() - t0 };
    } catch (e) {
      return { vaultId: this.id, circuit, ok: false, message: errorMessage(e), at: this.now(), ms: performance.now() - t0 };
    } finally {
      this.onStage?.(null);
    }
  }

  private call(circuit: CircuitName, ...args: unknown[]) {
    return (this.f.sim.call as (a: string, c: string, ...x: unknown[]) => Promise<void>)(
      circuit === 'deposit' || circuit === 'finalize' ? 'stranger' : circuit === 'withdraw' ? 'owner' : 'guardian',
      circuit,
      ...args,
    );
  }

  deposit(amount: bigint) {
    return this.run('deposit', () => this.call('deposit', amount), 'Deposited');
  }

  withdraw(pin: string, dest: Uint8Array, amount: bigint) {
    return this.run(
      'withdraw',
      () => typePinAndWithdraw(this.f.sim, pin, { bytes: dest }, amount, BigInt(this.now()) + this.f.sim.ledger.delay + UNLOCK_MARGIN),
      'Sent',
    );
  }

  finalize(id: bigint) {
    return this.run('finalize', () => this.call('finalize', id), `Withdrawal #${id} released`);
  }

  registerGuardian() {
    return this.run('registerGuardian', () => this.call('registerGuardian'), 'Guardian key proven');
  }

  readFlag(p: PendingView) {
    return readFlag(p.flag, this.f.guardianSk);
  }

  clawback(id: bigint) {
    return this.run('clawback', () => this.call('clawback', id), `Proved DURESS: #${id} clawed back to recovery, vault frozen`);
  }

  sweep(id: bigint) {
    return this.run('sweep', () => this.call('sweep', id), `Swept tainted #${id} to recovery`);
  }

  async rearm() {
    const fresh = makeVaultSetup({ pk: publicKey(this.f.guardianSk) });
    const event = await this.run('rearm', () => this.call('rearm', fresh.commits), 'Vault re-armed with fresh PINs');
    if (event.ok) {
      const owner = this.f.sim.privateState('owner');
      this.f.sim.setPrivateState('owner', { ...owner, bundles: fresh.bundles });
      this.demoPins = { normal: fresh.pins.normal, duress: [...fresh.pins.duress] };
      return { event, pins: this.demoPins };
    }
    return { event };
  }
}

export const DEMO_DESTINATIONS = [
  { label: 'Exchange deposit', bytes: new Uint8Array(32).fill(0x42) },
  { label: 'Unknown wallet', bytes: new Uint8Array(32).fill(0xaa) },
  { label: 'Landlord', bytes: new Uint8Array(32).fill(0x11) },
];

/** The two vaults the demo runs on (PRD §8). */
export async function createDemoVaults(): Promise<SimVaultClient[]> {
  const deposit = toUnits('5000');
  const cap = toUnits('1000');
  const demo = new SimVaultClient(
    'demo-15m',
    'Demo vault · 15 min',
    await newVault({ delaySecs: 900n, cap, deposit, pins: DEMO_PINS }),
    120,
  );
  const policy = new SimVaultClient(
    'policy-24h',
    'Policy vault · 24 h',
    await newVault({ delaySecs: 86_400n, cap, deposit, pins: DEMO_PINS }),
    900,
  );
  // Yesterday's ordinary withdrawal: the normal PIN, still in its time-lock.
  // The guardian's attempt to claw it back is the "flag is not DURESS" beat.
  await policy.inThePast(20 * 3_600, () => policy.withdraw(DEMO_PINS.normal, DEMO_DESTINATIONS[2].bytes, toUnits('120')));
  return [demo, policy];
}

export { leadFor };

export interface SimDeployInput {
  name: string;
  guardianSk: bigint;
  pins: { normal: string; duress: [string, string, string] };
  bundle: OwnerBundle;
  recovery: Uint8Array;
  delaySecs: number;
  cap: bigint;
}

/** Owner setup in Simulator mode: deploy from a guardian bundle, both devices in this tab. */
export async function deploySimVault(input: SimDeployInput): Promise<SimVaultClient> {
  const ownerSecret = randomBytes(32);
  const recovery = { bytes: input.recovery };
  const sim = await VaultSimulator.deploy(
    {
      ownerTag: ownerTagOf(ownerSecret),
      commits: input.bundle.commits,
      guardianPk: input.bundle.guardianPk,
      recovery,
      delaySecs: BigInt(input.delaySecs),
      cap: input.cap,
    },
    { owner: { ownerSecret, bundles: input.bundle.bundles }, guardian: { guardianSk: input.guardianSk }, stranger: {} },
  );
  const fixture: VaultFixture = {
    sim,
    guardianSk: input.guardianSk,
    ownerSecret,
    setup: { pins: input.pins, bundles: input.bundle.bundles, commits: input.bundle.commits },
    pins: input.pins,
    recovery,
  };
  return new SimVaultClient(`sim-${Date.now().toString(36)}`, input.name, fixture, leadFor(input.delaySecs));
}

/** One fresh judge-quiz pair: the same withdrawal made with the normal PIN and with a duress PIN. */
export async function quizPair(): Promise<{ a: PendingView; b: PendingView; duress: 'a' | 'b'; read: (p: PendingView) => string | null }> {
  const f = await newVault({ delaySecs: 900n, cap: toUnits('1000'), deposit: toUnits('2000') });
  const dest = { bytes: new Uint8Array(32).fill(0xaa) };
  const unlockAt = BigInt(f.sim.now) + 900n + UNLOCK_MARGIN;
  const duressFirst = randomBytes(1)[0] & 1;
  const order = duressFirst ? [f.pins.duress[randomBytes(1)[0] % 3], f.pins.normal] : [f.pins.normal, f.pins.duress[randomBytes(1)[0] % 3]];
  for (const pin of order) await typePinAndWithdraw(f.sim, pin, dest, toUnits('500'), unlockAt);
  const view = (id: bigint): PendingView => {
    const p = f.sim.ledger.pending.lookup(id);
    return { id, dest: p.dest.bytes, amount: p.amount, unlockAt: Number(p.unlockAt), phase: PHASES[p.phase], flag: p.flag };
  };
  return { a: view(0n), b: view(1n), duress: duressFirst ? 'a' : 'b', read: (p) => readFlag(p.flag, f.guardianSk) };
}
