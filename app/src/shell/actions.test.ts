import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { decodeBundle, encodeBundle } from '../lib/bundle';
import { toUnits } from '../lib/format';
import { getState, setChain, setPendingGuardian, setRearmed } from '../store';
import { VaultNotOpenYet } from '../vault/errors';
import { deploySimVault } from '../vault/sim';
import type { VaultClient } from '../vault/types';
import { deployFromPolicy, openByAddress, parsePolicy, rearmVault } from './actions';

// The chain module needs a 1AM wallet; these tests stand in for it with vaults that
// exist only when a test gives them slot commitments.
type Saved = { address: string; name: string; roles: string[] };
const fake = vi.hoisted(() => ({
  saved: [] as Saved[],
  stash: null as bigint | null,
  vaults: {} as Record<string, Uint8Array[]>,
  joined: [] as string[],
  deploy: (async () => ({ address: 'none' })) as () => Promise<{ address: string; txHash?: string; block?: number }>,
}));
vi.mock('../vault/chain', () => ({
  lastRearmBundle: null,
  stashGuardianKey: (sk: bigint) => {
    fake.stash = sk;
  },
  stashedGuardianKey: () => fake.stash,
  holdsGuardianKeyFor: () => fake.stash !== null,
  savedVaults: () => fake.saved,
  // Like the real one, it saves the vault as soon as the deploy is final, before the indexer wait.
  deployVault: async () => {
    const save = (address: string) => fake.saved.push({ address, name: 'Mum', roles: ['owner'] });
    try {
      const r = await fake.deploy();
      save(r.address);
      return r;
    } catch (e) {
      if (e && typeof e === 'object' && 'address' in e) save(String(e.address));
      throw e;
    }
  },
  joinAsGuardian: async (_ctx: unknown, address: string, name: string) => {
    fake.joined.push(address);
    fake.stash = null;
    const known = fake.saved.find((v) => v.address === address);
    fake.saved = [...fake.saved.filter((v) => v.address !== address), { address, name, roles: [...(known?.roles ?? []), 'guardian'] }];
  },
  openVault: async (_ctx: unknown, saved: Saved) => {
    if (!(saved.address in fake.vaults)) throw new Error(`The indexer does not know vault ${saved.address} yet.`);
    return { id: saved.address, name: saved.name, hasGuardianKey: saved.roles.includes('guardian'), view: () => ({ slotCommit: fake.vaults[saved.address] }) };
  },
}));

const pk = publicKey(sampleScalar());
const setup = makeVaultSetup({ pk });
const ok = {
  name: 'Mum',
  bundleText: encodeBundle({ guardianPk: pk, commits: setup.commits, bundles: setup.bundles }),
  recovery: 'ab'.repeat(32),
  delaySecs: 900,
  cap: '100',
  deposit: '',
};

describe('policy form', () => {
  it('turns the form into deploy input', () => {
    expect(parsePolicy(ok)).toMatchObject({ name: 'Mum', delaySecs: 900, cap: 100_000_000n, deposit: 0n });
    expect(parsePolicy({ ...ok, deposit: '5' }).deposit).toBe(5_000_000n);
    expect(parsePolicy(ok).recovery).toEqual(new Uint8Array(32).fill(0xab));
  });
  it('rejects junk with a message a person can act on', () => {
    expect(() => parsePolicy({ ...ok, cap: '0' })).toThrow('The cap must be positive.');
    expect(() => parsePolicy({ ...ok, deposit: 'abc' })).toThrow('Enter an amount like 250 or 12.5');
    expect(() => parsePolicy({ ...ok, bundleText: 'nope' })).toThrow('not JSON');
    expect(() => parsePolicy({ ...ok, recovery: 'xyz' })).toThrow();
  });
});

const waiting = () => setPendingGuardian({ name: 'Mum', pins: null, bundleText: ok.bundleText });

beforeEach(() => {
  Object.assign(fake, { saved: [], stash: null, vaults: {}, joined: [] });
  setChain({ name: '1AM' } as never, { session: {} }, []);
  setPendingGuardian(null);
});

describe('open by address', () => {
  it('joins as guardian a vault deployed from the waiting bundle, then clears the setup', async () => {
    fake.stash = 1n;
    waiting();
    fake.vaults.mine = setup.commits;
    const v = await openByAddress(' mine ');
    expect(fake.joined).toEqual(['mine']);
    expect(v.hasGuardianKey).toBe(true);
    expect(getState().pendingGuardian).toBeNull();
  });
  it('opens a vault from another bundle read-only and keeps the waiting key and setup', async () => {
    fake.stash = 1n;
    waiting();
    fake.vaults.other = makeVaultSetup({ pk }).commits;
    const v = await openByAddress('other');
    expect(fake.joined).toEqual([]);
    expect(v.hasGuardianKey).toBe(false);
    expect(fake.stash).toBe(1n);
    expect(getState().pendingGuardian?.name).toBe('Mum');
  });
  it('keeps the waiting key and setup when the address opens no vault', async () => {
    fake.stash = 1n;
    waiting();
    await expect(openByAddress('missing')).rejects.toThrow('does not know vault missing');
    expect(fake.joined).toEqual([]);
    expect(fake.stash).toBe(1n);
    expect(getState().pendingGuardian?.name).toBe('Mum');
  });
  it('does not join with a key left over when no setup is waiting', async () => {
    fake.stash = 1n;
    fake.vaults.mine = setup.commits;
    const v = await openByAddress('mine');
    expect(fake.joined).toEqual([]);
    expect(v.hasGuardianKey).toBe(false);
  });
});

describe('deploy from the policy form', () => {
  it('reports a final deploy the indexer has not shown yet by its address, and logs it', async () => {
    fake.deploy = async () => {
      throw new VaultNotOpenYet('v1', 'Vault v1 is deployed, but the indexer has not shown it.', 'tx1', 7);
    };
    const err = await deployFromPolicy(ok, () => {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VaultNotOpenYet);
    expect((err as VaultNotOpenYet).address).toBe('v1');
    expect(getState().events[0]).toMatchObject({ vaultId: 'v1', circuit: 'deploy', ok: true, txHash: 'tx1', block: 7 });
  });
  it('reports a deployed vault it cannot open yet by its address', async () => {
    fake.deploy = async () => ({ address: 'v2', txHash: 'tx2' });
    const err = await deployFromPolicy(ok, () => {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VaultNotOpenYet);
    expect((err as VaultNotOpenYet).address).toBe('v2');
    expect((err as Error).message).toContain('does not know vault v2');
  });
  it('refuses a second deploy while one is running', async () => {
    let finish!: (r: { address: string }) => void;
    fake.deploy = () => new Promise((r) => (finish = r));
    fake.vaults.v3 = setup.commits;
    const first = deployFromPolicy(ok, () => {});
    await expect(deployFromPolicy(ok, () => {})).rejects.toThrow('A deploy is already running');
    finish({ address: 'v3' });
    await expect(first).resolves.toMatchObject({ id: 'v3' });
    fake.deploy = async () => ({ address: 'v4' });
    fake.vaults.v4 = setup.commits;
    await expect(deployFromPolicy(ok, () => {})).resolves.toMatchObject({ id: 'v4' });
  });
});

describe('re-arm', () => {
  it('keeps the fresh PINs for the vault until the guardian has told the owner', async () => {
    const sk = sampleScalar();
    const s = makeVaultSetup({ pk: publicKey(sk) });
    const vault: VaultClient = await deploySimVault({
      name: 't',
      guardianSk: sk,
      pins: s.pins,
      bundle: decodeBundle(encodeBundle({ guardianPk: publicKey(sk), commits: s.commits, bundles: s.bundles })),
      recovery: new Uint8Array(32).fill(7),
      delaySecs: 3_600,
      cap: toUnits('100'),
    });
    await vault.deposit(toUnits('50'));
    await vault.registerGuardian();
    await vault.withdraw(s.pins.duress[0], new Uint8Array(32).fill(1), 1n);
    await vault.clawback(vault.view().pending[0].id);
    const e = await rearmVault(vault);
    expect(e.ok).toBe(true);
    const fresh = getState().rearmed[vault.id];
    expect(fresh?.duress).toHaveLength(3);
    expect(fresh?.normal).toMatch(/^\d{6}$/);
    setRearmed(vault.id, null);
    expect(getState().rearmed[vault.id]).toBeUndefined();
  });
});
