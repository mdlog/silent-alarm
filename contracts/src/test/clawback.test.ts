// clawback: only the guardian, only a proven DURESS flag, only inside the window.
import { type VaultFixture, newVault, typePinAndWithdraw } from '../scenario';
import { Phase } from '../simulator';

const dest = { bytes: new Uint8Array(32).fill(9) };
let f: VaultFixture;
let unlockAt: bigint;

beforeEach(async () => {
  f = await newVault({ delaySecs: 900n, cap: 1_000n, deposit: 2_000n });
  await typePinAndWithdraw(f.sim, f.pins.normal, dest, 100n); // id 0
  await typePinAndWithdraw(f.sim, f.pins.duress[2], dest, 250n); // id 1
  unlockAt = f.sim.ledger.pending.lookup(1n).unlockAt;
});

it('refuses anyone but the guardian', async () => {
  await expect(f.sim.call('stranger', 'clawback', 1n)).rejects.toThrow('not guardian');
});

it('cannot run on the owner device', async () => {
  await expect(f.sim.call('owner', 'clawback', 1n)).rejects.toThrow('no guardian key on this device');
});

it('refuses a NORMAL withdrawal: a false alarm cannot freeze the vault', async () => {
  await expect(f.sim.call('guardian', 'clawback', 0n)).rejects.toThrow('flag is not DURESS');
  expect(f.sim.ledger.frozen).toBe(false);
  expect(f.sim.ledger.pending.lookup(0n).phase).toBe(Phase.pending);
});

it('refuses an unknown id', async () => {
  await expect(f.sim.call('guardian', 'clawback', 7n)).rejects.toThrow('no such withdrawal');
});

it('claws a DURESS withdrawal back to recovery and freezes the vault', async () => {
  await f.sim.call('guardian', 'clawback', 1n);
  const l = f.sim.ledger;
  expect(l.pending.lookup(1n).phase).toBe(Phase.clawed);
  expect(l.frozen).toBe(true);
  expect(l.taintFrom).toBe(unlockAt - 900n);
  expect(l.outstanding).toBe(100n);
  expect(l.vaultBalance).toBe(2_000n - 250n);
});

it.each([0, 1, 2])('works for duress PIN #%i', async (k) => {
  const g = await newVault({ deposit: 100n });
  await typePinAndWithdraw(g.sim, g.pins.duress[k], dest, 10n);
  await g.sim.call('guardian', 'clawback', 0n);
  expect(g.sim.ledger.pending.lookup(0n).phase).toBe(Phase.clawed);
});

it('is open until one second before unlockAt', async () => {
  f.sim.now = Number(unlockAt) - 1;
  await f.sim.call('guardian', 'clawback', 1n);
  expect(f.sim.ledger.frozen).toBe(true);
});

it('closes at unlockAt', async () => {
  f.sim.now = Number(unlockAt);
  await expect(f.sim.call('guardian', 'clawback', 1n)).rejects.toThrow('window closed');
});

it('cannot claw back the same withdrawal twice', async () => {
  await f.sim.call('guardian', 'clawback', 1n);
  await expect(f.sim.call('guardian', 'clawback', 1n)).rejects.toThrow('withdrawal already settled');
});

it('keeps the earliest taintFrom across two clawbacks', async () => {
  f.sim.advance(120);
  await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 50n); // id 2, later start
  await f.sim.call('guardian', 'clawback', 1n);
  const first = f.sim.ledger.taintFrom;
  await expect(typePinAndWithdraw(f.sim, f.pins.duress[1], dest, 1n)).rejects.toThrow('vault frozen');
  await f.sim.call('guardian', 'clawback', 2n);
  expect(f.sim.ledger.taintFrom).toBe(first);
});

it('lowers taintFrom when a later clawback covers an earlier start', async () => {
  f.sim.advance(120);
  await typePinAndWithdraw(f.sim, f.pins.duress[0], dest, 50n); // id 2
  await f.sim.call('guardian', 'clawback', 2n);
  const later = f.sim.ledger.taintFrom;
  await f.sim.call('guardian', 'clawback', 1n);
  expect(f.sim.ledger.taintFrom).toBe(unlockAt - 900n);
  expect(f.sim.ledger.taintFrom < later).toBe(true);
});

it('refuses a withdrawal after the freeze', async () => {
  await f.sim.call('guardian', 'clawback', 1n);
  await expect(typePinAndWithdraw(f.sim, f.pins.normal, dest, 1n)).rejects.toThrow('vault frozen');
});
