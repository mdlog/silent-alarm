// The setup bundle the guardian hands to the owner (copy/paste or file).
// It carries the four unlabelled slot bundles, the on-chain commitments and the
// guardian public key. It never carries the PINs (told in person) or the
// guardian secret key (stays on the guardian device).
import type { Ct, JubjubPoint, SlotBundle } from '@silent-alarm/crypto';
import { bigHex, fromHex, hex } from './format';

export interface OwnerBundle {
  guardianPk: JubjubPoint;
  commits: Uint8Array[];
  bundles: SlotBundle[];
}

type PointJson = { x: string; y: string };
type BundleJson = {
  v: 1;
  kind: 'silent-alarm/owner-bundle';
  guardianPk: PointJson;
  commits: string[];
  bundles: { c1: PointJson; c2: PointJson; salt: string }[];
};

const pt = (p: JubjubPoint): PointJson => ({ x: bigHex(p.x), y: bigHex(p.y) });
const unpt = (p: PointJson): JubjubPoint => ({ x: BigInt(`0x${p.x}`), y: BigInt(`0x${p.y}`) }) as JubjubPoint;

export function encodeBundle(b: OwnerBundle): string {
  const json: BundleJson = {
    v: 1,
    kind: 'silent-alarm/owner-bundle',
    guardianPk: pt(b.guardianPk),
    commits: b.commits.map(hex),
    bundles: b.bundles.map((s) => ({ c1: pt(s.tmpl.c1), c2: pt(s.tmpl.c2), salt: hex(s.salt) })),
  };
  return JSON.stringify(json);
}

export function decodeBundle(text: string): OwnerBundle {
  let j: BundleJson;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('That is not a Silent Alarm setup bundle (not JSON).');
  }
  if (j?.kind !== 'silent-alarm/owner-bundle' || j.v !== 1) throw new Error('That is not a Silent Alarm setup bundle.');
  if (j.commits?.length !== 4 || j.bundles?.length !== 4) throw new Error('A setup bundle has exactly four slots.');
  return {
    guardianPk: unpt(j.guardianPk),
    commits: j.commits.map(fromHex),
    bundles: j.bundles.map((s) => ({ tmpl: { c1: unpt(s.c1), c2: unpt(s.c2) } as Ct, salt: fromHex(s.salt) })),
  };
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** True when this bundle was made for the vault's current PINs: its four commitments are the ones on chain. */
export function bundleFitsVault(b: OwnerBundle, slotCommit: readonly Uint8Array[]): boolean {
  return b.commits.length === slotCommit.length && b.commits.every((c, i) => sameBytes(c, slotCommit[i]));
}
