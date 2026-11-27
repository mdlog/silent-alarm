#!/usr/bin/env node
// Regenerates judges/snapshot.json, the evidence the /judges page shows:
//   testsPassed   <- every vitest suite, run here with the JSON reporter
//   provingBench  <- contracts/bench.json       (npm run bench)
//   harness, slotChiSquareP <- harness/results.json (npm run harness)
//   network, vaults, txs, quizPair <- judges/onchain.json (exported from the app after the on-chain run;
//                                    judges/preprod.json is still read if that is all there is)
// Missing inputs keep their previous value, so this is safe to run at any point.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => (existsSync(join(root, p)) ? JSON.parse(readFileSync(join(root, p), 'utf8')) : null);
const out = join(root, 'judges/snapshot.json');
const snap = read('judges/snapshot.json') ?? {};

const skipTests = process.argv.includes('--no-tests');
if (!skipTests) {
  const dir = mkdtempSync(join(tmpdir(), 'sa-snap-'));
  let passed = 0;
  let failed = 0;
  for (const ws of ['packages/crypto', 'contracts', 'app', 'harness']) {
    const file = join(dir, `${ws.replace('/', '_')}.json`);
    try {
      execFileSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${file}`], { cwd: join(root, ws), stdio: 'ignore' });
    } catch {
      /* failures are counted from the report */
    }
    const r = JSON.parse(readFileSync(file, 'utf8'));
    passed += r.numPassedTests;
    failed += r.numFailedTests;
    console.error(`${ws}: ${r.numPassedTests} passed, ${r.numFailedTests} failed`);
  }
  if (failed) {
    console.error(`${failed} test(s) failing: not recording testsPassed.`);
    process.exitCode = 1;
  } else snap.testsPassed = passed;
}

const bench = read('contracts/bench.json');
if (bench) snap.provingBench = bench.provingBench;

const h = read('harness/results.json');
if (h) {
  // Classifier rows only (slot order is reported as its chi-square p-value).
  snap.harness = h.harness
    .filter((r) => typeof r.accuracy === 'number')
    .map(({ distinguisher, observer, exposure, n, accuracy, ci95Low, ci95High, pass, control }) => ({
      distinguisher,
      observer,
      exposure,
      n,
      accuracy,
      ci95Low,
      ci95High,
      pass,
      ...(control ? { control: true } : {}),
    }));
  snap.slotChiSquareP = h.slotChiSquareP;
  if (h.slotOrder) {
    snap.slotOrderP = Object.fromEntries(['commits', 'bundles', 'joint'].map((k) => [k, h.slotOrder[k]?.p ?? null]));
  }
}

const pre = read('judges/onchain.json') ?? read('judges/preprod.json');
if (pre) {
  snap.network = pre.network ?? snap.network ?? null;
  snap.vaults = pre.vaults ?? snap.vaults ?? [];
  snap.txs = pre.txs ?? snap.txs ?? [];
  snap.quizPair = pre.quizPair ?? snap.quizPair ?? null;
}

snap.recordedAt = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const ordered = {
  recordedAt: snap.recordedAt,
  network: snap.network ?? null,
  vaults: snap.vaults ?? [],
  txs: snap.txs ?? [],
  quizPair: snap.quizPair ?? null,
  harness: snap.harness ?? [],
  slotChiSquareP: snap.slotChiSquareP ?? null,
  slotOrderP: snap.slotOrderP ?? null,
  testsPassed: snap.testsPassed ?? null,
  provingBench: snap.provingBench ?? [],
};
writeFileSync(out, `${JSON.stringify(ordered, null, 2)}\n`);
console.error(`wrote judges/snapshot.json (tests ${ordered.testsPassed}, harness ${ordered.harness.length}, bench ${ordered.provingBench.length}, txs ${ordered.txs.length})`);
