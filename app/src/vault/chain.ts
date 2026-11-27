// On-chain mode (Preview by default, see DEFAULT_NETWORK): vault.compact through Midnight.js 5.0.1 and the 1AM wallet.
// Loaded lazily (its own chunk) only when someone switches to on-chain mode.
//
// Devices and keys:
//   owner browser    -> private state 'owner'    { ownerSecret, bundles }
//   guardian browser -> private state 'guardian' { guardianSk }
// Both are kept in the encrypted IndexedDB store (level private state provider),
// scoped to the wallet account and the contract address.
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import {
  type Ledger9ContractProviders,
  type Ledger9FoundContract,
  deployContract,
  findDeployedContract,
} from '@midnight-ntwrk/midnight-js-contracts';
import {
  dappConnectorProofProvider,
  dappConnectorWalletProviders,
} from '@midnight-ntwrk/midnight-js-dapp-connector-proof-provider';
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { CostModel } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import type { MidnightProvider, ProofProvider, WalletProvider } from '@midnight-ntwrk/midnight-js-types';
import { validatePassword } from '@midnight-ntwrk/midnight-js-utils';
import { makeVaultSetup, ownerTagOf, publicKey, randomBytes, readFlag, selectBundle } from '@silent-alarm/crypto';
import { Contract, ledger } from '@contract/managed/vault/contract/index.js';
import { UNLOCK_MARGIN } from '@contract/scenario';
import { type VaultPrivateState, witnesses } from '@contract/witnesses';
import { type OwnerBundle, encodeBundle } from '../lib/bundle';
import { errorMessage } from '../lib/format';
import { walletDropped } from '../store';
import { VaultNotOpenYet } from './errors';
import { chainLead } from './guardian';
import { retryWhileNotFound, waitForContractState } from './indexer';
import { KEY_STORE_DB } from './keystore';
import { checkProofServer, savedProofServer, saveProofServer } from './prover';
import type { CallStage, Circuit, PendingView, TxEvent, VaultClient, VaultView } from './types';
import { PHASES } from './types';
import { walletNetwork, type WalletSession } from './wallet';

type VaultContract = Contract<VaultPrivateState>;
type Providers = Ledger9ContractProviders<VaultContract>;
type CircuitId = Parameters<Providers['zkConfigProvider']['getZKIR']>[0];
type Handle = Ledger9FoundContract<VaultContract>;
type Role = 'owner' | 'guardian';

const ZK_PATH = 'zk/vault';
const TTL_SECONDS = 15 * 60;
const STORE = 'silent-alarm:vaults:';
const PENDING_GUARDIAN = 'silent-alarm:guardian-setup';

export interface ChainContext {
  session: WalletSession;
  providers: Providers;
  compiledContract: CompiledContract.CompiledContract<VaultContract, VaultPrivateState>;
  networkId: string;
  onStage: (s: CallStage) => void;
  /** The proof server proofs go to, or null when the wallet proves them. */
  proofServer: string | null;
  /** Switches where proofs are made; checks the server answers first. */
  setProofServer: (url: string | null) => Promise<void>;
}

export function checkPassphrase(passphrase: string): void {
  validatePassword(passphrase);
}

/** Builds the providers over a connected wallet session; nothing is sent yet. */
export async function openChain(session: WalletSession, passphrase: string): Promise<ChainContext> {
  validatePassword(passphrase);
  const api = session.api;
  // Endpoints come from the wallet (1AM hands out its gateway indexer; Preprod's public one is gone).
  const network = await walletNetwork(api);
  const zkBase = new URL(`${import.meta.env.BASE_URL}${ZK_PATH}`, window.location.origin).href;
  const zkConfigProvider = new FetchZkConfigProvider<CircuitId>(zkBase, { fetchFunc: fetch.bind(window) });
  const [walletProver, wallet] = await Promise.all([
    dappConnectorProofProvider(api, zkConfigProvider, CostModel.initialCostModel()),
    dappConnectorWalletProviders(api),
  ]);
  const ctx = {} as ChainContext;
  const say = (s: CallStage) => ctx.onStage(s);
  // Every contract handle holds this one object, so switching provers needs no reload.
  let prover: ProofProvider = walletProver;
  const proving: ProofProvider = {
    supportedEras: walletProver.supportedEras,
    proveTx: (tx, config) => {
      say('proving');
      return prover.proveTx(tx, config);
    },
  };
  const useProver = (url: string | null) => {
    prover = url ? httpClientProofProvider({ url, zkConfigProvider }) : walletProver;
    ctx.proofServer = url;
  };
  const setProofServer = async (url: string | null) => {
    if (url) await checkProofServer(url);
    useProver(url);
    saveProofServer(url);
  };
  const signing: WalletProvider = {
    supportedEras: wallet.walletProvider.supportedEras,
    balanceTx: (tx, ttl) => {
      say('signing');
      return wallet.walletProvider.balanceTx(tx, ttl);
    },
    getCoinPublicKey: () => wallet.walletProvider.getCoinPublicKey(),
    getEncryptionPublicKey: () => wallet.walletProvider.getEncryptionPublicKey(),
  };
  const submitting: MidnightProvider = {
    supportedEras: wallet.midnightProvider.supportedEras,
    submitTx: (tx) => {
      say('submitting');
      return wallet.midnightProvider.submitTx(tx);
    },
  };
  Object.assign(ctx, {
    session,
    networkId: network.networkId,
    onStage: () => {},
    proofServer: null,
    setProofServer,
    compiledContract: CompiledContract.make<VaultContract>('vault', Contract).pipe(
      CompiledContract.withWitnesses(witnesses),
      CompiledContract.withCompiledFileAssets(ZK_PATH),
    ),
    providers: {
      privateStateProvider: levelPrivateStateProvider<Role, VaultPrivateState>({
        midnightDbName: KEY_STORE_DB,
        accountId: session.unshieldedAddress,
        privateStoragePasswordProvider: () => passphrase,
      }),
      publicDataProvider: indexerPublicDataProvider(network.indexer),
      zkConfigProvider,
      proofProvider: proving,
      walletProvider: signing,
      midnightProvider: submitting,
      config: { networkId: network.networkId, ttlSeconds: TTL_SECONDS },
    } as Providers,
  });
  // The proof server chosen last time. Never fall back to the wallet's prover on our own:
  // that would send the PIN somewhere the user chose not to. If it is down, proving fails and says so.
  useProver(savedProofServer());
  return ctx;
}

export { parseUserAddress } from '../lib/address';
export { unlockKeyStore } from './keystore';

// ---- vaults this browser knows, per wallet account ----

export interface SavedVault {
  address: string;
  name: string;
  roles: Role[];
}

export function savedVaults(session: WalletSession): SavedVault[] {
  try {
    return JSON.parse(localStorage.getItem(STORE + session.unshieldedAddress) ?? '[]');
  } catch {
    return [];
  }
}

function saveVault(session: WalletSession, v: SavedVault): void {
  const all = savedVaults(session).filter((x) => x.address !== v.address);
  localStorage.setItem(STORE + session.unshieldedAddress, JSON.stringify([...all, v]));
}

// ---- guardian setup before the vault exists ----
// The guardian key is generated before the owner deploys. Until the guardian
// joins the deployed vault it waits here; joining moves it into the encrypted
// private-state store and deletes this copy.

export function stashGuardianKey(sk: bigint): void {
  localStorage.setItem(PENDING_GUARDIAN, sk.toString(16));
}

export function stashedGuardianKey(): bigint | null {
  const v = localStorage.getItem(PENDING_GUARDIAN);
  return v ? BigInt(`0x${v}`) : null;
}

/** True when this browser holds the guardian key for this vault (a one-browser test run). */
export function holdsGuardianKeyFor(guardianPk: { x: bigint; y: bigint }): boolean {
  const sk = stashedGuardianKey();
  if (sk === null) return false;
  const pk = publicKey(sk);
  return pk.x === guardianPk.x && pk.y === guardianPk.y;
}

// ---- deploy and join ----

async function track<T>(ctx: ChainContext, onStage: (s: CallStage) => void, work: () => Promise<T>): Promise<T> {
  ctx.onStage = onStage;
  onStage('building');
  try {
    return await work();
  } finally {
    onStage(null);
    ctx.onStage = () => {};
  }
}

export interface DeployInput {
  name: string;
  bundle: OwnerBundle;
  recovery: Uint8Array;
  delaySecs: number;
  cap: bigint;
}

/** Owner: deploy a vault from the guardian's setup bundle. Returns its address and the deploy transaction. */
export async function deployVault(
  ctx: ChainContext,
  input: DeployInput,
  onStage: (s: CallStage) => void,
): Promise<{ address: string; txHash?: string; block?: number }> {
  const ownerSecret = randomBytes(32);
  const deployed = await track(ctx, onStage, () =>
    deployContract(ctx.providers, {
      compiledContract: ctx.compiledContract,
      privateStateId: 'owner',
      initialPrivateState: { ownerSecret, bundles: input.bundle.bundles },
      args: [
        ownerTagOf(ownerSecret),
        input.bundle.commits,
        input.bundle.guardianPk,
        { bytes: input.recovery },
        BigInt(input.delaySecs),
        input.cap,
      ],
    }),
  );
  const tx = (deployed as { deployTxData: { public: { contractAddress: string; txHash?: string; txId?: string; blockHeight?: number } } }).deployTxData
    .public;
  const address = tx.contractAddress;
  const txHash = tx.txHash ?? tx.txId;
  saveVault(ctx.session, { address, name: input.name, roles: ['owner'] });
  // The deploy is final, but the wallet's indexer can lag it; every step after this reads the state.
  try {
    await waitForContractState((a) => ctx.providers.publicDataProvider.queryContractState(a), address);
  } catch (x) {
    throw new VaultNotOpenYet(address, errorMessage(x), txHash, tx.blockHeight);
  }
  return { address, txHash, block: tx.blockHeight };
}

/** Guardian: take this browser's stashed key into the vault's encrypted store. */
export async function joinAsGuardian(ctx: ChainContext, address: string, name: string): Promise<void> {
  const sk = stashedGuardianKey();
  const states = ctx.providers.privateStateProvider.forContract(address);
  const held = await states.get('guardian');
  if (!held) {
    if (sk === null) throw new Error('No guardian key on this device. Run Guardian setup here first.');
    await states.set('guardian', { guardianSk: sk });
  }
  localStorage.removeItem(PENDING_GUARDIAN);
  const known = savedVaults(ctx.session).find((v) => v.address === address);
  saveVault(ctx.session, { address, name, roles: [...new Set([...(known?.roles ?? []), 'guardian' as Role])] });
}

export async function openVault(ctx: ChainContext, saved: SavedVault): Promise<ChainVaultClient> {
  const handles: Partial<Record<Role, Handle>> = {};
  const states = ctx.providers.privateStateProvider.forContract(saved.address);
  const held: Partial<Record<Role, VaultPrivateState>> = {};
  for (const role of saved.roles) {
    const s = await states.get(role);
    if (!s) continue;
    held[role] = s;
    handles[role] = (await retryWhileNotFound(() =>
      findDeployedContract(ctx.providers, {
        compiledContract: ctx.compiledContract,
        contractAddress: saved.address,
        privateStateId: role,
      }),
    )) as Handle;
  }
  const client = new ChainVaultClient(ctx, saved, handles, held);
  await client.refresh();
  return client;
}

// ---- the vault on chain ----

type CallResult = { public: { txHash?: string; txId?: string; blockHeight?: number } };

export class ChainVaultClient implements VaultClient {
  readonly network = 'chain' as const;
  readonly id: string;
  readonly name: string;
  onStage?: (s: CallStage) => void;
  private last: VaultView | null = null;

  constructor(
    private readonly ctx: ChainContext,
    saved: SavedVault,
    private readonly handles: Partial<Record<Role, Handle>>,
    private readonly held: Partial<Record<Role, VaultPrivateState>>,
  ) {
    this.id = saved.address;
    this.name = saved.name;
  }

  /** Seconds before unlockAt the guardian app claws back; follows the vault's time-lock. */
  get clawbackLead(): number {
    return chainLead(this.last?.delay ?? 86_400);
  }

  get hasOwnerKeys() {
    return !!this.handles.owner;
  }
  get hasGuardianKey() {
    return !!this.handles.guardian;
  }

  now(): number {
    return Math.floor(Date.now() / 1000);
  }

  view(): VaultView {
    if (!this.last) throw new Error('vault not loaded yet');
    return this.last;
  }

  async refresh(): Promise<VaultView> {
    const read = await this.ctx.providers.publicDataProvider.queryContractState(this.id);
    if (!read) throw new Error(`The indexer does not know vault ${this.id} yet.`);
    const state = (read as { contractState: { deserialize(m: unknown): ContractState } }).contractState.deserialize({
      v9: ContractState,
    });
    const l = ledger(state.data);
    const pending: PendingView[] = [...l.pending].map(([id, p]) => ({
      id,
      dest: p.dest.bytes,
      amount: p.amount,
      unlockAt: Number(p.unlockAt),
      phase: PHASES[p.phase],
      flag: p.flag,
    }));
    this.last = {
      address: this.id,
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
    return this.last;
  }

  private handle(prefer: Role[]): Handle {
    for (const r of prefer) if (this.handles[r]) return this.handles[r]!;
    throw new Error(`This browser holds no ${prefer.join(' or ')} key for this vault.`);
  }

  private async run(circuit: Circuit, work: () => Promise<CallResult>, okMessage: string): Promise<TxEvent> {
    const t0 = performance.now();
    try {
      // Midnight.js reads the contract's state before it proves anything, and the indexer can
      // answer that read with "no contract" for a vault it showed a moment ago (27 Nov 2026,
      // a sweep). Nothing has been proved or sent at that point, so the call is retried.
      const r = await track(this.ctx, (s) => this.onStage?.(s), () => retryWhileNotFound(work));
      await this.refresh().catch(() => undefined);
      return {
        vaultId: this.id,
        circuit,
        ok: true,
        message: okMessage,
        at: this.now(),
        txHash: r.public.txHash ?? r.public.txId,
        block: r.public.blockHeight,
        ms: performance.now() - t0,
      };
    } catch (e) {
      console.error(`[silent-alarm] ${circuit} failed`, e);
      walletDropped(e);
      return { vaultId: this.id, circuit, ok: false, message: errorMessage(e), at: this.now(), ms: performance.now() - t0 };
    }
  }

  deposit(amount: bigint) {
    return this.run('deposit', () => this.handle(['owner', 'guardian']).callTx.deposit(amount) as Promise<CallResult>, 'Deposited');
  }

  async withdraw(pin: string, dest: Uint8Array, amount: bigint) {
    const owner = this.handle(['owner']);
    const states = this.ctx.providers.privateStateProvider.forContract(this.id);
    return this.run(
      'withdraw',
      async () => {
        const ps = (await states.get('owner')) ?? this.held.owner;
        if (!ps?.bundles) throw new Error('no slot bundles on this device');
        const view = await this.refresh();
        // All four commitments are computed whatever the PIN; a wrong PIN still
        // reaches the circuit and fails there, so both paths do the same work.
        const bundle = selectBundle(ps.bundles, pin, view.slotCommit) ?? ps.bundles[0];
        await states.set('owner', { ...ps, selection: { pin, bundle } });
        try {
          const unlockAt = BigInt(this.now()) + BigInt(view.delay) + UNLOCK_MARGIN;
          return (await owner.callTx.withdraw({ bytes: dest }, amount, unlockAt)) as CallResult;
        } finally {
          const { selection: _used, ...rest } = ((await states.get('owner')) ?? ps) as VaultPrivateState;
          await states.set('owner', rest);
        }
      },
      'Sent',
    );
  }

  finalize(id: bigint) {
    return this.run('finalize', () => this.handle(['owner', 'guardian']).callTx.finalize(id) as Promise<CallResult>, `Withdrawal #${id} released`);
  }

  registerGuardian() {
    return this.run('registerGuardian', () => this.handle(['guardian']).callTx.registerGuardian() as Promise<CallResult>, 'Guardian key proven');
  }

  readFlag(p: PendingView) {
    const sk = this.held.guardian?.guardianSk;
    return sk === undefined ? null : readFlag(p.flag, sk);
  }

  clawback(id: bigint) {
    return this.run(
      'clawback',
      () => this.handle(['guardian']).callTx.clawback(id) as Promise<CallResult>,
      `Proved DURESS: #${id} clawed back to recovery, vault frozen`,
    );
  }

  sweep(id: bigint) {
    return this.run('sweep', () => this.handle(['guardian']).callTx.sweep(id) as Promise<CallResult>, `Swept tainted #${id} to recovery`);
  }

  /** Fresh PINs and templates. The new owner bundle must reach the owner's device. */
  async rearm() {
    const sk = this.held.guardian?.guardianSk;
    if (sk === undefined) throw new Error('No guardian key on this device.');
    const fresh = makeVaultSetup({ pk: publicKey(sk) });
    const event = await this.run(
      'rearm',
      () => this.handle(['guardian']).callTx.rearm(fresh.commits) as Promise<CallResult>,
      'Vault re-armed with fresh PINs',
    );
    if (!event.ok) return { event };
    lastRearmBundle = encodeBundle({ guardianPk: publicKey(sk), commits: fresh.commits, bundles: fresh.bundles });
    // A one-browser run holds the owner keys too: give them the new bundle now.
    if (this.handles.owner) await this.saveOwnerBundles(fresh.bundles).catch((e) => console.error('[silent-alarm] owner bundle update failed', e));
    return { event, pins: { normal: fresh.pins.normal, duress: [...fresh.pins.duress] } };
  }

  /** Owner: take the guardian's new bundle after a re-arm. The caller checks it fits the vault (bundleFitsVault). */
  async loadOwnerBundle(bundle: OwnerBundle): Promise<void> {
    if (!this.handles.owner) throw new Error('This browser holds no owner key for this vault.');
    await this.saveOwnerBundles(bundle.bundles);
  }

  private async saveOwnerBundles(bundles: OwnerBundle['bundles']): Promise<void> {
    const states = this.ctx.providers.privateStateProvider.forContract(this.id);
    const ps = (await states.get('owner')) ?? this.held.owner;
    if (!ps) throw new Error('No owner state on this device.');
    const next = { ...ps, bundles };
    await states.set('owner', next);
    this.held.owner = next;
  }
}

/** After a re-arm on chain, the owner bundle to hand over (shown once by the guardian screen). */
export let lastRearmBundle: string | null = null;
