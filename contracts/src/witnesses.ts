// Private state and witnesses for vault.compact.
//
// Owner device: the four unlabelled slot bundles, plus — only for the length of
// one withdraw call — the bundle the typed PIN opened. Nothing here records which
// slot was used (PRD §7b).
// Guardian device: the guardian secret key. It never exists on the owner device.
import { jubjubSampleScalar } from '@midnight-ntwrk/compact-runtime';
import { type SlotBundle, pinBytes } from '@silent-alarm/crypto';
import type { Ct, Ledger, Witnesses } from './managed/vault/contract/index.js';

export interface WithdrawSelection {
  pin: string;
  bundle: SlotBundle;
}

export interface VaultPrivateState {
  /** Guardian device. */
  readonly guardianSk?: bigint;
  /** Owner device: proves ownership (its hash is ownerTag on chain). */
  readonly ownerSecret?: Uint8Array;
  /** Owner device: the four unlabelled slot bundles. */
  readonly bundles?: readonly SlotBundle[];
  /** Owner device, for one withdraw call only. */
  readonly selection?: WithdrawSelection;
}

function selection(ps: VaultPrivateState): WithdrawSelection {
  if (!ps.selection) throw new Error('no PIN selected on this device');
  return ps.selection;
}

export const witnesses: Witnesses<VaultPrivateState> = {
  guardianSk: ({ privateState }) => {
    if (privateState.guardianSk === undefined) throw new Error('no guardian key on this device');
    return [privateState, privateState.guardianSk];
  },
  ownerSecret: ({ privateState }) => {
    if (!privateState.ownerSecret) throw new Error('no owner secret on this device');
    return [privateState, privateState.ownerSecret];
  },
  rerand: ({ privateState }) => [privateState, jubjubSampleScalar()],
  templateCt: ({ privateState }) => [privateState, selection(privateState).bundle.tmpl as Ct],
  slotSalt: ({ privateState }) => [privateState, selection(privateState).bundle.salt],
  pin: ({ privateState }) => [privateState, pinBytes(selection(privateState).pin)],
};

export type { Ledger };
