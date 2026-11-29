// What any chain observer sees of the two withdrawals: the vault's public ledger right after the duress withdrawal
// (before the clawback), read from the public Preview indexer and decoded with the compiled contract's ledger().
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { ContractState } from '@midnight-ntwrk/compact-runtime';
import { ledger } from '../contracts/src/managed/vault/contract/index.js';
import { writeFileSync } from 'node:fs';

const IDX = 'https://indexer.preview.midnight.network/api/v4/graphql';
const [address, height, ...hashes] = process.argv.slice(2);
const pdp = indexerPublicDataProvider(IDX, IDX.replace('https', 'wss') + '/ws');
const read = await pdp.queryContractState(address, { type: 'blockHeight', blockHeight: Number(height) });
const cs = read.contractState ?? read;
const state = typeof cs.deserialize === 'function' ? cs.deserialize({ v9: ContractState }) : cs;
const l = ledger(state.data);
const hex = (u) => Buffer.from(u).toString('hex');
const pt = (p) => ({ x: p.x.toString(16), y: p.y.toString(16) });
const pending = [...l.pending].map(([id, p]) => ({ id: Number(id), dest: hex(p.dest.bytes), amount: p.amount.toString(), unlockAt: Number(p.unlockAt), phase: Number(p.phase), flag: { c1: pt(p.flag.c1), c2: pt(p.flag.c2) } }));
const sizes = {};
for (const h of hashes) {
  const r = await fetch(IDX, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: `{ transactions(offset: { hash: "${h}" }) { hash block { height timestamp } ... on RegularTransaction { raw } } }` }) }).then((r) => r.json());
  const t = r.data?.transactions?.[0];
  sizes[h] = { block: t?.block?.height, time: t?.block?.timestamp, bytes: t?.raw ? t.raw.length / 2 : null, err: r.errors?.[0]?.message };
}
const out = { address, height: Number(height), vaultBalance: l.vaultBalance.toString(), outstanding: l.outstanding.toString(), frozen: l.frozen, pending, txs: sizes };
writeFileSync(new URL('./out/chainview.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
