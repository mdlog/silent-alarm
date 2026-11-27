// Full M-2 run (PRD §4): N = 1,000 vault trials -> 1,000 held-out test withdrawals
// per distinguisher (500 test vaults x 1 NORMAL + 1 DURESS), plus the slot-position
// chi-square over N guardian setups, plus proven-tx sizes for a few vaults.
//   npm run harness                       (from the repo root)
//   HARNESS_N=1000 PROVEN=12 PROOF_SERVER=http://127.0.0.1:6301 npm run harness
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type DistinguisherResult,
  byPosition,
  flagParity,
  guardianControl,
  provenSize,
  scalar,
  slotOrder,
  withHistory,
} from './distinguishers';
import { type WithdrawSample, slotPositions } from './samples';

const N = Number(process.env.HARNESS_N ?? 1000); // vault trials; test trials per distinguisher = N
const PROVEN = Number(process.env.PROVEN ?? 12); // vaults whose 3 withdrawals get proven (0 = skip)
const CHUNK = Number(process.env.HARNESS_CHUNK ?? 200); // vaults per child process
const PROOF_SERVER = process.env.PROOF_SERVER ?? 'http://127.0.0.1:6301';
const OUT = process.env.HARNESS_OUT ?? fileURLToPath(new URL('../results.json', import.meta.url));

const started = performance.now();
const secs = () => ((performance.now() - started) / 1000).toFixed(0);
const log = (m: string) => console.error(`[${secs()}s] ${m}`);
const notes: string[] = [];

// 1. Slot position over N guardian setups.
log(`slot order: ${N} guardian setups`);
const pos = slotPositions(N);
const slots = slotOrder(pos.commitPos, pos.bundlePos);
log(
  `  commits ${slots.commits.counts.join('/')} p=${slots.commits.p.toFixed(3)} | bundles ${slots.bundles.counts.join('/')} p=${slots.bundles.p.toFixed(3)} | joint p=${slots.joint.p.toFixed(3)}`,
);

// 2. N vaults: 1 NORMAL history withdrawal + a NORMAL/DURESS test pair each.
//    Generated in chunks, each in a fresh process (see gen.ts for why).
log(`withdrawals: ${N} vaults x (1 history + 1 NORMAL + 1 DURESS), simulator + unproven tx each, ${CHUNK} vaults per process`);
const VITE_NODE = fileURLToPath(new URL('../../node_modules/vite-node/vite-node.mjs', import.meta.url));
const GEN = fileURLToPath(new URL('./gen.ts', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'sa-harness-'));
const samples: WithdrawSample[] = [];
type ProvenRow = { vault: number; cls: 'normal' | 'duress'; role: 'history' | 'test'; bytes: number; slotPos: number };
const provenRows: ProvenRow[] = [];
try {
  for (let offset = 0; offset < N; offset += CHUNK) {
    const file = join(tmp, `chunk-${offset}.json`);
    const r = spawnSync(process.execPath, [VITE_NODE, GEN], {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...process.env,
        GEN_VAULTS: String(Math.min(CHUNK, N - offset)),
        GEN_OFFSET: String(offset),
        GEN_PROVE: String(offset === 0 ? PROVEN : 0),
        PROOF_SERVER,
        GEN_OUT: file,
      },
    });
    if (r.status !== 0) throw new Error(`generation chunk at ${offset} failed (exit ${r.status})`);
    const chunk = JSON.parse(readFileSync(file, 'utf8'), (_k, v) =>
      typeof v === 'string' && /^\d+n$/.test(v) ? BigInt(v.slice(0, -1)) : v,
    ) as { samples: WithdrawSample[]; proven: ProvenRow[]; notes: string[] };
    samples.push(...chunk.samples);
    provenRows.push(...chunk.proven);
    notes.push(...chunk.notes);
    log(`  ${Math.min(offset + CHUNK, N)}/${N} vaults`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

type Obs = { name: string; observable: string; get: (s: WithdrawSample) => number };
const OBSERVABLES: Obs[] = [
  { name: 'tx-size', observable: 'byte length of the unproven withdraw call transaction', get: (s) => s.txBytes },
  {
    name: 'transcript-shape',
    observable: 'op count of the public transcript (carried by the on-chain transaction)',
    get: (s) => s.transcriptOps,
  },
  { name: 'ledger-shape', observable: 'growth of the serialized public contract state (bytes)', get: (s) => s.stateDelta },
  { name: 'timing', observable: 'owner-device wall time: PIN -> bundle -> withdraw (simulator, ms)', get: (s) => s.execMs },
  { name: 'timing-txbuild', observable: 'owner-device wall time to build the unproven withdraw tx (ms)', get: (s) => s.buildMs },
];

const slotResult: DistinguisherResult = {
  distinguisher: 'slot-order',
  observer: 'setup',
  observable: 'position of the NORMAL slot among the 4 on-chain commitments and the 4 device bundles (chi-square)',
  n: N,
  accuracy: NaN,
  ci95Low: NaN,
  ci95High: NaN,
  pass: slots.commits.p > 0.01 && slots.bundles.p > 0.01 && slots.joint.p > 0.01,
  classifier: `commits chi2=${slots.commits.chi2.toFixed(2)} df=3 p=${slots.commits.p.toFixed(3)}; bundles chi2=${slots.bundles.chi2.toFixed(2)} df=3 p=${slots.bundles.p.toFixed(3)}; joint chi2=${slots.joint.chi2.toFixed(2)} df=15 p=${slots.joint.p.toFixed(3)}`,
};

const results: DistinguisherResult[] = [
  slotResult,
  flagParity(samples),
  ...OBSERVABLES.map((o) => scalar(o.name, o.observable, samples, o.get)),
  ...OBSERVABLES.map((o) => withHistory(o.name, o.observable, samples, o.get)),
];

// Diagnostics: the same observables broken down by slot position (never used to classify).
const diagnostics = Object.fromEntries(OBSERVABLES.map((o) => [o.name, byPosition(samples, o.get)]));

// 3. Proven tx size for the first PROVEN vaults (proved inside the first chunk).
if (provenRows.length > 0) {
  results.push(...provenSize(provenRows));
  const bySlot = [0, 1, 2, 3].map((p) => [...new Set(provenRows.filter((r) => r.slotPos === p).map((r) => r.bytes))].sort());
  notes.push(`proven tx bytes by slot position 0..3: ${JSON.stringify(bySlot)}`);
}
results.push(guardianControl(samples));

notes.push(
  'pass band: |accuracy - 50%| <= 4.2 pp at n >= 1000 held-out test trials; smaller samples pass when the 95% Wilson CI contains 50%.',
);
notes.push('train/test split is by vault, so no vault contributes to both halves.');
notes.push('HAR and IndexedDB write-order distinguishers run against the app with Playwright (src/app-hooks.ts); not in this run.');

// Who can actually see each observable (the verdict is the same; this says how much it matters).
const EXPOSURE: Record<string, string> = {
  'slot-order': 'chain + owner device',
  'flag-parity': 'chain',
  'tx-size': 'prover only (the unproven tx also carries the PIN and owner secret in plaintext)',
  'transcript-shape': 'chain',
  'ledger-shape': 'chain',
  timing: 'owner device',
  'timing-txbuild': 'owner device',
  'tx-size-proven': 'chain',
  'control-guardian-key': 'guardian only (by design)',
};
const exposureOf = (name: string) => EXPOSURE[name.replace(/@history$/, '')] ?? 'unknown';

const round = (v: number) => (Number.isNaN(v) ? null : +v.toFixed(4));
const out = {
  recordedAt: new Date().toISOString(),
  n: N,
  harness: results.map((r) => ({
    distinguisher: r.distinguisher,
    observer: r.observer,
    exposure: exposureOf(r.distinguisher),
    n: r.n,
    accuracy: round(r.accuracy),
    ci95Low: round(r.ci95Low),
    ci95High: round(r.ci95High),
    pass: r.pass,
    observable: r.observable,
    classifier: r.classifier,
    ...(r.control ? { control: true } : {}),
  })),
  slotChiSquareP: +slots.commits.p.toFixed(4),
  slotOrder: slots,
  diagnosticsBySlotPosition: diagnostics,
  provenTxBytes: provenRows,
  runtimeSeconds: Number(secs()),
  notes,
};
writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
log(`wrote ${OUT}`);

const pct = (v: number | null) => (v === null ? '    -  ' : `${(v * 100).toFixed(1)}%`.padStart(7));
for (const r of out.harness) {
  console.log(
    `${r.distinguisher.padEnd(26)} ${r.observer.padEnd(9)} n=${String(r.n).padEnd(5)} acc ${pct(r.accuracy)}  CI [${pct(r.ci95Low)},${pct(r.ci95High)}]  ${r.control ? 'CONTROL ' : ''}${r.pass ? 'PASS' : 'FAIL'}`,
  );
}
for (const n of notes) console.log(`note: ${n}`);
const failed = out.harness.filter((r) => !r.pass);
if (failed.length) {
  console.log(`\n${failed.length} FAILED: ${failed.map((r) => r.distinguisher).join(', ')}`);
  process.exitCode = 1;
}
