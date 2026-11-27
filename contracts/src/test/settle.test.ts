// sweep, finalize and rearm: how pending withdrawals settle around a freeze.
import { makeVaultSetup, publicKey } from '@silent-alarm/crypto';
import { type VaultFixture, newVault, pendingIds, typePinAndWithdraw } from '../scenario';
import { Phase } from '../simulator';

const dest = { bytes: new Uint8Array(32).fill(9) };
const DELAY = 900;
let f: VaultFixture;

beforeEach(async () => {
  f = await newVault({ delaySecs: BigInt(DELAY), cap: 1_000n, deposit: 2_000n });
});

describe('finalize', () => {
  beforeEach(async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // id 0
  });

  it('refuses while time-locked', async () => {
    await expect(f.sim.call('stranger', 'finalize', 0n)).rejects.toThrow('still time-locked');
  });

  it('refuses one second before unlockAt', async () => {
    f.sim.now = Number(f.sim.ledger.pending.lookup(0n).unlockAt) - 1;
    await expect(f.sim.call('stranger', 'finalize', 0n)).rejects.toThrow('still time-locked');
  });

  it('releases at exactly unlockAt, from anyone, and settles the books', async () => {
    f.sim.now = Number(f.sim.ledger.pending.lookup(0n).unlockAt);
    await f.sim.call('stranger', 'finalize', 0n);
    const l = f.sim.ledger;
    expect(l.pending.lookup(0n).phase).toBe(Phase.done);
    expect(l.outstanding).toBe(0n);
    expect(l.vaultBalance).toBe(1_900n);
  });

  it('a duress withdrawal nobody claws back still settles (guardian offline)', async () => {
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 50n); // id 1
    f.sim.advance(DELAY + 400);
    await f.sim.call('stranger', 'finalize', 1n);
    expect(f.sim.ledger.pending.lookup(1n).phase).toBe(Phase.done);
  });

  it('refuses to finalize twice', async () => {
    f.sim.advance(DELAY + 400);
    await f.sim.call('stranger', 'finalize', 0n);
    await expect(f.sim.call('stranger', 'finalize', 0n)).rejects.toThrow('withdrawal already settled');
  });

  it('refuses an unknown id', async () => {
    await expect(f.sim.call('stranger', 'finalize', 9n)).rejects.toThrow('no such withdrawal');
  });

  it('refuses a clawed withdrawal', async () => {
    await typePinAndWithdraw(f.sim, f.pins.duress[1], dest, 50n); // id 1
    await f.sim.call('guardian', 'clawback', 1n);
    f.sim.advance(DELAY + 400);
    await expect(f.sim.call('stranger', 'finalize', 1n)).rejects.toThrow('withdrawal already settled');
  });

  it('refuses a tainted withdrawal in a frozen vault', async () => {
    await typePinAndWithdraw(f.sim, f.pins.duress[1], dest, 50n); // id 1, same window as id 0
    await f.sim.call('guardian', 'clawback', 1n);
    f.sim.advance(DELAY + 400);
    await expect(f.sim.call('stranger', 'finalize', 0n)).rejects.toThrow('tainted: frozen vault');
  });

  it('releases an older, untainted withdrawal even in a frozen vault', async () => {
    f.sim.advance(DELAY + 400); // id 0 started well before the attack and has unlocked
    await typePinAndWithdraw(f.sim, f.pins.duress[1], dest, 50n); // id 1
    await f.sim.call('guardian', 'clawback', 1n);
    await f.sim.call('stranger', 'finalize', 0n);
    expect(f.sim.ledger.pending.lookup(0n).phase).toBe(Phase.done);
  });
});

describe('sweep', () => {
  it('needs a frozen vault', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n);
    await expect(f.sim.call('guardian', 'sweep', 0n)).rejects.toThrow('vault not frozen');
  });

  it('needs the guardian', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // 0
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 100n); // 1
    await f.sim.call('guardian', 'clawback', 1n);
    await expect(f.sim.call('stranger', 'sweep', 0n)).rejects.toThrow('not guardian');
  });

  it('sends a tainted NORMAL withdrawal to recovery without decrypting it', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // 0
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 200n); // 1
    await f.sim.call('guardian', 'clawback', 1n);
    await f.sim.call('guardian', 'sweep', 0n);
    const l = f.sim.ledger;
    expect(l.pending.lookup(0n).phase).toBe(Phase.swept);
    expect(l.outstanding).toBe(0n);
    expect(l.vaultBalance).toBe(1_700n);
  });

  it('works after unlockAt too (a frozen vault holds tainted funds)', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // 0
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 200n); // 1
    await f.sim.call('guardian', 'clawback', 1n);
    f.sim.advance(DELAY * 3);
    await f.sim.call('guardian', 'sweep', 0n);
    expect(f.sim.ledger.pending.lookup(0n).phase).toBe(Phase.swept);
  });

  it('refuses an untainted, older withdrawal', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // 0
    f.sim.advance(DELAY + 100);
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 200n); // 1
    await f.sim.call('guardian', 'clawback', 1n);
    await expect(f.sim.call('guardian', 'sweep', 0n)).rejects.toThrow('not tainted');
  });

  it('refuses a settled withdrawal', async () => {
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 200n); // 0
    await f.sim.call('guardian', 'clawback', 0n);
    await expect(f.sim.call('guardian', 'sweep', 0n)).rejects.toThrow('withdrawal already settled');
  });
});

describe('rearm', () => {
  const freezeAndClear = async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // 0
    await typePinAndWithdraw(f.sim, f.pins.duress[2], dest, 100n); // 1
    await f.sim.call('guardian', 'clawback', 1n);
    await f.sim.call('guardian', 'sweep', 0n);
  };
  const newPins = { normal: '555555', duress: ['666666', '777777', '888888'] as [string, string, string] };

  it('needs a frozen vault', async () => {
    await expect(f.sim.call('guardian', 'rearm', f.setup.commits)).rejects.toThrow('vault not frozen');
  });

  it('needs every pending withdrawal settled first', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // 0
    await typePinAndWithdraw(f.sim, f.pins.duress[2], dest, 100n); // 1
    await f.sim.call('guardian', 'clawback', 1n);
    expect(pendingIds(f.sim)).toEqual([0n]);
    await expect(f.sim.call('guardian', 'rearm', f.setup.commits)).rejects.toThrow('settle pending withdrawals first');
  });

  it('needs the guardian', async () => {
    await freezeAndClear();
    await expect(f.sim.call('stranger', 'rearm', f.setup.commits)).rejects.toThrow('not guardian');
  });

  it('installs fresh slots and unfreezes: old PINs fail, new PINs work', async () => {
    await freezeAndClear();
    const fresh = makeVaultSetup({ pk: publicKey(f.guardianSk), pins: newPins });
    await f.sim.call('guardian', 'rearm', fresh.commits);
    const l = f.sim.ledger;
    expect(l.frozen).toBe(false);
    expect(l.taintFrom).toBe(0n);
    expect(l.slotCommit).toEqual(fresh.commits);
    f.sim.setPrivateState('owner', { ...f.sim.privateState('owner'), bundles: fresh.bundles });
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n)).rejects.toThrow('wrong PIN');
    await typePinAndWithdraw(f.sim, newPins.normal, dest, 1n);
    expect(pendingIds(f.sim)).toEqual([2n]);
  });
});
