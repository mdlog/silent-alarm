// In-memory simulator for vault.compact: runs the real compiled circuits (no ZK
// proofs) against one shared public ledger, with a private state per actor and a
// clock the caller controls.
import {
  ChargedState,
  ContractOperation,
  ContractState,
  type JubjubPoint,
  type StateValue,
  createCircuitContext,
  createConstructorContext,
  sampleContractAddress,
} from '@midnight-ntwrk/compact-runtime';
import { Contract, type ImpureCircuits, type Ledger, Phase, ledger, pureCircuits } from './managed/vault/contract/index.js';
import { type VaultPrivateState, witnesses } from './witnesses.js';

export { Phase, pureCircuits };
export type { Ledger };
export type Actor = 'owner' | 'guardian' | 'stranger';
export type CircuitName = keyof ImpureCircuits<VaultPrivateState>;
type Args<K extends CircuitName> = Parameters<ImpureCircuits<VaultPrivateState>[K]> extends [unknown, ...infer A] ? A : never;

export const CIRCUITS: readonly CircuitName[] = [
  'registerGuardian',
  'deposit',
  'withdraw',
  'clawback',
  'sweep',
  'finalize',
  'rearm',
];

export interface VaultInit {
  ownerTag: Uint8Array;
  commits: Uint8Array[];
  guardianPk: JubjubPoint;
  recovery: { bytes: Uint8Array };
  delaySecs: bigint;
  cap: bigint;
}

export class VaultSimulator {
  readonly contract = new Contract<VaultPrivateState>(witnesses);
  readonly address = sampleContractAddress();
  /** Seconds since the epoch, used for blockTime* checks. */
  now = Math.floor(Date.now() / 1000);
  private state: ContractState | ChargedState | StateValue;
  private zswap: unknown;
  private readonly privateStates: Record<Actor, VaultPrivateState>;

  private constructor(state: ContractState, zswap: unknown, privateStates: Record<Actor, VaultPrivateState>) {
    this.state = state;
    this.zswap = zswap;
    this.privateStates = privateStates;
  }

  static async deploy(
    init: VaultInit,
    privateStates: Partial<Record<Actor, VaultPrivateState>> = {},
    now?: number,
  ): Promise<VaultSimulator> {
    const ps: Record<Actor, VaultPrivateState> = { owner: {}, guardian: {}, stranger: {}, ...privateStates };
    const r = await new Contract<VaultPrivateState>(witnesses).initialState(
      createConstructorContext(ps.owner, '0'.repeat(64)),
      init.ownerTag,
      init.commits,
      init.guardianPk,
      init.recovery,
      init.delaySecs,
      init.cap,
    );
    const sim = new VaultSimulator(r.currentContractState, r.currentZswapLocalState, ps);
    if (now !== undefined) sim.now = now;
    return sim;
  }

  get ledger(): Ledger {
    return ledger(this.state instanceof ContractState ? this.state.data : (this.state as ChargedState));
  }

  privateState(actor: Actor): VaultPrivateState {
    return this.privateStates[actor];
  }

  setPrivateState(actor: Actor, ps: VaultPrivateState): void {
    this.privateStates[actor] = ps;
  }

  advance(seconds: number): void {
    this.now += seconds;
  }

  async call<K extends CircuitName>(actor: Actor, circuit: K, ...args: Args<K>): Promise<void> {
    const ctx = createCircuitContext({
      circuitId: circuit,
      contractAddress: this.address,
      coinPublicKeyOrZswapState: this.zswap as never,
      contractState: this.state,
      privateState: this.privateStates[actor],
      time: this.now,
    });
    // The union of circuit signatures does not narrow by K; args are checked by Args<K> above.
    const fn = this.contract.impureCircuits[circuit] as unknown as (
      c: typeof ctx,
      ...a: Args<K>
    ) => ReturnType<ImpureCircuits<VaultPrivateState>[K]>;
    const { context } = await fn(ctx, ...args);
    if (context.callContext.currentPrivateState) this.privateStates[actor] = context.callContext.currentPrivateState;
    if (context.callContext.currentZswapLocalState) this.zswap = context.callContext.currentZswapLocalState;
    this.state = context.callContext.currentQueryContext.state;
  }

  /**
   * The contract state as the chain would hold it: current data plus each
   * circuit's verifier key (deploy installs these; a bare simulator state has
   * blank slots and midnight-js refuses to build a call against it).
   * Browser-safe: the caller loads `managed/vault/keys/<circuit>.verifier`.
   */
  deployedState(verifierKeys: Record<CircuitName, Uint8Array>): ContractState {
    const cs = new ContractState();
    const s = this.state;
    cs.data = s instanceof ContractState ? s.data : s instanceof ChargedState ? s : new ChargedState(s);
    for (const name of CIRCUITS) {
      const op = new ContractOperation();
      op.verifierKey = verifierKeys[name];
      cs.setOperation(name, op);
    }
    return cs;
  }
}
