// App logic: the guardian's view of each withdrawal, the setup bundle, units,
// and the Simulator client end to end (the same object the demo screens drive).
import { makeVaultSetup, publicKey, sampleScalar, selectBundle } from '@silent-alarm/crypto';
import { decodeBundle, encodeBundle } from './lib/bundle';
import { parseUserAddress } from './lib/address';
import { fmtCountdown, fmtDelay, fmtNight, toPositiveUnits, toUnits } from './lib/format';
import { classify, isTainted, openAlarms, sweepable } from './vault/guardian';
import { DEMO_DESTINATIONS, createDemoVaults, deploySimVault, leadFor, quizPair, type SimVaultClient } from './vault/sim';
import type { PendingView, VaultView } from './vault/types';

const dest = DEMO_DESTINATIONS[1].bytes;

describe('units and formatting', () => {
  it('parses NIGHT into base units (6 decimals)', () => {
    expect(toUnits('1')).toBe(1_000_000n);
    expect(toUnits('12.5')).toBe(12_500_000n);
    expect(toUnits('0.000001')).toBe(1n);
    expect(() => toUnits('1.0000001')).toThrow();
    expect(() => toUnits('-1')).toThrow();
  });
  it('takes a deposit amount only when it is above zero', () => {
    expect(toPositiveUnits('20')).toBe(20_000_000n);
    expect(toPositiveUnits(' 0.5 ')).toBe(500_000n);
    for (const zero of ['0', '0.000000', '000']) expect(() => toPositiveUnits(zero)).toThrow('Enter an amount above 0.');
    expect(() => toPositiveUnits('')).toThrow('Enter an amount like 250 or 12.5');
    expect(() => toPositiveUnits('ten')).toThrow('Enter an amount like 250 or 12.5');
  });
  it('prints base units back', () => {
    expect(fmtNight(1_234_500_000n)).toBe('1,234.5');
    expect(fmtNight(0n)).toBe('0');
  });
  it('prints delays and countdowns', () => {
    expect(fmtDelay(900)).toBe('15 min');
    expect(fmtDelay(86_400)).toBe('24h');
    expect(fmtCountdown(3_725)).toBe('1:02:05');
    expect(fmtCountdown(65)).toBe('1:05');
    expect(fmtCountdown(-3)).toBe('0:00');
  });
  it('accepts 64-hex addresses and rejects junk', () => {
    expect(parseUserAddress('ab'.repeat(32))).toEqual(new Uint8Array(32).fill(0xab));
    expect(() => parseUserAddress('not an address')).toThrow();
  });
});

describe('setup bundle', () => {
  it('round-trips and still opens the right slot', () => {
    const sk = sampleScalar();
    const setup = makeVaultSetup({ pk: publicKey(sk) });
    const text = encodeBundle({ guardianPk: publicKey(sk), commits: setup.commits, bundles: setup.bundles });
    const back = decodeBundle(text);
    expect(back.commits).toEqual(setup.commits);
    for (const pin of [setup.pins.normal, ...setup.pins.duress]) expect(selectBundle(back.bundles, pin, back.commits)).not.toBeNull();
  });
  it('never contains a PIN or a secret key', () => {
    const sk = sampleScalar();
    const setup = makeVaultSetup({ pk: publicKey(sk) });
    const text = encodeBundle({ guardianPk: publicKey(sk), commits: setup.commits, bundles: setup.bundles });
    for (const pin of [setup.pins.normal, ...setup.pins.duress]) expect(text).not.toContain(`"${pin}"`);
    expect(text).not.toContain(sk.toString(16));
    expect(text).not.toMatch(/normal|duress/i);
  });
  it('rejects malformed bundles', () => {
    expect(() => decodeBundle('nope')).toThrow('not JSON');
    expect(() => decodeBundle('{"kind":"other","v":1}')).toThrow('not a Silent Alarm setup bundle');
  });
});

describe('guardian classification', () => {
  const base: VaultView = {
    address: 'x',
    delay: 900,
    cap: 10n,
    balance: 10n,
    outstanding: 0n,
    frozen: false,
    taintFrom: 0,
    guardianReady: true,
    slotCommit: [],
    pending: [],
  };
  const p = (id: number, unlockAt: number, phase: PendingView['phase'] = 'pending'): PendingView => ({
    id: BigInt(id),
    dest,
    amount: 1n,
    unlockAt,
    phase,
    flag: { c1: { x: 0n, y: 1n }, c2: { x: 0n, y: 1n } } as PendingView['flag'],
  });
  const flags: Record<string, 'NORMAL' | 'DURESS'> = { '0': 'NORMAL', '1': 'DURESS', '2': 'DURESS' };
  const read = (x: PendingView) => flags[String(x.id)];

  it('schedules DURESS clawbacks at unlockAt - lead, then marks them due', () => {
    const view = { ...base, pending: [p(1, 2_000)] };
    expect(classify(view, read, 120, 1_000)[0]).toMatchObject({ state: 'scheduled', clawbackAt: 1_880 });
    expect(classify(view, read, 120, 1_880)[0].state).toBe('due');
    expect(classify(view, read, 120, 2_000)[0].state).toBe('missed');
  });
  it('watches NORMAL withdrawals and marks tainted ones in a frozen vault', () => {
    const view = { ...base, frozen: true, taintFrom: 1_500, pending: [p(0, 1_400), p(2, 1_600, 'clawed'), p(3, 1_700)] };
    const rows = classify(view, (x) => (x.id === 2n ? 'DURESS' : 'NORMAL'), 120, 1_000);
    expect(rows.map((r) => r.state)).toEqual(['watching', 'clawed', 'tainted']);
    expect(sweepable(rows).map((r) => r.p.id)).toEqual([3n]);
    expect(isTainted(view, view.pending[0])).toBe(false);
  });
  it('lists only open DURESS rows as alarms', () => {
    const view = { ...base, pending: [p(0, 2_000), p(1, 2_000), p(2, 2_000, 'clawed')] };
    expect(openAlarms(classify(view, read, 120, 1_000)).map((r) => r.p.id)).toEqual([1n]);
  });
  it('picks a lead that leaves the attacker unaware for most of the window', () => {
    expect(leadFor(900)).toBe(120);
    expect(leadFor(86_400)).toBe(900);
    expect(leadFor(60)).toBe(30);
  });
});

describe('Simulator client (what the demo drives)', () => {
  let demo: SimVaultClient;
  let policy: SimVaultClient;
  beforeAll(async () => {
    [demo, policy] = await createDemoVaults();
  });

  it('starts two funded, activated vaults; the policy vault has yesterday\'s normal withdrawal', () => {
    expect(demo.view()).toMatchObject({ delay: 900, guardianReady: true, frozen: false, balance: toUnits('5000') });
    const [y] = policy.view().pending;
    expect(policy.readFlag(y)).toBe('NORMAL');
    expect(y.unlockAt - policy.now()).toBeGreaterThan(3 * 3_600);
  });

  it('runs the demo script: normal, duress, failed cheat, auto-due clawback, freeze', async () => {
    const pins = demo.demoPins!;
    expect((await demo.withdraw(pins.normal, dest, toUnits('500'))).ok).toBe(true);
    expect((await demo.withdraw(pins.duress[0], dest, toUnits('300'))).ok).toBe(true);
    expect((await demo.withdraw('000000', dest, 1n)).message).toBe('wrong PIN');
    const rows = classify(demo.view(), (x) => demo.readFlag(x), demo.clawbackLead, demo.now());
    expect(rows.map((r) => r.flag).sort()).toEqual(['DURESS', 'NORMAL']);
    const normal = rows.find((r) => r.flag === 'NORMAL')!;
    expect((await demo.clawback(normal.p.id)).message).toBe('flag is not DURESS');
    const duress = rows.find((r) => r.flag === 'DURESS')!;
    demo.fastForward(duress.clawbackAt - demo.now());
    expect(classify(demo.view(), (x) => demo.readFlag(x), demo.clawbackLead, demo.now()).find((r) => r.p.id === duress.p.id)!.state).toBe('due');
    expect((await demo.clawback(duress.p.id)).ok).toBe(true);
    expect(demo.view().frozen).toBe(true);
    demo.fastForward(600);
    expect((await demo.finalize(normal.p.id)).message).toBe('tainted: frozen vault');
    expect((await demo.sweep(normal.p.id)).ok).toBe(true);
    const r = await demo.rearm();
    expect(r.event.ok).toBe(true);
    expect((await demo.withdraw(r.pins!.normal, dest, 1n)).ok).toBe(true);
    expect((await demo.withdraw(pins.normal, dest, 1n)).message).toBe('wrong PIN');
  });

  it('deploys a vault from a guardian bundle and needs activation before withdrawals', async () => {
    const sk = sampleScalar();
    const setup = makeVaultSetup({ pk: publicKey(sk) });
    const bundle = decodeBundle(encodeBundle({ guardianPk: publicKey(sk), commits: setup.commits, bundles: setup.bundles }));
    const v = await deploySimVault({
      name: 't',
      guardianSk: sk,
      pins: setup.pins,
      bundle,
      recovery: new Uint8Array(32).fill(7),
      delaySecs: 3_600,
      cap: toUnits('100'),
    });
    expect(v.clawbackLead).toBe(900);
    expect((await v.deposit(toUnits('50'))).ok).toBe(true);
    expect((await v.withdraw(setup.pins.normal, dest, 1n)).message).toBe('guardian not registered');
    expect((await v.registerGuardian()).ok).toBe(true);
    expect((await v.withdraw(setup.pins.duress[1], dest, 1n)).ok).toBe(true);
    expect(v.readFlag(v.view().pending[0])).toBe('DURESS');
  });

  it('quiz pairs differ only in the flag, and exactly one is DURESS', async () => {
    const q = await quizPair();
    expect([q.a.amount, q.a.unlockAt, q.a.phase]).toEqual([q.b.amount, q.b.unlockAt, q.b.phase]);
    expect(q.a.dest).toEqual(q.b.dest);
    expect([q.read(q.a), q.read(q.b)].sort()).toEqual(['DURESS', 'NORMAL']);
    expect(q.read(q[q.duress])).toBe('DURESS');
  });
});
