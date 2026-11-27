import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { encodeBundle } from '../lib/bundle';
import { parsePolicy } from './actions';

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
