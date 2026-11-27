// Proving benchmark: builds real unproven call transactions from simulator state
// and times each proof on a local proof server (ledger v9 era => proof-server 9.x).
//   docker run -d --name silentalarm-proof-server -p 127.0.0.1:6301:6300 midnightntwrk/proof-server:9.0.2
//   npm run compile && PROOF_SERVER=http://127.0.0.1:6301 npm run bench
// Prints a JSON array shaped like JudgeSnapshot.provingBench (PRD §7b).
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { selectBundle } from '@silent-alarm/crypto';
import { createUnprovenCallTxFromInitialStates } from '@midnight-ntwrk/midnight-js-contracts';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import {
  LedgerParameters,
  ZswapChainState,
  sampleCoinPublicKey,
  sampleEncryptionPublicKey,
} from '@midnight-ntwrk/midnight-js-protocol/v9';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import {
  SerializedContractState,
  SerializedLedgerParameters,
  SerializedZswapChainState,
} from '@midnight-ntwrk/midnight-js-types';
import { Contract } from '../src/managed/vault/contract/index.js';
import { minUnlockAt, newVault, typePinAndWithdraw } from '../src/scenario';
import { CIRCUITS, type CircuitName } from '../src/simulator';
import { type VaultPrivateState, witnesses } from '../src/witnesses';

const URL_ = process.env.PROOF_SERVER ?? 'http://127.0.0.1:6301';
const RUNS = Number(process.argv[2] ?? 3);
const ZK_DIR = fileURLToPath(new URL('../src/managed/vault', import.meta.url));

const verifierKeys = Object.fromEntries(
  CIRCUITS.map((c) => [c, new Uint8Array(readFileSync(`${ZK_DIR}/keys/${c}.verifier`))]),
) as Record<CircuitName, Uint8Array>;

// ---- simulator: the state each proof runs against ----
const f = await newVault({ register: false, delaySecs: 900n, cap: 1_000n });
const { sim } = f;
const dest = { bytes: new Uint8Array(32).fill(9) };
const owner = sim.privateState('owner');
const guardian = { guardianSk: f.guardianSk };
const states: Partial<Record<CircuitName, Uint8Array>> = {};
states.registerGuardian = sim.deployedState(verifierKeys).serialize();
await sim.call('guardian', 'registerGuardian');
states.deposit = sim.deployedState(verifierKeys).serialize();
await sim.call('stranger', 'deposit', 2_000n);
states.withdraw = sim.deployedState(verifierKeys).serialize();
const unlockAt = minUnlockAt(sim);
const duressSel = { pin: f.pins.duress[0], bundle: selectBundle(f.setup.bundles, f.pins.duress[0], f.setup.commits)! };
await typePinAndWithdraw(sim, f.pins.normal, dest, 100n, unlockAt); // id 0
await typePinAndWithdraw(sim, f.pins.duress[0], dest, 100n, unlockAt); // id 1
states.clawback = sim.deployedState(verifierKeys).serialize();
await sim.call('guardian', 'clawback', 1n);
states.sweep = sim.deployedState(verifierKeys).serialize();

// ---- real unproven txs -> proof server ----
const zkConfigProvider = new NodeZkConfigProvider(ZK_DIR);
const proofProvider = httpClientProofProvider(URL_, zkConfigProvider);
const compiledContract = CompiledContract.make('vault', Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(ZK_DIR),
);
const zswapChain = SerializedZswapChainState.fromBytes('v9', new ZswapChainState().serialize());
const params = SerializedLedgerParameters.fromBytes('v9', LedgerParameters.initialParameters().serialize());

type Case = { circuit: CircuitName; ps: VaultPrivateState; args: unknown[] };
const cases: Case[] = [
  { circuit: 'registerGuardian', ps: guardian, args: [] },
  { circuit: 'deposit', ps: {}, args: [500n] },
  { circuit: 'withdraw', ps: { ...owner, selection: duressSel }, args: [dest, 100n, unlockAt] },
  { circuit: 'clawback', ps: guardian, args: [1n] },
  { circuit: 'sweep', ps: guardian, args: [0n] },
];

const bench: { circuit: string; proverKeyMB: number; seconds: number[] }[] = [];
for (const c of cases) {
  const seconds: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const data = await createUnprovenCallTxFromInitialStates(
      zkConfigProvider,
      {
        compiledContract,
        circuitId: c.circuit,
        contractAddress: sim.address,
        ...(c.args.length ? { args: c.args } : {}),
        coinPublicKey: sampleCoinPublicKey(),
        initialContractState: SerializedContractState.fromBytes('v9', states[c.circuit]!),
        initialZswapChainState: zswapChain,
        ledgerParameters: params,
        config: { networkId: 'undeployed', ttlSeconds: 600 },
        initialPrivateState: c.ps,
      } as never,
      sampleEncryptionPublicKey(),
    );
    const t0 = performance.now();
    await proofProvider.proveTx(data.private.unprovenTx);
    seconds.push(+((performance.now() - t0) / 1000).toFixed(2));
  }
  const proverKeyMB = +(statSync(`${ZK_DIR}/keys/${c.circuit}.prover`).size / 1e6).toFixed(2);
  bench.push({ circuit: c.circuit, proverKeyMB, seconds });
  console.error(`${c.circuit}: ${seconds.join(' / ')} s (prover key ${proverKeyMB} MB)`);
}
const result = { proofServer: URL_, recordedAt: new Date().toISOString(), provingBench: bench };
// Read by `npm run snapshot` (root) into judges/snapshot.json.
writeFileSync(fileURLToPath(new URL('../bench.json', import.meta.url)), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
