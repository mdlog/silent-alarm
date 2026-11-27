// The dashboard's chain actions: make a guardian key, deploy a vault from the policy
// form, open a vault by its address. Only parsePolicy is pure; the chain module is
// imported lazily inside the async functions, as the pages before the dashboard did.
import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { parseUserAddress } from '../lib/address';
import { decodeBundle, encodeBundle, type OwnerBundle } from '../lib/bundle';
import { toUnits } from '../lib/format';
import { act, addVault, getState, recordEvent, selectVault, setChain, setPendingGuardian, toast } from '../store';
import type { VaultClient } from '../vault/types';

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

async function chainAndContext(): Promise<[Chain, import('../vault/chain').ChainContext]> {
  const chain = await import('../vault/chain');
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
  (await import('../vault/chain')).stashGuardianKey(guardianSk);
  setPendingGuardian({ name, pins: setup.pins, bundleText });
}

/**
 * Deploy, record the deploy, join as guardian when this browser made the key (one-browser
 * test), make the optional first deposit, and select the new vault.
 * `onProgress` gets a line for the button while the wallet works, and null when done.
 */
export async function deployFromPolicy(input: PolicyInput, onProgress: (msg: string | null) => void): Promise<VaultClient> {
  const p = parsePolicy(input);
  const [chain, ctx] = await chainAndContext();
  const walletName = getState().wallet?.name ?? 'your wallet';
  try {
    onProgress(`Deploying: confirm in ${walletName}…`);
    const t0 = performance.now();
    const { address, txHash, block } = await chain.deployVault(
      ctx,
      { name: p.name, bundle: p.bundle, recovery: p.recovery, delaySecs: p.delaySecs, cap: p.cap },
      (st) => onProgress(st ? `Deploy: ${st}…` : 'Deployed: waiting for the indexer…'),
    );
    recordEvent({ vaultId: address, circuit: 'deploy', ok: true, message: `Deployed "${p.name}"`, at: Math.floor(Date.now() / 1000), txHash, block, ms: performance.now() - t0 });
    setPendingGuardian(null);
    if (chain.holdsGuardianKeyFor(p.bundle.guardianPk)) await chain.joinAsGuardian(ctx, address, p.name);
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
    return v;
  } finally {
    onProgress(null);
  }
}

/** Open a vault by its contract address; as its guardian when this browser holds the waiting key. */
export async function openByAddress(address: string): Promise<VaultClient> {
  const [chain, ctx] = await chainAndContext();
  const a = address.trim();
  const known = chain.savedVaults(ctx.session).find((v) => v.address === a);
  if (!known?.roles.includes('guardian') && chain.stashedGuardianKey() !== null) {
    await chain.joinAsGuardian(ctx, a, known?.name ?? getState().pendingGuardian?.name ?? 'Guarded vault');
    setPendingGuardian(null);
  }
  const saved = chain.savedVaults(ctx.session).find((v) => v.address === a) ?? { address: a, name: 'Vault (read-only)', roles: [] };
  const v = await chain.openVault(ctx, saved);
  const s = getState();
  setChain(s.wallet, s.chainCtx, [...s.chain.filter((x) => x.id !== v.id), v]);
  selectVault(v.id);
  return v;
}
