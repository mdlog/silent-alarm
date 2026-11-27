// The key store holds each vault's owner secret and guardian key, encrypted with the
// passphrase. It is keyed to whichever passphrase first writes to it, so unlock must
// catch a mistyped one before that happens, and reject a wrong one after.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Level } from 'level';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { WrongPassphraseError, keyStoreLevels, unlockKeyStore, type KeyStoreOptions } from './keystore';

const P = 'Correct-Horse-Battery-71';
const Q = 'Correct-Horse-Battery-72';
const ALICE = 'mn_addr_preview1alice';
const BOB = 'mn_addr_preview1bob';
const VAULT = 'ab'.repeat(32);

let dir: string;
let opts: KeyStoreOptions;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sa-keystore-'));
  opts = { dbName: 'silent-alarm', levelFactory: (name: string) => new Level(join(dir, name), { createIfMissing: true }) };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('key-store unlock', { timeout: 60_000 }, () => {
  it('asks for a new store\'s passphrase twice and writes nothing until both match', async () => {
    expect(await unlockKeyStore(ALICE, P, undefined, opts)).toBe('confirm');
    await expect(unlockKeyStore(ALICE, P, `${P}x`, opts)).rejects.toThrow('The two passphrases differ.');
    expect(await keyStoreLevels(ALICE, opts)).toEqual({ privateState: false, signingKey: false });

    expect(await unlockKeyStore(ALICE, P, P, opts)).toBe('ok');
    expect(await keyStoreLevels(ALICE, opts)).toEqual({ privateState: true, signingKey: true });
    expect(await keyStoreLevels(BOB, opts)).toEqual({ privateState: false, signingKey: false });
  });

  it('rejects a passphrase the store was not made with, and opens with the one it was', async () => {
    await unlockKeyStore(ALICE, P, P, opts);
    const wrong = unlockKeyStore(ALICE, Q, undefined, opts);
    await expect(wrong).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(unlockKeyStore(ALICE, Q, Q, opts)).rejects.toThrow('This passphrase does not open');
    expect(await unlockKeyStore(ALICE, P, undefined, opts)).toBe('ok');
  });

  it('checks the part of the store that holds keys before it touches an empty part', async () => {
    // Written by a deploy, before the store had a signing-key part.
    const deployed = levelPrivateStateProvider({ midnightDbName: opts.dbName, accountId: ALICE, privateStoragePasswordProvider: () => P, levelFactory: opts.levelFactory });
    await deployed.forContract(VAULT).set('owner', { secret: 1n });
    expect(await keyStoreLevels(ALICE, opts)).toEqual({ privateState: true, signingKey: false });

    await expect(unlockKeyStore(ALICE, Q, undefined, opts)).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(await keyStoreLevels(ALICE, opts)).toEqual({ privateState: true, signingKey: false });
    expect(await unlockKeyStore(ALICE, P, undefined, opts)).toBe('ok');
  });
});
