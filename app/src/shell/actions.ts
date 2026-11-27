// The dashboard's chain actions: make a guardian key, deploy a vault from the policy
// form, open a vault by its address, re-arm. Only parsePolicy is pure; the chain module
// is imported lazily inside the async functions, as the pages before the dashboard did.
import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { parseUserAddress } from '../lib/address';
import { bundleFitsVault, decodeBundle, encodeBundle, type OwnerBundle } from '../lib/bundle';
import { errorMessage, toUnits } from '../lib/format';
import { act, addVault, bump, getState, recordEvent, selectVault, setChain, setPendingGuardian, setRearmed, toast } from '../store';
import { VaultNotOpenYet } from '../vault/errors';
import type { TxEvent, VaultClient } from '../vault/types';

export interface PolicyInput {
  name: string;
  bundleText: string;
  recovery: string;
  delaySecs: number;
  cap: string;
  deposit: string;
}

export interface ParsedPolicy {
  name: string;
  bundle: OwnerBundle;
  recovery: Uint8Array;
  delaySecs: number;
  cap: bigint;
  deposit: bigint;
}

/** The policy form as deploy input. Throws an Error whose message is ready to show. */
export function parsePolicy(input: PolicyInput): ParsedPolicy {
  const bundle = decodeBundle(input.bundleText);
  const recovery = parseUserAddress(input.recovery);
  const cap = toUnits(input.cap);
  if (cap <= 0n) throw new Error('The cap must be positive.');
  const deposit = input.deposit.trim() ? toUnits(input.deposit) : 0n;
  return { name: input.name, bundle, recovery, delaySecs: input.delaySecs, cap, deposit };
}

type Chain = typeof import('../vault/chain');

let chainModule: Promise<Chain> | null = null;
/** One import of the chain module, shared by calls that start together; a failed load is retried next time. */
function loadChain(): Promise<Chain> {
  chainModule ??= import('../vault/chain').catch((e: unknown) => {
    chainModule = null;
    throw e;
  });
  return chainModule;
}

async function chainAndContext(): Promise<[Chain, import('../vault/chain').ChainContext]> {
  const chain = await loadChain();
  const ctx = getState().chainCtx as import('../vault/chain').ChainContext | null;
  if (!ctx) throw new Error('Connect 1AM and unlock your vault keys first.');
  return [chain, ctx];
}

/** A fresh guardian key and four PINs. The key waits in this browser; the PINs only in memory. */
export async function generateGuardianKey(name: string): Promise<void> {
  const guardianSk = sampleScalar();
  const pk = publicKey(guardianSk);
  const setup = makeVaultSetup({ pk });
  const bundleText = encodeBundle({ guardianPk: pk, commits: setup.commits, bundles: setup.bundles });
  (await loadChain()).stashGuardianKey(guardianSk);
  setPendingGuardian({ name, pins: setup.pins, bundleText });
}

type Deployed = { address: string; txHash?: string; block?: number };
type Flight = { promise: Promise<VaultClient>; progress: string | null };
let flight: Flight | null = null;

/** The deploy this tab is running, if any. A wizard step mounted mid-deploy follows it instead of offering a second one. */
export function deployInFlight(): Flight | null {
  return flight;
}

/**
 * Deploy, record the deploy, join as guardian when this browser made the key (one-browser
 * test), make the optional first deposit, and select the new vault. One at a time per tab.
 * `onProgress` gets a line for the button while the wallet works, and null when done.
 * Once the deploy is final, any failure comes back as VaultNotOpenYet with the address,
 * so the app offers to open that vault rather than deploy another.
 */
export function deployFromPolicy(input: PolicyInput, onProgress: (msg: string | null) => void = () => {}): Promise<VaultClient> {
  if (flight) return Promise.reject(new Error('A deploy is already running. Wait for it to finish.'));
  const f: Flight = { promise: Promise.resolve(null as never), progress: 'Starting…' };
  flight = f;
  f.promise = deploy(input, (msg) => {
    f.progress = msg;
    bump();
    onProgress(msg);
  }).finally(() => {
    if (flight === f) flight = null;
    bump();
  });
  bump();
  return f.promise;
}

async function deploy(input: PolicyInput, onProgress: (msg: string | null) => void): Promise<VaultClient> {
  const p = parsePolicy(input);
  const [chain, ctx] = await chainAndContext();
  const walletName = getState().wallet?.name ?? 'your wallet';
  try {
    onProgress(`Deploying: confirm in ${walletName}…`);
    const t0 = performance.now();
    let deployed: Deployed;
    let notOpen: VaultNotOpenYet | null = null;
    try {
      deployed = await chain.deployVault(
        ctx,
        { name: p.name, bundle: p.bundle, recovery: p.recovery, delaySecs: p.delaySecs, cap: p.cap },
        (st) => onProgress(st ? `Deploy: ${st}…` : 'Deployed: waiting for the indexer…'),
      );
    } catch (x) {
      if (!(x instanceof VaultNotOpenYet)) throw x;
      deployed = notOpen = x;
    }
    const { address } = deployed;
    recordEvent({ vaultId: address, circuit: 'deploy', ok: true, message: `Deployed "${p.name}"`, at: Math.floor(Date.now() / 1000), txHash: deployed.txHash, block: deployed.block, ms: performance.now() - t0 });
    try {
      // Joining only stores the key in this browser; it needs nothing from the indexer.
      if (chain.holdsGuardianKeyFor(p.bundle.guardianPk)) await chain.joinAsGuardian(ctx, address, p.name);
      if (getState().pendingGuardian?.bundleText.trim() === input.bundleText.trim()) setPendingGuardian(null);
      if (notOpen) throw notOpen;
      const saved = () => chain.savedVaults(ctx.session).find((x) => x.address === address)!;
      let v = await chain.openVault(ctx, saved());
      if (p.deposit > 0n) {
        onProgress(`Depositing: confirm in ${walletName}…`);
        const d = await act(v, 'deposit', () => v.deposit(p.deposit));
        if (!d.ok) toast('fail', 'Deposit failed', d.message);
        v = await chain.openVault(ctx, saved());
      }
      addVault(v);
      selectVault(v.id);
      toast('ok', 'Vault deployed', v.name);
      return v;
    } catch (x) {
      throw x instanceof VaultNotOpenYet ? x : new VaultNotOpenYet(address, errorMessage(x), deployed.txHash, deployed.block);
    }
  } finally {
    onProgress(null);
  }
}

/**
 * Open a vault by its contract address. A browser holding a waiting guardian key joins it
 * as guardian only when the vault was deployed from that key's bundle; any other address
 * opens read-only and leaves the key and the setup waiting.
 */
export async function openByAddress(address: string): Promise<VaultClient> {
  const [chain, ctx] = await chainAndContext();
  const a = address.trim();
  const find = () => chain.savedVaults(ctx.session).find((v) => v.address === a);
  const known = find();
  let v = await chain.openVault(ctx, known ?? { address: a, name: 'Vault (read-only)', roles: [] });
  const pending = getState().pendingGuardian;
  if (!known?.roles.includes('guardian') && pending && chain.stashedGuardianKey() !== null) {
    if (bundleIsFor(pending.bundleText, v)) {
      await chain.joinAsGuardian(ctx, a, known?.name ?? pending.name);
      setPendingGuardian(null);
      v = await chain.openVault(ctx, find()!);
    } else {
      toast(
        'fail',
        'Not deployed from your bundle',
        'This vault was not deployed from the guardian bundle made in this browser, so it opened read-only. Check the address with the owner.',
      );
    }
  }
  const s = getState();
  setChain(s.wallet, s.chainCtx, [...s.chain.filter((x) => x.id !== v.id), v]);
  selectVault(v.id);
  return v;
}

function bundleIsFor(bundleText: string, v: VaultClient): boolean {
  try {
    return bundleFitsVault(decodeBundle(bundleText), v.view().slotCommit);
  } catch {
    return false;
  }
}

/**
 * Re-arm with fresh PINs. The PINs wait in the store, in memory only, until the guardian
 * says they told the owner: leaving the Guardian section mid-proof does not lose them.
 */
export async function rearmVault(vault: VaultClient): Promise<TxEvent> {
  let fresh: Awaited<ReturnType<VaultClient['rearm']>> | null = null;
  const e = await act(vault, 'rearm', async () => {
    fresh = await vault.rearm();
    return fresh.event;
  });
  const pins = (fresh as Awaited<ReturnType<VaultClient['rearm']>> | null)?.pins;
  if (e.ok && pins) setRearmed(vault.id, { ...pins, bundle: (await loadChain()).lastRearmBundle });
  return e;
}
