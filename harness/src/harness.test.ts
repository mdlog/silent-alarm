// Small-N smoke test of the M-2 harness (the full N = 1,000 run is `npm run harness`).
// Bands here are deliberately wide: the point is that the pipeline runs and that the
// positive control sees a real signal, not to re-measure indistinguishability.
import { describe, expect, it } from 'vitest';
import { flagParity, guardianControl, scalar, withHistory } from './distinguishers';
import { type WithdrawSample, generateTrials } from './samples';
import { type Labeled, bestThreshold, chiSquareUniform, gammaQ, splitByGroup, wilson } from './stats';

describe('stats', () => {
  it('Wilson interval matches the textbook value', () => {
    const ci = wilson(50, 100);
    expect(ci.low).toBeCloseTo(0.4038, 3);
    expect(ci.high).toBeCloseTo(0.5962, 3);
  });

  it('chi-square p-values match tables (df = 3)', () => {
    expect(gammaQ(1.5, 7.815 / 2)).toBeCloseTo(0.05, 3);
    expect(gammaQ(1.5, 11.345 / 2)).toBeCloseTo(0.01, 3);
    expect(chiSquareUniform([30, 20, 25, 25]).p).toBeCloseTo(0.5724, 3);
    expect(chiSquareUniform([25, 25, 25, 25]).p).toBe(1);
  });

  it('threshold classifier finds a real split and nothing in noise', () => {
    const sep: Labeled<number>[] = Array.from({ length: 200 }, (_, i) => ({ y: (i % 2) as 0 | 1, x: (i % 2) * 10 + Math.random() }));
    const c = bestThreshold(sep);
    expect(sep.every((s) => c.predict(s.x) === s.y)).toBe(true);
  });

  it('by-vault split never puts one vault in both halves', () => {
    const data = Array.from({ length: 200 }, (_, i) => ({ y: (i % 2) as 0 | 1, g: Math.floor(i / 2), x: i }));
    const { train, test } = splitByGroup(data);
    const tg = new Set(train.map((s) => s.g));
    expect(test.some((s) => tg.has(s.g))).toBe(false);
    expect(train.length + test.length).toBe(200);
  });
});

describe('harness smoke (simulator, ~100 withdrawals)', () => {
  let samples: WithdrawSample[] = [];
  const WIDE = (acc: number) => expect(Math.abs(acc - 0.5)).toBeLessThanOrEqual(0.3);

  it('generates NORMAL and DURESS withdrawals through the real circuits', async () => {
    ({ samples } = await generateTrials({ vaults: 50, history: 1, warmup: 2 }));
    expect(samples.length).toBe(50 * 3);
    expect(samples.filter((s) => s.role === 'test' && s.cls === 'duress').length).toBe(50);
  });

  it('positive control: the guardian key separates the classes', () => {
    expect(guardianControl(samples).accuracy).toBeGreaterThanOrEqual(0.99);
  });

  it('single-tx observer: flag bits, sizes, transcript, state, timing stay near chance', () => {
    WIDE(flagParity(samples).accuracy);
    WIDE(scalar('tx-size', '', samples, (s) => s.txBytes).accuracy);
    WIDE(scalar('transcript-shape', '', samples, (s) => s.transcriptOps).accuracy);
    WIDE(scalar('ledger-shape', '', samples, (s) => s.stateDelta).accuracy);
    WIDE(scalar('timing', '', samples, (s) => s.execMs).accuracy);
  });

  it('history observer: ledger growth stays near chance', () => {
    WIDE(withHistory('ledger-shape', '', samples, (s) => s.stateDelta).accuracy);
  });

  // Regression guard for the fixed leak (harness/README.md, "Finding"). withdraw's PIN check used to
  // be `c == slotCommit[0] || c == slotCommit[1] || ...`: the `||` short-circuits and every operand
  // was a separate ledger read, so the public transcript had 60 + 3 * slotPosition ops, a perfect
  // DURESS detector against the vault's own NORMAL history. vault.compact now reads slotCommit once.
  it('public transcript has the same op count whichever slot the PIN opens', () => {
    expect(new Set(samples.map((s) => s.slotPos)).size).toBeGreaterThan(1);
    expect(new Set(samples.map((s) => s.transcriptOps)).size).toBe(1);
  });

  it('history observer: public transcript shape stays near chance', () => {
    WIDE(withHistory('transcript-shape', '', samples, (s) => s.transcriptOps).accuracy);
  });
  // Not asserted: unproven tx size against history (~63% at N = 1,000). It is prover-facing only;
  // the unproven tx carries the witnesses (PIN, owner secret) in plaintext. See README "Residual".
});
