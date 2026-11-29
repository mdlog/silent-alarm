// The 1AM wallet through the DApp Connector API v4, adapted from the HalalProof
// client that ran on Preview. 1AM proves, balances (DUST) and submits; the app
// never sees a wallet key. Lace was dropped: its connector kept losing requests.
import type { ConnectedAPI, InitialAPI } from '@midnightntwrk/dapp-connector-api';

/** The one wallet the app connects to. */
export const ONE_AM = {
  id: 'com.midnight.1am',
  key: '1am',
  label: '1AM',
  install: 'https://chromewebstore.google.com/detail/1am/bphnkdkcnfhompoegfpgnkidcjfbojjp',
} as const;

/**
 * The Midnight network the vaults are deployed on. Preview by default: on 26 Nov 2026
 * 1AM 6.4.20 still pointed Preprod at the decommissioned rpc.preprod.midnight.network.
 * Build with VITE_NETWORK_ID=preprod to target Preprod instead.
 */
export type ChainNetworkId = 'preprod' | 'preview';
export const DEFAULT_NETWORK: ChainNetworkId = import.meta.env.VITE_NETWORK_ID === 'preprod' ? 'preprod' : 'preview';
/** Display name of DEFAULT_NETWORK. */
export const CHAIN_LABEL = DEFAULT_NETWORK === 'preprod' ? 'Preprod' : 'Preview';

/**
 * The block explorer for a network: Midnight Explorer (community-run) serves Preview at
 * preview.midnightexplorer.com, with transactions at /transactions/0x<64-hex hash>. Preprod has no
 * explorer checked here yet.
 */
export function explorerFor(network: ChainNetworkId): string | null {
  return network === 'preview' ? 'https://preview.midnightexplorer.com' : null;
}

type Connectors = Record<string, InitialAPI> | undefined;

/** The 1AM connector found in this page. */
export type WalletChoice = {
  readonly id: string;
  readonly label: string;
  /** A `data:image/…` URL, or null. Hosted icons are not loaded. */
  readonly icon: string | null;
  readonly apiVersion: string;
  readonly api: InitialAPI;
};

function version(v: unknown): [number, number, number] | null {
  const m = typeof v === 'string' ? /^(\d+)\.(\d+)\.(\d+)/.exec(v) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function newer(a: string, b: string): boolean {
  const va = version(a)!;
  const vb = version(b)!;
  for (let i = 0; i < 3; i++) if (va[i] !== vb[i]) return va[i] > vb[i];
  return false;
}

function cleanIcon(icon: unknown): string | null {
  return typeof icon === 'string' && /^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(icon) ? icon : null;
}

/**
 * 1AM's DApp Connector v4 entry in this page, or null. Matched by its rdns, or by its
 * injection key when it gives none; every other wallet is ignored. If 1AM injects more
 * than one v4 entry, the newest API version wins.
 */
export function find1AM(connectors: Connectors = (globalThis as { midnight?: Connectors }).midnight): WalletChoice | null {
  if (!connectors) return null;
  let found: WalletChoice | null = null;
  for (const [key, c] of Object.entries(connectors)) {
    if (!c || typeof c.connect !== 'function' || version(c.apiVersion)?.[0] !== 4) continue;
    if (c.rdns ? c.rdns !== ONE_AM.id : key !== ONE_AM.key) continue;
    if (found && !newer(c.apiVersion, found.apiVersion)) continue;
    found = { id: ONE_AM.id, label: ONE_AM.label, icon: cleanIcon(c.icon), apiVersion: c.apiVersion, api: c };
  }
  return found;
}

export type Dust = { readonly balance: bigint; readonly cap: bigint };

export type WalletSession = {
  readonly api: ConnectedAPI;
  readonly walletId: string;
  readonly name: string;
  readonly networkId: string;
  readonly unshieldedAddress: string;
  readonly dust: Dust | null;
};

async function readDust(api: ConnectedAPI): Promise<Dust | null> {
  try {
    return await api.getDustBalance();
  } catch {
    return null;
  }
}

/**
 * Finishes a connection that `wallet.api.connect(networkId)` started. The connect
 * call must run inside the click handler, before any await, or the pop-up is blocked.
 */
export async function openSession(wallet: WalletChoice, pending: Promise<ConnectedAPI>, networkId: ChainNetworkId): Promise<WalletSession> {
  const api = await pending;
  const status = await api.getConnectionStatus();
  if (status.status !== 'connected') throw new Error(`${wallet.label} reports the connection as closed. Connect again.`);
  if (status.networkId !== networkId) {
    throw new Error(`${wallet.label} is on the ${status.networkId} network. Switch it to ${networkId} and connect again.`);
  }
  const [{ unshieldedAddress }, dust] = await Promise.all([api.getUnshieldedAddress(), readDust(api)]);
  return { api, walletId: wallet.id, name: wallet.label, networkId: status.networkId, unshieldedAddress, dust };
}

function walletURL(field: string, value: unknown, schemes: readonly string[]): string {
  const url = typeof value === 'string' && value.trim() === value && URL.canParse(value) ? new URL(value) : null;
  if (!url || !schemes.includes(url.protocol) || !url.hostname) {
    throw new Error(`The wallet's ${field} must be a ${schemes.join(' or ')} URL with a host.`); // never echo the value: it can hold a token
  }
  return value as string;
}

/**
 * The network id and indexer the wallet points at. Like Midnight.js's dappConnectorNetwork,
 * minus the node URI: every call is submitted through the wallet, so the app never talks to
 * a node, and 1AM 6.4.x reports an empty substrateNodeUri on Preview and Preprod.
 */
export async function walletNetwork(api: Pick<ConnectedAPI, 'getConfiguration'>): Promise<{
  networkId: string;
  indexer: { queryURL: string; subscriptionURL: string };
}> {
  const { networkId, indexerUri, indexerWsUri } = await api.getConfiguration();
  if (typeof networkId !== 'string' || !networkId || networkId.trim() !== networkId) {
    throw new Error("The wallet's networkId must be a non-empty string without whitespace around it.");
  }
  return {
    networkId,
    indexer: {
      queryURL: walletURL('indexerUri', indexerUri, ['http:', 'https:']),
      subscriptionURL: walletURL('indexerWsUri', indexerWsUri, ['ws:', 'wss:']),
    },
  };
}

/**
 * True when the wallet has dropped this site's session: DApp Connector code `Disconnected`
 * anywhere on the error or its causes. 1AM does this when its active wallet, account or
 * network changes, and after 24 hours.
 */
export function isDisconnected(e: unknown): boolean {
  for (let c: unknown = e, depth = 0; c != null && depth < 5; c = (c as { cause?: unknown }).cause, depth++) {
    if ((c as { code?: unknown }).code === 'Disconnected') return true;
    if (c instanceof Error && /\bDisconnected\b.*(reconnect|Not connected)|please reconnect|Not connected to wallet/i.test(c.message)) return true;
  }
  return false;
}

export async function refreshDust(session: WalletSession): Promise<WalletSession> {
  return { ...session, dust: await readDust(session.api) };
}

/**
 * 1AM answers some refusals with a bare "Request failed" (code InternalError): when it is
 * locked, rate-limited or not on this network. Says what to check; null when the wallet
 * already said why.
 */
export function connectHint(message: string): string | null {
  if (!/^Request failed\b/i.test(message.trim())) return null;
  return `1AM did not say why. Open 1AM, unlock it, check it is on ${DEFAULT_NETWORK}, wait a few seconds, then try again.`;
}
