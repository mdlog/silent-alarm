import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { decodeBundle, encodeBundle } from '../lib/bundle';
import { toUnits } from '../lib/format';
import { deploySimVault } from '../vault/sim';
import type { PendingView, VaultClient } from '../vault/types';
import { alarmCount, guardianSignals, setupProgress } from './model';

const v = (o: { balance?: bigint; guardianReady?: boolean; pending?: PendingView[] }) => ({ balance: 0n, guardianReady: false, pending: [], ...o });
const done = (p: ReturnType<typeof setupProgress>) => p.steps.map((s) => `${s.key}:${s.done}`);

describe('setup progress', () => {
  it('asks the guardian browser to activate first', () => {
    const p = setupProgress(v({}), true);
    expect(done(p)).toEqual(['key:true', 'deployed:true', 'funded:false', 'activated:false']);
    expect(p.next).toBe('activate');
  });
  it('asks an owner-only browser to send the address to the guardian', () => {
    expect(setupProgress(v({ balance: 5n }), false).next).toBe('send-address');
  });
  it('asks for funds once the vault is active', () => {
    expect(setupProgress(v({ guardianReady: true }), false).next).toBe('fund');
  });
  it('is finished when funded and active, also with everything on its way', () => {
    expect(setupProgress(v({ guardianReady: true, balance: 1n }), true).next).toBeNull();
    expect(setupProgress(v({ guardianReady: true, pending: [{} as PendingView] }), true).next).toBeNull();
  });
});

describe('guardian signals', () => {
  it('shows nothing on a browser without guardian keys', () => {
    expect(guardianSignals([{ id: 'a', hasGuardianKey: false, alarms: 3 }], 'a')).toEqual({ showGuardian: false, badge: 0, alarmVaults: [] });
    expect(guardianSignals([], null)).toEqual({ showGuardian: false, badge: 0, alarmVaults: [] });
  });
  it('badges the selected guardian vault', () => {
    expect(guardianSignals([{ id: 'a', hasGuardianKey: true, alarms: 2 }], 'a')).toEqual({ showGuardian: true, badge: 2, alarmVaults: ['a'] });
  });
  it('marks alarms on another guardian vault while an owner vault is selected', () => {
    const vaults = [
      { id: 'a', hasGuardianKey: false, alarms: 0 },
      { id: 'b', hasGuardianKey: true, alarms: 1 },
    ];
    expect(guardianSignals(vaults, 'a')).toEqual({ showGuardian: false, badge: 0, alarmVaults: ['b'] });
  });
});

describe('alarm count', () => {
  it('counts open duress withdrawals, not normal ones', async () => {
    const sk = sampleScalar();
    const setup = makeVaultSetup({ pk: publicKey(sk) });
    const bundle = decodeBundle(encodeBundle({ guardianPk: publicKey(sk), commits: setup.commits, bundles: setup.bundles }));
    const vault = await deploySimVault({
      name: 't',
      guardianSk: sk,
      pins: setup.pins,
      bundle,
      recovery: new Uint8Array(32).fill(7),
      delaySecs: 3_600,
      cap: toUnits('100'),
    });
    await vault.deposit(toUnits('50'));
    await vault.registerGuardian();
    await vault.withdraw(setup.pins.normal, new Uint8Array(32).fill(1), 1n);
    expect(alarmCount(vault)).toBe(0);
    await vault.withdraw(setup.pins.duress[0], new Uint8Array(32).fill(1), 1n);
    expect(alarmCount(vault)).toBe(1);
  });
  it('is 0 without the guardian key, even if the view cannot load', () => {
    const owner = {
      hasGuardianKey: false,
      view: () => {
        throw new Error('not loaded');
      },
    } as unknown as VaultClient;
    expect(alarmCount(owner)).toBe(0);
  });
});
