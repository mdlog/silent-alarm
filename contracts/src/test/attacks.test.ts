// The threat model, as end-to-end scenarios (README "Threat model").
// The attacker holds the owner and the owner's phone, and makes them withdraw.
import { readFlag } from '@silent-alarm/crypto';
import { newVault, pendingIds, typePinAndWithdraw } from '../scenario';
import { Phase } from '../simulator';

const attacker = { bytes: new Uint8Array(32).fill(0xaa) };
const DELAY = 86_400; // the 24 h policy vault

/** Guardian app behaviour: claw back every DURESS flag, then sweep whatever is tainted. */
async function guardianResponds(f: Awaited<ReturnType<typeof newVault>>) {
  for (const id of pendingIds(f.sim)) {
    if (readFlag(f.sim.ledger.pending.lookup(id).flag, f.guardianSk) === 'DURESS') await f.sim.call('guardian', 'clawback', id);
  }
  if (!f.sim.ledger.frozen) return;
  for (const id of pendingIds(f.sim)) {
    if (f.sim.ledger.pending.lookup(id).unlockAt >= f.sim.ledger.taintFrom) await f.sim.call('guardian', 'sweep', id);
  }
}

/** What the attacker can take once every time-lock has run out. */
async function attackerCollects(f: Awaited<ReturnType<typeof newVault>>): Promise<bigint> {
  f.sim.advance(DELAY + 1_000);
  let taken = 0n;
  for (const id of pendingIds(f.sim)) {
    const p = f.sim.ledger.pending.lookup(id);
    try {
      await f.sim.call('stranger', 'finalize', id);
      if (p.dest.bytes.every((b, i) => b === attacker.bytes[i])) taken += p.amount;
    } catch {
      /* tainted or settled */
    }
  }
  return taken;
}

const policyVault = () => newVault({ delaySecs: BigInt(DELAY), cap: 1_000n, deposit: 5_000n });

it('split attack: forcing two PINs yields nothing (at least one is DURESS)', async () => {
  for (const second of [0, 1, 2]) {
    const f = await policyVault();
    await typePinAndWithdraw(f.sim, f.pins.normal, attacker, 500n);
    f.sim.advance(60);
    await typePinAndWithdraw(f.sim, f.pins.duress[second], attacker, 500n);
    await guardianResponds(f);
    expect(await attackerCollects(f)).toBe(0n);
    expect([...f.sim.ledger.pending].map(([, p]) => p.phase).sort()).toEqual([Phase.clawed, Phase.swept].sort());
  }
});

it('all four PINs forced: nothing, and nothing past the cap', async () => {
  const f = await policyVault();
  for (const pin of [f.pins.normal, ...f.pins.duress]) await typePinAndWithdraw(f.sim, pin, attacker, 250n);
  await expect(typePinAndWithdraw(f.sim, f.pins.normal, attacker, 1n)).rejects.toThrow('over the outstanding cap');
  await guardianResponds(f);
  expect(await attackerCollects(f)).toBe(0n);
});

it('one duress PIN: clawed back to recovery, attacker gets nothing', async () => {
  const f = await policyVault();
  await typePinAndWithdraw(f.sim, f.pins.duress[1], attacker, 1_000n);
  await guardianResponds(f);
  expect(await attackerCollects(f)).toBe(0n);
  expect(f.sim.ledger.vaultBalance).toBe(4_000n); // paid out to recovery
});

it('one PIN that happens to be the normal one: at most the cap, and only after the delay', async () => {
  const f = await policyVault();
  await typePinAndWithdraw(f.sim, f.pins.normal, attacker, 1_000n);
  await expect(f.sim.call('stranger', 'finalize', 0n)).rejects.toThrow('still time-locked');
  await guardianResponds(f); // nothing to see
  expect(f.sim.ledger.frozen).toBe(false);
  expect(await attackerCollects(f)).toBe(1_000n);
});

it('taint-shift attack: a far-future duress unlock time is refused', async () => {
  const f = await policyVault();
  await typePinAndWithdraw(f.sim, f.pins.normal, attacker, 500n);
  await expect(
    typePinAndWithdraw(f.sim, f.pins.duress[0], attacker, 500n, BigInt(f.sim.now) + BigInt(DELAY) + 10n * 86_400n),
  ).rejects.toThrow('unlockAt too far ahead');
});

it('back-dated hint: cannot shorten the clawback window', async () => {
  const f = await policyVault();
  await expect(
    typePinAndWithdraw(f.sim, f.pins.duress[0], attacker, 500n, BigInt(f.sim.now) + BigInt(DELAY) - 3_600n),
  ).rejects.toThrow('unlockAt sooner than the delay');
});

it('normal-PIN clawback attempt by a compromised guardian fails: no false freeze', async () => {
  const f = await policyVault();
  await typePinAndWithdraw(f.sim, f.pins.normal, { bytes: new Uint8Array(32).fill(1) }, 300n);
  await expect(f.sim.call('guardian', 'clawback', 0n)).rejects.toThrow('flag is not DURESS');
  expect(f.sim.ledger.frozen).toBe(false);
});

it('false alarm (owner slips and types a duress PIN): funds land in recovery, not lost', async () => {
  const f = await policyVault();
  await typePinAndWithdraw(f.sim, f.pins.duress[2], { bytes: new Uint8Array(32).fill(1) }, 300n);
  await guardianResponds(f);
  expect(f.sim.ledger.pending.lookup(0n).phase).toBe(Phase.clawed);
  expect(f.sim.ledger.vaultBalance).toBe(4_700n);
});

it('a stranger with stolen bundles but no owner secret cannot withdraw', async () => {
  const f = await policyVault();
  await expect(typePinAndWithdraw(f.sim, f.pins.normal, attacker, 1n, undefined, 'stranger')).rejects.toThrow('not owner');
});

it('withdrawals made before the attack still settle normally', async () => {
  const f = await policyVault();
  await typePinAndWithdraw(f.sim, f.pins.normal, { bytes: new Uint8Array(32).fill(1) }, 200n); // the owner's own, day 0
  f.sim.advance(DELAY + 400);
  await typePinAndWithdraw(f.sim, f.pins.duress[0], attacker, 500n); // the attack, day 1
  await guardianResponds(f);
  await f.sim.call('stranger', 'finalize', 0n);
  expect(f.sim.ledger.pending.lookup(0n).phase).toBe(Phase.done);
});
