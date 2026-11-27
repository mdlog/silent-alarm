// Sample generation: real NORMAL-PIN and DURESS-PIN withdrawals through the
// compiled vault circuits (simulator), recording everything an outside observer
// of the chain or of the owner's device could measure.
//
// Design (one trial = one vault):
//   1. a fresh vault (fresh guardian key, fresh PINs, fresh shuffled slots);
//   2. `history` NORMAL withdrawals: what anyone reading this vault's past
//      transactions on chain has already seen;
//   3. a test pair: one NORMAL and one DURESS withdrawal, in random order.
// Distinguishers score the test pairs only; train/test splits are by vault.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  type JubjubPoint,
  makeVaultSetup,
  publicKey,
  randomInt,
  readFlag,
  sampleScalar,
  selectBundle,
  shuffle,
  slotCommit,
} from '@silent-alarm/crypto';
import { jubjubPointX, jubjubPointY } from '@midnight-ntwrk/compact-runtime';
import { createUnprovenCallTxFromInitialStates } from '@midnight-ntwrk/midnight-js-contracts';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import {
  LedgerParameters,
  ZswapChainState,
  sampleCoinPublicKey,
  sampleEncryptionPublicKey,
} from '@midnight-ntwrk/midnight-js-protocol/v9';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import {
  SerializedContractState,
  SerializedLedgerParameters,
  SerializedZswapChainState,
} from '@midnight-ntwrk/midnight-js-types';
import { Contract } from '../../contracts/src/managed/vault/contract/index.js';
import { DEMO_PINS, type VaultFixture, minUnlockAt, newVault, typePinAndWithdraw } from '../../contracts/src/scenario';
import { CIRCUITS, type CircuitName } from '../../contracts/src/simulator';
import { witnesses } from '../../contracts/src/witnesses';

export const ZK_DIR = fileURLToPath(new URL('../../contracts/src/managed/vault', import.meta.url));

export type Cls = 'normal' | 'duress';
export type Role = 'history' | 'test';

export interface WithdrawSample {
  cls: Cls;
  y: 0 | 1;
  role: Role;
  /** Trial (vault) index: splits and history lookups are per vault. */
  vault: number;
  /** Diagnostic only, never used to classify: which on-chain commitment the PIN opened. */
  slotPos: number;
  /** Ledger: the re-randomised flag coordinates. */
  c1x: bigint;
  c1y: bigint;
  c2x: bigint;
  c2y: bigint;
  /** Owner device: wall time of "PIN -> find bundle -> run withdraw" (simulator, ms). */
  execMs: number;
  /** Owner device: wall time to build the unproven withdraw transaction (ms). */
  buildMs: number;
  /** Bytes of the unproven call transaction (what the owner hands to the prover). */
  txBytes: number;
  /** Chain: number of ops in the call's public transcript (it is part of the on-chain tx). */
  transcriptOps: number;
  /** Chain: growth of the serialized public contract state (bytes). */
  stateDelta: number;
  /** Positive control only: what the guardian reads with its secret key. */
  guardianRead: 'NORMAL' | 'DURESS' | null;
}

export interface KeptTx {
  vault: number;
  cls: Cls;
  role: Role;
  tx: { serialize(): Uint8Array };
}

export interface GenerateOptions {
  /** Number of trials (vaults). Each yields one NORMAL and one DURESS test withdrawal. */
  vaults: number;
  /** NORMAL withdrawals per vault before the test pair. */
  history?: number;
  /** Keep the unproven txs of this many vaults (history + test pair) for proving. */
  keepVaults?: number;
  /** Throw-away withdrawals before measuring (JIT warm-up). */
  warmup?: number;
  onProgress?: (doneVaults: number, totalVaults: number) => void;
}

function verifierKeys(): Record<CircuitName, Uint8Array> {
  return Object.fromEntries(
    CIRCUITS.map((c) => [c, new Uint8Array(readFileSync(`${ZK_DIR}/keys/${c}.verifier`))]),
  ) as Record<CircuitName, Uint8Array>;
}

const coords = (p: JubjubPoint) => [jubjubPointX(p), jubjubPointY(p)] as const;
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export async function generateTrials(opts: GenerateOptions): Promise<{ samples: WithdrawSample[]; kept: KeptTx[] }> {
  const { vaults, history = 1, keepVaults = 0, warmup = 10, onProgress } = opts;
  const keys = verifierKeys();
  const zkConfigProvider = new NodeZkConfigProvider(ZK_DIR);
  const compiledContract = CompiledContract.make('vault', Contract).pipe(
    CompiledContract.withWitnesses(witnesses),
    CompiledContract.withCompiledFileAssets(ZK_DIR),
  );
  const zswapChain = SerializedZswapChainState.fromBytes('v9', new ZswapChainState().serialize());
  const params = SerializedLedgerParameters.fromBytes('v9', LedgerParameters.initialParameters().serialize());
  const dest = { bytes: new Uint8Array(32).fill(0xaa) };
  const BIG = 10n ** 30n; // cap and balance never limit the run
  const fresh = () => newVault({ delaySecs: 900n, cap: BIG, deposit: BIG });

  /** One withdrawal with `pin`, measured the way an observer could measure it. */
  async function withdrawOnce(f: VaultFixture, pin: string) {
    const { sim } = f;
    sim.now = Math.floor(Date.now() / 1000);
    const unlockAt = minUnlockAt(sim);
    const before = sim.deployedState(keys).serialize();
    const owner = sim.privateState('owner');
    const bundle = selectBundle(owner.bundles ?? [], pin, sim.ledger.slotCommit)!;
    const mine = slotCommit(bundle.tmpl, pin, bundle.salt);
    const slotPos = sim.ledger.slotCommit.findIndex((x) => sameBytes(x, mine));

    const t0 = performance.now();
    const data = (await createUnprovenCallTxFromInitialStates(
      zkConfigProvider,
      {
        compiledContract,
        circuitId: 'withdraw',
        contractAddress: sim.address,
        args: [dest, 1n, unlockAt],
        coinPublicKey: sampleCoinPublicKey(),
        initialContractState: SerializedContractState.fromBytes('v9', before),
        initialZswapChainState: zswapChain,
        ledgerParameters: params,
        config: { networkId: 'undeployed', ttlSeconds: 600 },
        initialPrivateState: { ...owner, selection: { pin, bundle } },
      } as never,
      sampleEncryptionPublicKey(),
    )) as {
      public: { publicTranscript: unknown[] };
      private: { unprovenTx: { serialize(): Uint8Array } };
    };
    const buildMs = performance.now() - t0;
    const tx = data.private.unprovenTx;

    const t1 = performance.now();
    await typePinAndWithdraw(sim, pin, dest, 1n, unlockAt);
    const execMs = performance.now() - t1;
    const after = sim.deployedState(keys).serialize();

    const flag = sim.ledger.pending.lookup(sim.ledger.nextId - 1n).flag;
    const [c1x, c1y] = coords(flag.c1);
    const [c2x, c2y] = coords(flag.c2);
    return {
      tx,
      m: {
        slotPos,
        c1x,
        c1y,
        c2x,
        c2y,
        execMs,
        buildMs,
        txBytes: tx.serialize().length,
        transcriptOps: data.public.publicTranscript.length,
        stateDelta: after.length - before.length,
        guardianRead: readFlag(flag, f.guardianSk),
      },
    };
  }

  // JIT warm-up on a throw-away vault.
  if (warmup > 0) {
    const w = await fresh();
    for (let i = 0; i < warmup; i++) await withdrawOnce(w, i % 2 ? w.pins.normal : w.pins.duress[i % 3]);
  }

  const samples: WithdrawSample[] = [];
  const kept: KeptTx[] = [];
  for (let v = 0; v < vaults; v++) {
    const f = await fresh();
    const plan: { cls: Cls; role: Role }[] = [
      ...Array.from({ length: history }, () => ({ cls: 'normal' as Cls, role: 'history' as Role })),
      ...shuffle<{ cls: Cls; role: Role }>(
        [
          { cls: 'normal', role: 'test' },
          { cls: 'duress', role: 'test' },
        ],
        randomInt,
      ),
    ];
    for (const { cls, role } of plan) {
      const pin = cls === 'normal' ? f.pins.normal : f.pins.duress[randomInt(3)];
      const { tx, m } = await withdrawOnce(f, pin);
      samples.push({ cls, y: cls === 'duress' ? 1 : 0, role, vault: v, ...m });
      if (v < keepVaults) kept.push({ vault: v, cls, role, tx });
    }
    onProgress?.(v + 1, vaults);
  }
  return { samples, kept };
}

/** Where the NORMAL slot lands among the on-chain commitments and the owner's bundles, per setup. */
export function slotPositions(n: number): { commitPos: number[]; bundlePos: number[] } {
  const commitPos: number[] = [];
  const bundlePos: number[] = [];
  const pins = DEMO_PINS;
  for (let i = 0; i < n; i++) {
    const setup = makeVaultSetup({ pk: publicKey(sampleScalar()), pins });
    const normal = selectBundle(setup.bundles, pins.normal, setup.commits)!;
    const c = slotCommit(normal.tmpl, pins.normal, normal.salt);
    bundlePos.push(setup.bundles.indexOf(normal));
    commitPos.push(setup.commits.findIndex((x) => sameBytes(x, c)));
  }
  return { commitPos, bundlePos };
}
