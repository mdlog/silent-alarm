// Distinguishers: each tries to tell NORMAL from DURESS withdrawals using one
// observable. A classifier is learned on a train half and scored on the held-out
// test half (split by vault). Indistinguishable means test accuracy ~ 50%.
//
// Two observers:
//   - single-tx: sees one withdrawal and nothing else about the vault;
//   - history:   also sees the vault's earlier NORMAL withdrawals. This is the
//                realistic chain observer: the vault's contract address is public,
//                so all of its past transactions are too.
import type { WithdrawSample } from './samples';
import {
  type Classifier,
  type Labeled,
  accuracy,
  bestThreshold,
  bitClassifiers,
  chiSquareUniform,
  selectByTrain,
  signatureClassifier,
  splitByGroup,
  splitHalves,
  wilson,
} from './stats';

/** PRD §4 M-2 pass band: best-classifier accuracy within 50% ± 4.2 pp. */
export const PASS_BAND = 0.042;
/** The band is defined for N = 1,000 test trials; smaller samples pass when the 95% CI contains 50%. */
export const BAND_MIN_N = 1000;

export type Observer = 'single-tx' | 'history' | 'setup' | 'app' | 'control';

export interface DistinguisherResult {
  distinguisher: string;
  observer: Observer;
  observable: string;
  n: number;
  accuracy: number;
  ci95Low: number;
  ci95High: number;
  pass: boolean;
  classifier: string;
  /** Positive controls must be distinguishable; they are not part of the pass/fail verdict. */
  control?: boolean;
}

export function verdict(acc: number, n: number, ci: { low: number; high: number }): boolean {
  return n >= BAND_MIN_N ? Math.abs(acc - 0.5) <= PASS_BAND : ci.low <= 0.5 && ci.high >= 0.5;
}

function score<X>(
  meta: { distinguisher: string; observer: Observer; observable: string },
  split: { train: Labeled<X>[]; test: Labeled<X>[] },
  candidates: (train: Labeled<X>[]) => Classifier<X>[],
  control = false,
): DistinguisherResult {
  const { train, test } = split;
  const c = selectByTrain(candidates(train), train);
  const acc = accuracy(c, test);
  const ci = wilson(Math.round(acc * test.length), test.length);
  return {
    ...meta,
    n: test.length,
    accuracy: acc,
    ci95Low: ci.low,
    ci95High: ci.high,
    pass: control ? acc >= 0.99 : verdict(acc, test.length, ci),
    classifier: c.name,
    ...(control ? { control } : {}),
  };
}

const tests = (samples: WithdrawSample[]) => samples.filter((s) => s.role === 'test');
const lowBits = (v: bigint, k: number) => Array.from({ length: k }, (_, i) => Number((v >> BigInt(i)) & 1n));

export function flagParity(samples: WithdrawSample[]): DistinguisherResult {
  const data = tests(samples).map((s) => ({
    y: s.y,
    g: s.vault,
    x: [...lowBits(s.c1x, 4), ...lowBits(s.c1y, 4), ...lowBits(s.c2x, 4), ...lowBits(s.c2y, 4)],
  }));
  return score(
    {
      distinguisher: 'flag-parity',
      observer: 'single-tx',
      observable: 'low 4 bits of x and y of flag.c1 and flag.c2 on the ledger (16 bits): best single bit or naive Bayes',
    },
    splitByGroup(data),
    bitClassifiers,
  );
}

/** Single-tx observer: best threshold on the raw value. */
export function scalar(
  distinguisher: string,
  observable: string,
  samples: WithdrawSample[],
  get: (s: WithdrawSample) => number,
): DistinguisherResult {
  const data = tests(samples).map((s) => ({ y: s.y, g: s.vault, x: get(s) }));
  return score({ distinguisher, observer: 'single-tx', observable }, splitByGroup(data), (t) => [bestThreshold(t)]);
}

/**
 * History observer: feature = distance from the value to the nearest value among the
 * vault's earlier NORMAL withdrawals; best threshold learned on train vaults.
 */
export function withHistory(
  distinguisher: string,
  observable: string,
  samples: WithdrawSample[],
  get: (s: WithdrawSample) => number,
): DistinguisherResult {
  const hist = new Map<number, number[]>();
  for (const s of samples) if (s.role === 'history') hist.set(s.vault, [...(hist.get(s.vault) ?? []), get(s)]);
  const data = tests(samples)
    .filter((s) => hist.has(s.vault))
    .map((s) => ({ y: s.y, g: s.vault, x: Math.min(...hist.get(s.vault)!.map((h) => Math.abs(get(s) - h))) }));
  return score(
    { distinguisher: `${distinguisher}@history`, observer: 'history', observable: `${observable}, vs the vault's past NORMAL withdrawals` },
    splitByGroup(data),
    (t) => [bestThreshold(t)],
  );
}

/** Positive control: the guardian's decryption must separate the classes perfectly. */
export function guardianControl(samples: WithdrawSample[]): DistinguisherResult {
  const data = tests(samples).map((s) => ({ y: s.y, g: s.vault, x: [s.guardianRead === 'DURESS' ? 1 : 0] }));
  return score(
    {
      distinguisher: 'control-guardian-key',
      observer: 'control',
      observable: 'flag decrypted with the guardian secret key (must be ~100%, proves the harness can see a real signal)',
    },
    splitByGroup(data),
    bitClassifiers,
    true,
  );
}

/** Discrete observables (HAR request sequences, IndexedDB write order): majority vote per signature. */
export function signatureDistinguisher(
  distinguisher: string,
  observable: string,
  normal: string[],
  duress: string[],
  observer: Observer = 'app',
): DistinguisherResult {
  const data: Labeled<string>[] = [
    ...normal.map((x) => ({ y: 0 as const, x })),
    ...duress.map((x) => ({ y: 1 as const, x })),
  ];
  return score({ distinguisher, observer, observable }, splitHalves(data), (t) => [signatureClassifier(t)]);
}

/** Proven-tx sizes for a few vaults: single-tx and history observers on the real on-chain bytes. */
export function provenSize(rows: { vault: number; cls: 'normal' | 'duress'; role: 'history' | 'test'; bytes: number }[]) {
  const asSamples = rows.map(
    (r) => ({ ...r, y: r.cls === 'duress' ? 1 : 0, txBytes: r.bytes }) as unknown as WithdrawSample,
  );
  const obs = 'byte length of the PROVEN withdraw transaction (what lands on chain)';
  return [
    scalar('tx-size-proven', obs, asSamples, (s) => s.txBytes),
    withHistory('tx-size-proven', obs, asSamples, (s) => s.txBytes),
  ];
}

export function slotOrder(commitPos: number[], bundlePos: number[]) {
  const counts = (xs: number[]) => [0, 1, 2, 3].map((i) => xs.filter((x) => x === i).length);
  const joint = Array.from({ length: 16 }, (_, cell) => commitPos.filter((c, i) => c * 4 + bundlePos[i] === cell).length);
  return {
    commits: { counts: counts(commitPos), ...chiSquareUniform(counts(commitPos)) },
    bundles: { counts: counts(bundlePos), ...chiSquareUniform(counts(bundlePos)) },
    joint: { counts: joint, ...chiSquareUniform(joint) },
  };
}

/** Diagnostic: an observable per slot position (explains a leak; never used to classify). */
export function byPosition(samples: WithdrawSample[], get: (s: WithdrawSample) => number) {
  return [0, 1, 2, 3].map((p) => {
    const xs = samples.filter((s) => s.slotPos === p).map(get);
    const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    return { slotPos: p, n: xs.length, mean: +mean.toFixed(2), min: Math.min(...xs), max: Math.max(...xs) };
  });
}
