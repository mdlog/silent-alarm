import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export enum Phase { pending = 0, done = 1, clawed = 2, swept = 3 }

export type Ct = { c1: __compactRuntime.JubjubPoint;
                   c2: __compactRuntime.JubjubPoint
                 };

export type Pending = { dest: { bytes: Uint8Array };
                        amount: bigint;
                        flag: Ct;
                        unlockAt: bigint;
                        phase: Phase
                      };

export type Witnesses<PS> = {
  ownerSecret(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  rerand(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, bigint];
  templateCt(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Ct];
  slotSalt(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  pin(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  guardianSk(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, bigint];
}

export type ImpureCircuits<PS> = {
  registerGuardian(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  deposit(context: __compactRuntime.CircuitContext<PS>, amount_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           dest_0: { bytes: Uint8Array },
           amount_0: bigint,
           unlockAt_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  clawback(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  sweep(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  finalize(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  rearm(context: __compactRuntime.CircuitContext<PS>, commits_0: Uint8Array[]): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  registerGuardian(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  deposit(context: __compactRuntime.CircuitContext<PS>, amount_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           dest_0: { bytes: Uint8Array },
           amount_0: bigint,
           unlockAt_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  clawback(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  sweep(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  finalize(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  rearm(context: __compactRuntime.CircuitContext<PS>, commits_0: Uint8Array[]): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  ownerTagOf(secret_0: Uint8Array): Uint8Array;
  maxSkew(): bigint;
}

export type Circuits<PS> = {
  ownerTagOf(context: __compactRuntime.CircuitContext<PS>, secret_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  maxSkew(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, bigint>>;
  registerGuardian(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  deposit(context: __compactRuntime.CircuitContext<PS>, amount_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  withdraw(context: __compactRuntime.CircuitContext<PS>,
           dest_0: { bytes: Uint8Array },
           amount_0: bigint,
           unlockAt_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  clawback(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  sweep(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  finalize(context: __compactRuntime.CircuitContext<PS>, id_0: bigint): Promise<__compactRuntime.CircuitResults<PS, []>>;
  rearm(context: __compactRuntime.CircuitContext<PS>, commits_0: Uint8Array[]): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly ownerTag: Uint8Array;
  readonly guardianPk: __compactRuntime.JubjubPoint;
  readonly recovery: { bytes: Uint8Array };
  readonly delay: bigint;
  readonly cap: bigint;
  readonly slotCommit: Uint8Array[];
  readonly guardianReady: boolean;
  readonly vaultBalance: bigint;
  readonly outstanding: bigint;
  readonly frozen: boolean;
  readonly taintFrom: bigint;
  pending: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): Pending;
    [Symbol.iterator](): Iterator<[bigint, Pending]>
  };
  readonly nextId: bigint;
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               tag_0: Uint8Array,
               commits_0: Uint8Array[],
               gpk_0: __compactRuntime.JubjubPoint,
               recoveryAddr_0: { bytes: Uint8Array },
               delaySecs_0: bigint,
               capAmount_0: bigint): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
