// What the dashboard shows next: the setup checklist for a vault, and which guardian
// signals (Guardian section, badge, alarm dots) this browser may show at all.
import { classify, openAlarms } from '../vault/guardian';
import type { VaultClient, VaultView } from '../vault/types';

export type SetupStepKey = 'key' | 'deployed' | 'funded' | 'activated';
export type NextAction = 'activate' | 'send-address' | 'fund';

export interface SetupProgress {
  steps: { key: SetupStepKey; done: boolean }[];
  next: NextAction | null;
}

/**
 * A vault that exists has its guardian key and is deployed. It is funded once it holds
 * NIGHT or has any withdrawal on record, and active once the guardian proved the key.
 */
export function setupProgress(view: Pick<VaultView, 'balance' | 'guardianReady' | 'pending'>, hasGuardianKey: boolean): SetupProgress {
  const funded = view.balance > 0n || view.pending.length > 0;
  const activated = view.guardianReady;
  const next: NextAction | null = !activated ? (hasGuardianKey ? 'activate' : 'send-address') : !funded ? 'fund' : null;
  return {
    steps: [
      { key: 'key', done: true },
      { key: 'deployed', done: true },
      { key: 'funded', done: funded },
      { key: 'activated', done: activated },
    ],
    next,
  };
}

export interface VaultSignalInput {
  id: string;
  hasGuardianKey: boolean;
  alarms: number;
}

export interface GuardianSignals {
  /** The Guardian section and its menu entry, for the selected vault. */
  showGuardian: boolean;
  /** Open alarms on the selected vault. */
  badge: number;
  /** Every vault (selected or not) whose guardian key is here and that has an open alarm. */
  alarmVaults: string[];
}

/** Per vault: a browser without the guardian key of a vault shows nothing about its flags. */
export function guardianSignals(vaults: VaultSignalInput[], selectedId: string | null): GuardianSignals {
  const selected = vaults.find((v) => v.id === selectedId);
  const showGuardian = !!selected?.hasGuardianKey;
  return {
    showGuardian,
    badge: showGuardian ? selected!.alarms : 0,
    alarmVaults: vaults.filter((v) => v.hasGuardianKey && v.alarms > 0).map((v) => v.id),
  };
}

/** Open duress alarms on a vault whose guardian key this browser holds; 0 otherwise. */
export function alarmCount(vault: VaultClient): number {
  if (!vault.hasGuardianKey) return 0;
  try {
    const view = vault.view();
    return openAlarms(classify(view, (p) => vault.readFlag(p), vault.clawbackLead, vault.now())).length;
  } catch {
    return 0;
  }
}
