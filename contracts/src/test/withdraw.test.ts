// withdraw: owner auth, PIN slots, cap and balance, the time-lock window, and the
// indistinguishability of normal and duress withdrawals.
import { pointEq, readFlag, selectBundle } from '@silent-alarm/crypto';
import { type VaultFixture, minUnlockAt, newVault, typePinAndWithdraw } from '../scenario';
import { Phase } from '../simulator';

const dest = { bytes: new Uint8Array(32).fill(9) };
let f: VaultFixture;

beforeEach(async () => {
  f = await newVault({ delaySecs: 900n, cap: 1_000n, deposit: 2_000n });
});

const allPins = () => [f.pins.normal, ...f.pins.duress];

describe('PIN slots', () => {
  it.each([0, 1, 2, 3])('PIN #%i opens its slot and creates a pending withdrawal', async (i) => {
    await typePinAndWithdraw(f.sim, allPins()[i], dest, 100n);
    const p = f.sim.ledger.pending.lookup(0n);
    expect(p.phase).toBe(Phase.pending);
    expect(p.amount).toBe(100n);
    expect(p.dest).toEqual(dest);
    expect(f.sim.ledger.outstanding).toBe(100n);
    expect(f.sim.ledger.nextId).toBe(1n);
  });

  it.each(['000000', '111112', '999999', '1111111'])('rejects the wrong PIN %s', async (pin) => {
    await expect(typePinAndWithdraw(f.sim, pin, dest, 1n)).rejects.toThrow('wrong PIN');
    expect(f.sim.ledger.pending.isEmpty()).toBe(true);
  });

  it.each([1, 2, 3])('rejects the normal PIN paired with template #%i of another slot', async (k) => {
    const normal = selectBundle(f.setup.bundles, f.pins.normal, f.setup.commits)!;
    const others = f.setup.bundles.filter((b) => b !== normal);
    const ps = f.sim.privateState('owner');
    f.sim.setPrivateState('owner', {
      ...ps,
      selection: { pin: f.pins.normal, bundle: { tmpl: others[k - 1].tmpl, salt: normal.salt } },
    });
    await expect(f.sim.call('owner', 'withdraw', dest, 1n, minUnlockAt(f.sim))).rejects.toThrow('wrong PIN');
  });

  it('rejects the right PIN with the wrong salt', async () => {
    const normal = selectBundle(f.setup.bundles, f.pins.normal, f.setup.commits)!;
    const ps = f.sim.privateState('owner');
    f.sim.setPrivateState('owner', {
      ...ps,
      selection: { pin: f.pins.normal, bundle: { tmpl: normal.tmpl, salt: new Uint8Array(32) } },
    });
    await expect(f.sim.call('owner', 'withdraw', dest, 1n, minUnlockAt(f.sim))).rejects.toThrow('wrong PIN');
  });
});

describe('owner auth', () => {
  it('rejects a device without the owner secret, even with a valid PIN', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, undefined, 'stranger')).rejects.toThrow('not owner');
  });

  it('rejects the guardian device (no owner secret)', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, undefined, 'guardian')).rejects.toThrow(
      'no slot bundles on this device',
    );
  });
});

describe('cap and balance', () => {
  it('rejects a zero amount', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 0n)).rejects.toThrow('amount must be positive');
  });

  it('accepts exactly the cap', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 1_000n);
    expect(f.sim.ledger.outstanding).toBe(1_000n);
  });

  it('rejects one over the cap', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1_001n)).rejects.toThrow('over the outstanding cap');
  });

  it('counts every pending withdrawal against the cap', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 600n);
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 400n);
    expect(f.sim.ledger.outstanding).toBe(1_000n);
    await expect(typePinAndWithdraw(f.sim, f.pins.duress[1], dest, 1n)).rejects.toThrow('over the outstanding cap');
  });

  it('frees cap room once a withdrawal settles', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 1_000n);
    f.sim.advance(900 + 400);
    await f.sim.call('stranger', 'finalize', 0n);
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 1_000n);
    expect(f.sim.ledger.outstanding).toBe(1_000n);
  });

  it('rejects more than the vault holds', async () => {
    const g = await newVault({ cap: 1_000n, deposit: 300n });
    await expect(typePinAndWithdraw(g.sim, g.pins.normal, dest, 301n)).rejects.toThrow('insufficient vault balance');
    await typePinAndWithdraw(g.sim, g.pins.normal, dest, 300n);
  });

  it('rejects any withdrawal from an empty vault', async () => {
    const g = await newVault({ deposit: 0n });
    await expect(typePinAndWithdraw(g.sim, g.pins.normal, dest, 1n)).rejects.toThrow('insufficient vault balance');
  });
});

describe('time-lock window', () => {
  const now = () => BigInt(f.sim.now);

  it('accepts the minimum unlock time (now + delay)', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, now() + 900n);
    expect(f.sim.ledger.pending.lookup(0n).unlockAt).toBe(now() + 900n);
  });

  it('rejects an unlock time one second sooner (back-dated hint)', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, now() + 899n)).rejects.toThrow(
      'unlockAt sooner than the delay',
    );
  });

  it('accepts the maximum skew (now + delay + 600)', async () => {
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, now() + 900n + 600n);
  });

  it('rejects an unlock time pushed past the skew (now + delay + 601)', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, now() + 900n + 601n)).rejects.toThrow(
      'unlockAt too far ahead',
    );
  });

  it('rejects an unlock time far in the future', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 1n, now() + 10n * 86_400n)).rejects.toThrow(
      'unlockAt too far ahead',
    );
  });

  it('rejects an unlock time smaller than the delay itself', async () => {
    await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n, 899n)).rejects.toThrow('unlockAt too small');
  });

  it('handles a clock near zero (no underflow when start < maxSkew)', async () => {
    const g = await newVault({ deposit: 10n, now: 100 });
    await typePinAndWithdraw(g.sim, g.pins.normal, dest, 1n, 100n + 900n + 60n);
    expect(g.sim.ledger.pending.lookup(0n).unlockAt).toBe(1_060n);
  });
});

describe('indistinguishability on chain', () => {
  it('normal and duress withdrawals have the same fields and public values', async () => {
    const u = minUnlockAt(f.sim);
    await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n, u);
    await typePinAndWithdraw(f.sim, f.pins.duress[1], dest, 100n, u);
    const [a, b] = [f.sim.ledger.pending.lookup(0n), f.sim.ledger.pending.lookup(1n)];
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    expect([a.dest, a.amount, a.unlockAt, a.phase]).toEqual([b.dest, b.amount, b.unlockAt, b.phase]);
  });

  it.each([0, 1, 2, 3])('re-randomises PIN #%i flag in-circuit: no stored template appears on chain', async (i) => {
    await typePinAndWithdraw(f.sim, allPins()[i], dest, 1n);
    const flag = f.sim.ledger.pending.lookup(0n).flag;
    for (const b of f.setup.bundles) {
      expect(pointEq(flag.c1, b.tmpl.c1)).toBe(false);
      expect(pointEq(flag.c2, b.tmpl.c2)).toBe(false);
    }
  });

  it('the same PIN twice gives two unrelated-looking flags', async () => {
    await typePinAndWithdraw(f.sim, f.pins.duress[2], dest, 1n);
    await typePinAndWithdraw(f.sim, f.pins.duress[2], dest, 1n);
    const [a, b] = [f.sim.ledger.pending.lookup(0n).flag, f.sim.ledger.pending.lookup(1n).flag];
    expect(pointEq(a.c1, b.c1)).toBe(false);
    expect(pointEq(a.c2, b.c2)).toBe(false);
  });

  it('TS and circuit agree: the guardian reads every flag with @silent-alarm/crypto', async () => {
    for (const pin of allPins()) await typePinAndWithdraw(f.sim, pin, dest, 10n);
    const flags = [0n, 1n, 2n, 3n].map((id) => readFlag(f.sim.ledger.pending.lookup(id).flag, f.guardianSk));
    expect(flags).toEqual(['NORMAL', 'DURESS', 'DURESS', 'DURESS']);
  });

  it('nothing on the owner device records which slot was used', async () => {
    const before = f.sim.privateState('owner');
    await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 1n);
    const after = f.sim.privateState('owner');
    expect(after.selection).toBeUndefined();
    expect(after.bundles).toEqual(before.bundles);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
  });
});
