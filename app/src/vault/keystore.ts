// The key store holds each vault's owner secret and guardian key in this browser, encrypted
// with the passphrase. Midnight.js keys it to whichever passphrase first writes to it, which in
// this app is the deploy or the guardian join, long after unlock. On 27 Nov 2026 a passphrase
// that differed from the intended one got through unlock that way, and the vault's keys were
// lost to this browser. So unlock settles the passphrase itself: a new store takes it only
// typed twice, and an existing store must open with it before unlock counts as done.
import { DEFAULT_CONFIG, levelPrivateStateProvider, type LevelFactory } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { Level } from 'level';

/** The browser database Midnight.js keeps this app's key store in. */
export const KEY_STORE_DB = 'silent-alarm';

export interface KeyStoreOptions {
  dbName: string;
  /** Where the store lives. Default: the same IndexedDB / LevelDB that Midnight.js opens. */
  levelFactory?: LevelFactory;
}

/** Which of the store's two parts hold anything for this account. */
export interface KeyStoreLevels {
  privateState: boolean;
  signingKey: boolean;
}

export class WrongPassphraseError extends Error {}

// A well-formed address no vault has: reading it touches a part of the store without finding anything.
const PROBE = '00'.repeat(32);

// Midnight.js 5.0.1 scopes each part per account as `<part>:<first 32 hex of sha256(account)>`.
// If that ever changes, a store reads as new here and unlock asks to confirm the passphrase,
// but the check in unlockKeyStore still goes through Midnight.js and still rejects a wrong one.
async function scoped(part: string, accountId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accountId)));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${part}:${hex.slice(0, 32)}`;
}

export async function keyStoreLevels(accountId: string, { dbName, levelFactory }: KeyStoreOptions): Promise<KeyStoreLevels> {
  const db = levelFactory ? levelFactory(dbName) : new Level(dbName, { createIfMissing: true });
  await db.open();
  try {
    const holds = async (part: string) => {
      const sub = db.sublevel(await scoped(part, accountId), { valueEncoding: 'utf-8' });
      for await (const key of sub.keys({ limit: 1 })) return key !== undefined;
      return false;
    };
    return {
      privateState: await holds(DEFAULT_CONFIG.privateStateStoreName),
      signingKey: await holds(DEFAULT_CONFIG.signingKeyStoreName),
    };
  } finally {
    await db.close();
  }
}

const isWrongKey = (e: unknown) => (e as { reason?: unknown } | null)?.reason === 'wrong-key';

/**
 * Settles the passphrase for this account's store before anything is written with it.
 * - New store, no `confirm` yet: returns 'confirm' and writes nothing.
 * - New store: `confirm` must equal `passphrase`; then the store is keyed to it.
 * - Existing store: the passphrase must open it (`confirm` is ignored), else WrongPassphraseError.
 */
export async function unlockKeyStore(
  accountId: string,
  passphrase: string,
  confirm: string | undefined,
  opts: KeyStoreOptions = { dbName: KEY_STORE_DB },
): Promise<'ok' | 'confirm'> {
  const levels = await keyStoreLevels(accountId, opts);
  if (!levels.privateState && !levels.signingKey) {
    if (confirm === undefined) return 'confirm';
    if (confirm !== passphrase) throw new Error('The two passphrases differ.');
  }
  const store = levelPrivateStateProvider({
    midnightDbName: opts.dbName,
    accountId,
    privateStoragePasswordProvider: () => passphrase,
    levelFactory: opts.levelFactory,
  });
  const read = {
    privateState: () => store.forContract(PROBE).get('owner'),
    signingKey: () => store.getSigningKey(PROBE),
  };
  // Reading a part keys it to this passphrase if it is empty, so the part that already holds keys goes first.
  const order = levels.signingKey && !levels.privateState ? (['signingKey', 'privateState'] as const) : (['privateState', 'signingKey'] as const);
  try {
    for (const part of order) await read[part]();
  } catch (e) {
    if (isWrongKey(e))
      throw new WrongPassphraseError(
        'This passphrase does not open the vault keys this browser holds for this account. Use the one you chose the first time you unlocked here.',
        { cause: e },
      );
    throw e;
  }
  return 'ok';
}
