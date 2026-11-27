// Constructor, guardian registration and deposits.
import { ownerTagOf, pointEq, publicKey } from '@silent-alarm/crypto';
import { newVault, typePinAndWithdraw } from '../scenario';
import { VaultSimulator, pureCircuits } from '../simulator';

const dest = { bytes: new Uint8Array(32).fill(9) };

describe('constructor', () => {
  it('stores the owner tag, the four commitments, the guardian key, recovery, delay and cap', async () => {
    const f = await newVault({ register: false, delaySecs: 900n, cap: 500n });
    const l = f.sim.ledger;
    expect(l.ownerTag).toEqual(ownerTagOf(f.ownerSecret));
    expect(l.slotCommit).toEqual(f.setup.commits);
    expect(pointEq(l.guardianPk, publicKey(f.guardianSk))).toBe(true);
    expect(l.recovery).toEqual(f.recovery);
    expect(l.delay).toBe(900n);
    expect(l.cap).toBe(500n);
  });

  it('starts empty, unregistered and unfrozen', async () => {
    const l = (await newVault({ register: false })).sim.ledger;
    expect(l.guardianReady).toBe(false);
    expect(l.vaultBalance).toBe(0n);
    expect(l.outstanding).toBe(0n);
    expect(l.frozen).toBe(false);
    expect(l.taintFrom).toBe(0n);
    expect(l.pending.isEmpty()).toBe(true);
    expect(l.nextId).toBe(0n);
  });

  it.each([
    ['delay', 0n, 10n, 'delay must be positive'],
    ['cap', 900n, 0n, 'cap must be positive'],
  ])('rejects a zero %s', async (_, delaySecs, cap, msg) => {
    const f = await newVault();
    await expect(
      VaultSimulator.deploy({
        ownerTag: f.sim.ledger.ownerTag,
        commits: f.setup.commits,
        guardianPk: publicKey(f.guardianSk),
        recovery: f.recovery,
        delaySecs,
        cap,
      }),
    ).rejects.toThrow(msg);
  });

  it('the TS owner tag matches the contract pure circuit', () => {
    const secret = new Uint8Array(32).fill(3);
    expect(ownerTagOf(secret)).toEqual(pureCircuits.ownerTagOf(secret));
  });

  it('maxSkew is 600 seconds', () => {
    expect(pureCircuits.maxSkew()).toBe(600n);
  });
});

describe('registerGuardian', () => {
  it('refuses withdrawals until the guardian has proven its key', async () => {
    const f = await newVault({ register: false, deposit: 100n });
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 10n)).rejects.toThrow('guardian not registered');
  });

  it('refuses a key that is not the registered guardian key', async () => {
    const f = await newVault({ register: false });
    await expect(f.sim.call('stranger', 'registerGuardian')).rejects.toThrow('not guardian');
    expect(f.sim.ledger.guardianReady).toBe(false);
  });

  it('cannot run on the owner device (no guardian key there)', async () => {
    const f = await newVault({ register: false });
    await expect(f.sim.call('owner', 'registerGuardian')).rejects.toThrow('no guardian key on this device');
  });

  it('accepts the guardian, and accepts it again', async () => {
    const f = await newVault({ register: false });
    await f.sim.call('guardian', 'registerGuardian');
    await f.sim.call('guardian', 'registerGuardian');
    expect(f.sim.ledger.guardianReady).toBe(true);
  });
});

describe('deposit', () => {
  it('adds to the vault balance, from anyone', async () => {
    const f = await newVault();
    await f.sim.call('stranger', 'deposit', 250n);
    await f.sim.call('owner', 'deposit', 50n);
    expect(f.sim.ledger.vaultBalance).toBe(300n);
  });

  it('rejects a zero deposit', async () => {
    const f = await newVault();
    await expect(f.sim.call('stranger', 'deposit', 0n)).rejects.toThrow('amount must be positive');
  });

  it('works before guardian registration', async () => {
    const f = await newVault({ register: false });
    await f.sim.call('stranger', 'deposit', 10n);
    expect(f.sim.ledger.vaultBalance).toBe(10n);
  });
});
