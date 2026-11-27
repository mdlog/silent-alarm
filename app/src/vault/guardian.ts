// Guardian console logic, kept pure so it is testable: which withdrawals are
// alarms, when each one is clawed back automatically, and what is tainted.
import type { Flag } from '@silent-alarm/crypto';
import type { PendingView, VaultView } from './types';

export type AlarmState =
  | 'scheduled' // DURESS, inside the window, clawback queued for unlockAt - lead
  | 'due' // DURESS, the scheduled time has come
  | 'clawed'
  | 'missed' // DURESS that settled or whose window closed
  | 'watching' // NORMAL (or unreadable), still pending
  | 'tainted' // pending in a frozen vault and inside the attack window: sweepable
  | 'swept'
  | 'settled';

export interface Row {
  p: PendingView;
  flag: Flag | null;
  state: AlarmState;
  clawbackAt: number;
}

export function isTainted(view: VaultView, p: PendingView): boolean {
  return view.frozen && p.phase === 'pending' && p.unlockAt >= view.taintFrom;
}

export function classify(view: VaultView, readFlag: (p: PendingView) => Flag | null, lead: number, now: number): Row[] {
  return view.pending.map((p) => {
    const flag = readFlag(p);
    const clawbackAt = p.unlockAt - lead;
    let state: AlarmState;
    if (p.phase === 'clawed') state = 'clawed';
    else if (p.phase === 'swept') state = 'swept';
    else if (p.phase === 'done') state = flag === 'DURESS' ? 'missed' : 'settled';
    else if (flag === 'DURESS') state = now >= p.unlockAt ? 'missed' : now >= clawbackAt ? 'due' : 'scheduled';
    else state = isTainted(view, p) ? 'tainted' : 'watching';
    return { p, flag, state, clawbackAt };
  });
}

/** Alarms that need the guardian: open DURESS withdrawals. */
export const openAlarms = (rows: Row[]) => rows.filter((r) => r.state === 'scheduled' || r.state === 'due');
export const sweepable = (rows: Row[]) => rows.filter((r) => r.state === 'tainted');

/** How long before unlockAt the guardian app claws back: late, so the attacker stays unaware for most of the window. */
export function leadFor(delaySecs: number): number {
  return delaySecs >= 3_600 ? 900 : Math.max(30, Math.round(delaySecs / 7.5));
}

/**
 * On chain a clawback must also be proved, balanced and included before unlockAt (the
 * contract checks block time), so it starts at least five minutes before the unlock.
 */
export const CHAIN_MIN_LEAD = 300;
export function chainLead(delaySecs: number): number {
  return Math.max(leadFor(delaySecs), CHAIN_MIN_LEAD);
}
