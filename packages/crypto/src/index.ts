// @silent-alarm/crypto — ElGamal on Jubjub, slot commitments and setup bundles.
//
// Built only from compact-runtime primitives (ecAdd, ecMul, hashToCurve,
// persistentCommit, ...), so every point and commitment encodes exactly as the
// vault.compact circuits compute it. Anything that changes here must change in
// vault.compact too; the cross tests in contracts/src/test prove they agree.
import {
  CompactTypeBytes,
  CompactTypeField,
  CompactTypeVector,
  type JubjubPoint,
  ecAdd,
  ecMul,
  ecMulGenerator,
  ecNeg,
  hashToCurve,
  jubjubPointX,
  jubjubPointY,
  jubjubSampleScalar,
  persistentCommit,
  persistentHash,
} from '@midnight-ntwrk/compact-runtime';

export type { JubjubPoint };
export type Scalar = bigint;

/** An ElGamal ciphertext: c1 = kG, c2 = M + k·PK. Same shape as `Ct` in vault.compact. */
export interface Ct {
  c1: JubjubPoint;
  c2: JubjubPoint;
}

/**
 * What the owner's device stores per slot: the encrypted template and its salt.
 * No PIN, no NORMAL/DURESS label, no slot index (PRD §7b).
 */
export interface SlotBundle {
  tmpl: Ct;
  salt: Uint8Array;
}

export type Flag = 'NORMAL' | 'DURESS';

const B32 = new CompactTypeBytes(32);
const COORDS = new CompactTypeVector(4, CompactTypeField);
const OPENING = new CompactTypeVector(2, B32);

/** Left-aligned, zero-padded 32 bytes: the same as Compact's `pad(32, "...")`. */
export function pad32(s: string): Uint8Array {
  const bytes = new TextEncoder().encode(s);
  if (bytes.length > 32) throw new RangeError(`pad32: "${s}" is longer than 32 bytes`);
  const out = new Uint8Array(32);
  out.set(bytes);
  return out;
}

// Domain tags. vault.compact hard-codes the DURESS one in duressPoint().
export const FLAG_DURESS_TAG = 'silent-alarm:flag:duress:v1';
export const FLAG_NORMAL_TAG = 'silent-alarm:flag:normal:v1';

/** Fixed flag points; nobody knows their discrete log. */
export const M_DURESS: JubjubPoint = hashToCurve(B32, pad32(FLAG_DURESS_TAG));
export const M_NORMAL: JubjubPoint = hashToCurve(B32, pad32(FLAG_NORMAL_TAG));

export function pointEq(a: JubjubPoint, b: JubjubPoint): boolean {
  return jubjubPointX(a) === jubjubPointX(b) && jubjubPointY(a) === jubjubPointY(b);
}

export const sampleScalar = (): Scalar => jubjubSampleScalar();
export const publicKey = (sk: Scalar): JubjubPoint => ecMulGenerator(sk);

/** Encrypt flag point `m` to `pk`. `k` is exposed only for test vectors. */
export function encrypt(m: JubjubPoint, pk: JubjubPoint, k: Scalar = sampleScalar()): Ct {
  return { c1: ecMulGenerator(k), c2: ecAdd(m, ecMul(pk, k)) };
}

/** Mirrors withdraw: c1' = c1 + rG, c2' = c2 + r·PK. Same plaintext, fresh-looking ciphertext. */
export function rerandomize(ct: Ct, pk: JubjubPoint, r: Scalar = sampleScalar()): Ct {
  return { c1: ecAdd(ct.c1, ecMulGenerator(r)), c2: ecAdd(ct.c2, ecMul(pk, r)) };
}

/** m = c2 − sk·c1 */
export function decrypt(ct: Ct, sk: Scalar): JubjubPoint {
  return ecAdd(ct.c2, ecNeg(ecMul(ct.c1, sk)));
}

/** Guardian side: read a flag. `null` = neither flag point (wrong key or foreign data). */
export function readFlag(ct: Ct, sk: Scalar): Flag | null {
  const m = decrypt(ct, sk);
  if (pointEq(m, M_DURESS)) return 'DURESS';
  if (pointEq(m, M_NORMAL)) return 'NORMAL';
  return null;
}

/** PIN → the 32 bytes the `pin()` witness returns. */
export function pinBytes(pin: string): Uint8Array {
  if (!/^\d{4,12}$/.test(pin)) throw new RangeError('PIN must be 4 to 12 digits');
  return pad32(`pin:${pin}`);
}

/** Same as vault.compact slotOf(t): commit over the coordinates, opened by H(pin, salt). */
export function slotCommit(tmpl: Ct, pin: string, salt: Uint8Array): Uint8Array {
  return persistentCommit(
    COORDS,
    [jubjubPointX(tmpl.c1), jubjubPointY(tmpl.c1), jubjubPointX(tmpl.c2), jubjubPointY(tmpl.c2)],
    persistentHash(OPENING, [pinBytes(pin), salt]),
  );
}

const bytesEq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Owner side: find the bundle a typed PIN opens. Always computes all four
 * commitments, so the work done does not depend on which slot (if any) matches.
 * Returns null for a wrong PIN.
 */
export function selectBundle(bundles: readonly SlotBundle[], pin: string, onChain: readonly Uint8Array[]): SlotBundle | null {
  let found: SlotBundle | null = null;
  for (const b of bundles) {
    const c = slotCommit(b.tmpl, pin, b.salt);
    const hit = onChain.some((x) => bytesEq(x, c));
    if (hit && found === null) found = b;
  }
  return found;
}

/** Same as vault.compact ownerTagOf: H("silent-alarm:owner:v1", secret). Goes on chain at deploy. */
export function ownerTagOf(secret: Uint8Array): Uint8Array {
  return persistentHash(OPENING, [pad32('silent-alarm:owner:v1'), secret]);
}

// ---- randomness (CSPRNG only; never Math.random) ----

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** Uniform integer in [0, n) by rejection sampling. */
export function randomInt(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError('randomInt: bad bound');
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/** Unbiased Fisher–Yates. The slot-position chi-square test (M-2) depends on this. */
export function shuffle<T>(items: readonly T[], rand: (n: number) => number = randomInt): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function generatePin(digits = 6): string {
  let s = '';
  for (let i = 0; i < digits; i++) s += String(randomInt(10));
  return s;
}

// ---- guardian setup ----

export interface VaultSetupInput {
  /** Guardian public key. */
  pk: JubjubPoint;
  /** One normal PIN and three duress PINs, all distinct. Generated when omitted. */
  pins?: { normal: string; duress: [string, string, string] };
}

export interface VaultSetup {
  /** Shown once to the owner by the guardian ("Tell the owner: NORMAL · DURESS"), never stored. */
  pins: { normal: string; duress: [string, string, string] };
  /** Owner device private state: four bundles in random order, unlabelled. */
  bundles: SlotBundle[];
  /** Constructor argument `commits`, in its own independent random order. */
  commits: Uint8Array[];
}

/**
 * Guardian setup: four templates (1 NORMAL + 3 DURESS), each bound to its PIN.
 * The encryption randomness k is discarded here. Bundles and on-chain commits are
 * shuffled independently, so neither order says which slot is NORMAL.
 */
export function makeVaultSetup({ pk, pins }: VaultSetupInput): VaultSetup {
  const p = pins ?? uniquePins();
  const all = [p.normal, ...p.duress];
  if (new Set(all).size !== 4) throw new Error('the four PINs must be distinct');
  const slots = all.map((pin, i) => {
    const tmpl = encrypt(i === 0 ? M_NORMAL : M_DURESS, pk);
    const salt = randomBytes(32);
    return { bundle: { tmpl, salt }, commit: slotCommit(tmpl, pin, salt) };
  });
  return {
    pins: p,
    bundles: shuffle(slots.map((s) => s.bundle)),
    commits: shuffle(slots.map((s) => s.commit)),
  };
}

function uniquePins(): { normal: string; duress: [string, string, string] } {
  const seen = new Set<string>();
  const next = () => {
    for (;;) {
      const pin = generatePin(6);
      if (!seen.has(pin)) {
        seen.add(pin);
        return pin;
      }
    }
  };
  return { normal: next(), duress: [next(), next(), next()] };
}
