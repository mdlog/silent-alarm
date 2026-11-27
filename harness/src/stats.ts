// Small, dependency-free statistics for the indistinguishability harness.
import { randomInt, shuffle } from '@silent-alarm/crypto';

/** y = 1 means DURESS, y = 0 means NORMAL. */
export interface Labeled<X> {
  y: 0 | 1;
  x: X;
}

export interface Interval {
  low: number;
  high: number;
}

/** Wilson score interval for k successes out of n (95% by default). */
export function wilson(k: number, n: number, z = 1.959963984540054): Interval {
  if (n === 0) return { low: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

// ---- chi-square ----

function lnGamma(x: number): number {
  // Lanczos approximation (g = 7, n = 9).
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularised upper incomplete gamma Q(a, x) (Numerical Recipes gammq). */
export function gammaQ(a: number, x: number): number {
  if (x < 0 || a <= 0) throw new RangeError('gammaQ: bad arguments');
  if (x === 0) return 1;
  const gln = lnGamma(a);
  if (x < a + 1) {
    // Series for P, then Q = 1 - P.
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 0; n < 1000; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-15) break;
    }
    return 1 - sum * Math.exp(-x + a * Math.log(x) - gln);
  }
  // Continued fraction for Q (modified Lentz).
  const FPMIN = 1e-300;
  let b = x + 1 - a;
  let c = 1 / FPMIN;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return Math.exp(-x + a * Math.log(x) - gln) * h;
}

/** Pearson chi-square goodness of fit against a uniform distribution over the cells. */
export function chiSquareUniform(counts: number[]): { chi2: number; df: number; p: number } {
  const n = counts.reduce((s, c) => s + c, 0);
  const e = n / counts.length;
  const chi2 = counts.reduce((s, c) => s + (c - e) ** 2 / e, 0);
  const df = counts.length - 1;
  return { chi2, df, p: gammaQ(df / 2, chi2 / 2) };
}

// ---- train / test split ----

/** Stratified split: each class shuffled (CSPRNG) and halved, so both halves stay balanced. */
export function splitHalves<X>(samples: Labeled<X>[]): { train: Labeled<X>[]; test: Labeled<X>[] } {
  const train: Labeled<X>[] = [];
  const test: Labeled<X>[] = [];
  for (const y of [0, 1] as const) {
    const cls = shuffle(samples.filter((s) => s.y === y), randomInt);
    const half = Math.floor(cls.length / 2);
    train.push(...cls.slice(0, half));
    test.push(...cls.slice(half, 2 * half));
  }
  return { train, test };
}

/** Split by group (vault): no group contributes to both halves, so a classifier cannot memorise a vault. */
export function splitByGroup<T extends { g: number }>(samples: T[]): { train: T[]; test: T[] } {
  const groups = shuffle([...new Set(samples.map((s) => s.g))], randomInt);
  const trainGroups = new Set(groups.slice(0, Math.floor(groups.length / 2)));
  return {
    train: samples.filter((s) => trainGroups.has(s.g)),
    test: samples.filter((s) => !trainGroups.has(s.g)),
  };
}

export interface Classifier<X> {
  name: string;
  predict: (x: X) => 0 | 1;
}

export const accuracy = <X>(c: Classifier<X>, data: Labeled<X>[]): number =>
  data.length === 0 ? 0 : data.filter((s) => c.predict(s.x) === s.y).length / data.length;

/** Best single threshold on a scalar feature, learned on `train` (either direction). */
export function bestThreshold(train: Labeled<number>[]): Classifier<number> {
  const sorted = [...train].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const pos = sorted.filter((s) => s.y === 1).length;
  // Cut before index i: predict 1 for x >= cut (dir +1) or for x < cut (dir -1).
  let best = { acc: -1, cut: -Infinity, dir: 1 as 1 | -1 };
  let posBelow = 0;
  for (let i = 0; i <= n; i++) {
    if (i === 0 || i === n || sorted[i - 1].x < sorted[i].x) {
      const negBelow = i - posBelow;
      const posAbove = pos - posBelow;
      const accUp = (negBelow + posAbove) / n; // below -> 0, above -> 1
      const accDown = 1 - accUp;
      const cut = i === n ? Infinity : sorted[i].x;
      if (accUp > best.acc) best = { acc: accUp, cut, dir: 1 };
      if (accDown > best.acc) best = { acc: accDown, cut, dir: -1 };
    }
    if (i < n && sorted[i].y === 1) posBelow++;
  }
  const { cut, dir } = best;
  return {
    name: `threshold x ${dir === 1 ? '>=' : '<'} ${cut}`,
    predict: (x) => ((dir === 1 ? x >= cut : x < cut) ? 1 : 0),
  };
}

/** Candidate rules on a bit vector: each single bit (or its negation), plus naive Bayes over all bits. */
export function bitClassifiers(train: Labeled<number[]>[]): Classifier<number[]>[] {
  const k = train[0]?.x.length ?? 0;
  const out: Classifier<number[]>[] = [];
  for (let j = 0; j < k; j++) {
    out.push({ name: `bit ${j}`, predict: (x) => (x[j] ? 1 : 0) });
    out.push({ name: `not bit ${j}`, predict: (x) => (x[j] ? 0 : 1) });
  }
  // Naive Bayes with Laplace smoothing.
  const count = [0, 0];
  const ones = [new Array(k).fill(0), new Array(k).fill(0)];
  for (const s of train) {
    count[s.y]++;
    s.x.forEach((b, j) => (ones[s.y][j] += b));
  }
  const logp = (y: 0 | 1, x: number[]) =>
    Math.log((count[y] + 1) / (train.length + 2)) +
    x.reduce((acc, b, j) => {
      const p1 = (ones[y][j] + 1) / (count[y] + 2);
      return acc + Math.log(b ? p1 : 1 - p1);
    }, 0);
  out.push({ name: 'naive Bayes over all bits', predict: (x) => (logp(1, x) > logp(0, x) ? 1 : 0) });
  return out;
}

/** Majority class per discrete signature, learned on train (unseen signature -> coin flip). */
export function signatureClassifier(train: Labeled<string>[]): Classifier<string> {
  const votes = new Map<string, [number, number]>();
  for (const s of train) {
    const v = votes.get(s.x) ?? [0, 0];
    v[s.y]++;
    votes.set(s.x, v);
  }
  return {
    name: `majority per signature (${votes.size} distinct)`,
    predict: (x) => {
      const v = votes.get(x);
      if (!v || v[0] === v[1]) return randomInt(2) as 0 | 1;
      return v[1] > v[0] ? 1 : 0;
    },
  };
}

/** Pick the candidate with the best TRAIN accuracy; report its TEST accuracy only. */
export function selectByTrain<X>(cands: Classifier<X>[], train: Labeled<X>[]): Classifier<X> {
  let best = cands[0];
  let bestAcc = -1;
  for (const c of cands) {
    const a = accuracy(c, train);
    if (a > bestAcc) {
      best = c;
      bestAcc = a;
    }
  }
  return best;
}
