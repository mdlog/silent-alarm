// One generation chunk, run in its own process by run.ts. Long single-process runs
// slow to a crawl (heap grows by ~3 GB over 800 vaults and GC thrashes), so the
// N vaults are generated in chunks of independent fresh processes and merged.
//   GEN_VAULTS=200 GEN_OFFSET=0 GEN_PROVE=12 GEN_OUT=chunk.json vite-node src/gen.ts
import { writeFileSync } from 'node:fs';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { ZK_DIR, generateTrials } from './samples';

const vaults = Number(process.env.GEN_VAULTS ?? 200);
const offset = Number(process.env.GEN_OFFSET ?? 0);
const prove = Number(process.env.GEN_PROVE ?? 0);
const proofServer = process.env.PROOF_SERVER ?? 'http://127.0.0.1:6301';
const out = process.env.GEN_OUT;
if (!out) throw new Error('GEN_OUT is required');

const t0 = performance.now();
const secs = () => ((performance.now() - t0) / 1000).toFixed(0);
const { samples, kept } = await generateTrials({
  vaults,
  history: 1,
  keepVaults: prove,
  onProgress: (done) => {
    if (done % 50 === 0 || done === vaults) console.error(`    vaults ${offset + done} (${secs()}s in chunk)`);
  },
});

const proven: { vault: number; cls: string; role: string; bytes: number; slotPos: number }[] = [];
const notes: string[] = [];
if (prove > 0) {
  const reachable = await fetch(proofServer, { signal: AbortSignal.timeout(3000) }).then(
    () => true,
    () => false,
  );
  if (!reachable) notes.push(`proven tx size skipped: no proof server at ${proofServer}`);
  else {
    console.error(`    proving ${kept.length} withdraw txs (${prove} vaults) on ${proofServer}`);
    const prover = httpClientProofProvider(proofServer, new NodeZkConfigProvider(ZK_DIR));
    for (const [i, k] of kept.entries()) {
      const p = (await prover.proveTx(k.tx as never)) as { serialize(): Uint8Array };
      const s = samples.find((x) => x.vault === k.vault && x.cls === k.cls && x.role === k.role)!;
      proven.push({ vault: k.vault + offset, cls: k.cls, role: k.role, bytes: p.serialize().length, slotPos: s.slotPos });
      if ((i + 1) % 6 === 0) console.error(`    ${i + 1}/${kept.length} proven (${secs()}s in chunk)`);
    }
  }
}

writeFileSync(
  out,
  JSON.stringify(
    { samples: samples.map((s) => ({ ...s, vault: s.vault + offset })), proven, notes },
    (_k, v) => (typeof v === 'bigint' ? `${v}n` : v),
  ),
);
