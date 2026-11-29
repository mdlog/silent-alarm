// The calls this browser made, in the shape judges/onchain.json holds (see README).
import type { TxRecord } from '../types';
import type { TxEvent } from '../vault/types';

/** A call the contract itself refused: its circuit failed an assert, so nothing was sent. */
const refusedByContract = (e: TxEvent) => !e.ok && /CONTRACT_EXECUTION_FAILED|failed assert/.test(e.message);

/**
 * One vault's calls, oldest first: every confirmed transaction and every call the contract
 * refused. A wallet that would not answer or an indexer that briefly lost the contract
 * says nothing about the contract, so those failures are not evidence and are left out.
 * With `explorer` (see explorerFor), each confirmed transaction links to its page there.
 */
export function evidenceTxs(vaultName: string, vaultId: string, newestFirst: TxEvent[], explorer: string | null = null): TxRecord[] {
  return newestFirst
    .filter((e) => e.vaultId === vaultId && (e.ok || refusedByContract(e)))
    .reverse()
    .map((e) => ({
      vault: vaultName,
      circuit: e.circuit,
      txHash: e.txHash ?? '',
      block: e.block ?? 0,
      timestamp: new Date(e.at * 1000).toISOString(),
      outcome: e.ok ? 'confirmed' : 'rejected-at-proving',
      message: e.message,
      // A refusal never reached the chain, so it has nothing to link to.
      explorerUrl: explorerTxUrl(explorer, e.txHash) ?? '',
    }));
}

/**
 * A transaction's page on the explorer, or null without an explorer or a hash. Midnight Explorer
 * serves transactions at /transactions/0x<hash> (its /tx/<hash> path is a 404).
 */
export function explorerTxUrl(explorer: string | null, txHash: string | undefined): string | null {
  const hex = txHash?.replace(/^0x/i, '');
  return explorer && hex ? `${explorer}/transactions/0x${hex}` : null;
}
