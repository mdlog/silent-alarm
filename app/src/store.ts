// App state: one small external store, read through useSyncExternalStore.
// Vault objects mutate themselves (each keeps its last indexer read); the store
// bumps `rev` after every call and every clock tick so screens re-read.
// The app runs on chain only (Preview by default), through the 1AM wallet.
import { useEffect, useSyncExternalStore } from 'react';
import { errorMessage } from './lib/format';
import { classify } from './vault/guardian';
import type { CallStage, Circuit, TxEvent, VaultClient } from './vault/types';
import { isDisconnected, type WalletSession } from './vault/wallet';

export type ToastKind = 'ok' | 'fail' | 'alarm' | 'info';
export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
}

/**
 * Guardian setup output, kept until the owner deploys. The bundle and name survive a
 * reload (they hold no secret); the PINs live only in memory and are shown once.
 */
export interface PendingGuardian {
  name: string;
  bundleText: string;
  pins: { normal: string; duress: [string, string, string] } | null;
}

export interface WalletUi {
  open: boolean;
  /** connecting: waiting for 1AM's approval; opening: unlocking the key store; confirm: a new key store wants the passphrase again. */
  step: 'idle' | 'connecting' | 'opening' | 'confirm';
  error: string | null;
}

interface State {
  /** This account's vaults, loaded when the key store is unlocked. */
  chain: VaultClient[];
  /** Every call made from this browser, newest first. Kept across reloads: it becomes judges/onchain.json. */
  events: TxEvent[];
  stages: Record<string, CallStage>;
  toasts: Toast[];
  pendingGuardian: PendingGuardian | null;
  /** Fresh PINs from a re-arm, per vault, until the guardian has told the owner. Memory only. */
  rearmed: Record<string, FreshPins>;
  wallet: WalletSession | null;
  /** Opaque chain context (lazy module). */
  chainCtx: unknown;
  /** The header wallet menu: open or not, what it is doing, the last connect/unlock error. */
  walletUi: WalletUi;
  selected: string | null;
  rev: number;
}

const EVENTS_KEY = 'silent-alarm:events';
const SETUP_KEY = 'silent-alarm:guardian-bundle';
const MAX_EVENTS = 200;

function read<T>(key: string, check: (v: unknown) => T | null): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? check(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

const isEvent = (e: unknown): e is TxEvent =>
  !!e && typeof e === 'object' && typeof (e as TxEvent).vaultId === 'string' && typeof (e as TxEvent).circuit === 'string';

let state: State = {
  chain: [],
  events: read(EVENTS_KEY, (v) => (Array.isArray(v) ? v.filter(isEvent) : null)) ?? [],
  stages: {},
  toasts: [],
  pendingGuardian: read(SETUP_KEY, (v) => {
    const p = v as { name?: unknown; bundleText?: unknown };
    return typeof p?.name === 'string' && typeof p.bundleText === 'string' ? { name: p.name, bundleText: p.bundleText, pins: null } : null;
  }),
  rearmed: {},
  wallet: null,
  chainCtx: null,
  walletUi: { open: false, step: 'idle', error: null },
  selected: null,
  rev: 0,
};

const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch, rev: state.rev + 1 };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useStore(): State {
  return useSyncExternalStore(subscribe, () => state);
}
export const getState = () => state;

export function vaultsOf(s: State): VaultClient[] {
  return s.chain;
}

export function selectedVault(s: State): VaultClient | null {
  return s.chain.find((v) => v.id === s.selected) ?? s.chain[0] ?? null;
}

export function selectVault(id: string) {
  set({ selected: id });
}

export function addVault(v: VaultClient) {
  set({ chain: [...state.chain.filter((x) => x.id !== v.id), v], selected: v.id });
}

export function setWalletUi(patch: Partial<WalletUi>) {
  set({ walletUi: { ...state.walletUi, ...patch } });
}

export function setChain(wallet: WalletSession | null, chainCtx: unknown, vaults: VaultClient[] = []) {
  set({ wallet, chainCtx, chain: vaults });
}

/**
 * If the wallet dropped this site's session, forget it and send the user back to the
 * connect step (vaults reload from this browser after they connect and unlock again).
 */
export function walletDropped(e: unknown): boolean {
  if (!isDisconnected(e) || !state.wallet) return false;
  const name = state.wallet.name;
  set({ wallet: null, chainCtx: null, chain: [], walletUi: { open: false, step: 'idle', error: null } });
  toast('fail', `${name} disconnected`, `${errorMessage(e)} Connect ${name} again; your vaults reload after you unlock.`, 10000);
  return true;
}

export interface FreshPins {
  normal: string;
  duress: string[];
  /** The owner's new slot bundle, when this browser made it. */
  bundle?: string | null;
}

export function setRearmed(vaultId: string, p: FreshPins | null) {
  const { [vaultId]: _gone, ...rest } = state.rearmed;
  set({ rearmed: p ? { ...rest, [vaultId]: p } : rest });
}

export function setPendingGuardian(p: PendingGuardian | null) {
  try {
    if (p) localStorage.setItem(SETUP_KEY, JSON.stringify({ name: p.name, bundleText: p.bundleText }));
    else localStorage.removeItem(SETUP_KEY);
  } catch {
    /* storage full or blocked: the setup still shows in this tab */
  }
  set({ pendingGuardian: p });
}

let toastSeq = 0;
export function toast(kind: ToastKind, title: string, body?: string, ms = kind === 'fail' ? 7000 : 5000) {
  const t = { id: ++toastSeq, kind, title, body };
  set({ toasts: [...state.toasts, t] });
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== t.id) }), ms);
}
export function dismissToast(id: number) {
  set({ toasts: state.toasts.filter((x) => x.id !== id) });
}

export function bump() {
  set({});
}

/** Adds a call to the log that judges/onchain.json is exported from. */
export function recordEvent(event: TxEvent) {
  const events = [event, ...state.events].slice(0, MAX_EVENTS);
  try {
    localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
  } catch {
    /* the log still holds it for this tab */
  }
  set({ events });
}

/** Runs a vault call, tracks its stage, logs the event. Never throws. */
export async function act(vault: VaultClient, circuit: Circuit, work: () => Promise<TxEvent>): Promise<TxEvent> {
  vault.onStage = (s) => set({ stages: { ...state.stages, [vault.id]: s } });
  let event: TxEvent;
  try {
    event = await work();
  } catch (e) {
    console.error(`[silent-alarm] ${circuit} failed`, e);
    event = { vaultId: vault.id, circuit, ok: false, message: errorMessage(e), at: vault.now(), ms: 0 };
  }
  set({ stages: { ...state.stages, [vault.id]: null } });
  recordEvent(event);
  return event;
}

export function busy(s: State, vault: VaultClient | null): CallStage {
  return vault ? (s.stages[vault.id] ?? null) : null;
}

/** One clock for every countdown on screen. */
export function useTicker(ms = 1000) {
  useEffect(() => {
    const t = setInterval(bump, ms);
    return () => clearInterval(t);
  }, [ms]);
}

/** While a vault page is open: re-read every vault from the indexer, so calls made elsewhere show up. */
export function useVaultPolling(ms = 8000) {
  useEffect(() => {
    const t = setInterval(async () => {
      await Promise.all(state.chain.map((v) => v.refresh().catch(() => undefined)));
      bump();
    }, ms);
    return () => clearInterval(t);
  }, [ms]);
}

// ---- the guardian app's own behaviour ----

const inflight = new Set<string>();

/** While a guardian screen is open: claw back every DURESS withdrawal when its scheduled time (unlockAt - lead) arrives. */
export function useGuardianDaemon() {
  useEffect(() => {
    const t = setInterval(async () => {
      for (const v of state.chain) {
        if (!v.hasGuardianKey) continue;
        let view;
        try {
          view = v.view();
        } catch {
          continue;
        }
        for (const row of classify(view, (p) => v.readFlag(p), v.clawbackLead, v.now())) {
          const key = `${v.id}:${row.p.id}`;
          if (row.state !== 'due' || inflight.has(key)) continue;
          inflight.add(key);
          toast('alarm', `Scheduled clawback: withdrawal #${row.p.id}`, 'Proving the flag decrypts to DURESS…');
          const e = await act(v, 'clawback', () => v.clawback(row.p.id));
          toast(e.ok ? 'ok' : 'fail', e.ok ? 'Clawed back to recovery' : 'Clawback failed', e.message);
          if (!e.ok) setTimeout(() => inflight.delete(key), 30_000);
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, []);
}
