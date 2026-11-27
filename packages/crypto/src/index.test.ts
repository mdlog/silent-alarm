import {
  M_DURESS,
  M_NORMAL,
  decrypt,
  encrypt,
  makeVaultSetup,
  pinBytes,
  pointEq,
  publicKey,
  readFlag,
  rerandomize,
  sampleScalar,
  selectBundle,
  shuffle,
  slotCommit,
} from './index';

const sk = sampleScalar();
const pk = publicKey(sk);

describe('ElGamal on Jubjub', () => {
  it('decrypts what it encrypts', () => {
    expect(pointEq(decrypt(encrypt(M_DURESS, pk), sk), M_DURESS)).toBe(true);
    expect(pointEq(decrypt(encrypt(M_NORMAL, pk), sk), M_NORMAL)).toBe(true);
  });

  it('re-randomising keeps the plaintext but changes both points', () => {
    const ct = encrypt(M_DURESS, pk);
    const ct2 = rerandomize(ct, pk);
    expect(pointEq(ct.c1, ct2.c1)).toBe(false);
    expect(pointEq(ct.c2, ct2.c2)).toBe(false);
    expect(readFlag(ct2, sk)).toBe('DURESS');
  });

  it('a different key reads nothing', () => {
    expect(readFlag(encrypt(M_DURESS, pk), sampleScalar())).toBeNull();
  });
});

describe('slot commitments', () => {
  it('bind a PIN to its own template and salt', () => {
    const a = encrypt(M_NORMAL, pk);
    const b = encrypt(M_DURESS, pk);
    const salt = new Uint8Array(32).fill(7);
    const c = slotCommit(a, '123456', salt);
    expect(slotCommit(a, '123456', salt)).toEqual(c);
    expect(slotCommit(a, '123457', salt)).not.toEqual(c);
    expect(slotCommit(b, '123456', salt)).not.toEqual(c);
    expect(slotCommit(a, '123456', new Uint8Array(32).fill(8))).not.toEqual(c);
  });

  it('rejects malformed PINs', () => {
    expect(() => pinBytes('12a4')).toThrow();
    expect(() => pinBytes('123')).toThrow();
  });
});

describe('guardian setup', () => {
  const pins = { normal: '111111', duress: ['222222', '333333', '444444'] as [string, string, string] };

  it('makes one NORMAL and three DURESS bundles, each opened by exactly one PIN', () => {
    const setup = makeVaultSetup({ pk, pins });
    expect(setup.bundles).toHaveLength(4);
    expect(setup.commits).toHaveLength(4);
    const flags = setup.bundles.map((b) => readFlag(b.tmpl, sk)).sort();
    expect(flags).toEqual(['DURESS', 'DURESS', 'DURESS', 'NORMAL']);
    expect(readFlag(selectBundle(setup.bundles, pins.normal, setup.commits)!.tmpl, sk)).toBe('NORMAL');
    for (const p of pins.duress) expect(readFlag(selectBundle(setup.bundles, p, setup.commits)!.tmpl, sk)).toBe('DURESS');
    expect(selectBundle(setup.bundles, '999999', setup.commits)).toBeNull();
  });

  it('refuses duplicate PINs', () => {
    expect(() => makeVaultSetup({ pk, pins: { normal: '111111', duress: ['111111', '333333', '444444'] } })).toThrow();
  });

  it('generates four distinct 6-digit PINs when none are given', () => {
    const { pins: p } = makeVaultSetup({ pk });
    const all = [p.normal, ...p.duress];
    expect(new Set(all).size).toBe(4);
    for (const x of all) expect(x).toMatch(/^\d{6}$/);
  });
});

describe('shuffle', () => {
  it('is a permutation', () => {
    expect(shuffle([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
  });

  // Quick sanity check only; the M-2 harness runs the real chi-square at N = 1,000 setups.
  it('puts each item in each position about equally often', () => {
    const N = 8000;
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < N; i++) counts[shuffle([0, 1, 2, 3]).indexOf(0)]++;
    const chi2 = counts.reduce((s, c) => s + (c - N / 4) ** 2 / (N / 4), 0);
    expect(chi2).toBeLessThan(16.27); // df = 3, p = 0.001
  });
});
