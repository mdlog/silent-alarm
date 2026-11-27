import { ContractNotFoundError } from '@midnight-ntwrk/midnight-js-contracts';

// A deploy can be final while the wallet's indexer still answers "no such contract":
// on 27 Nov 2026 1AM's Preview indexer lagged the deploy by a few seconds, and the
// owner flow failed with CONTRACT_NOT_FOUND on a vault that was on chain.
// Midnight.js's findDeployedContract reads queryContractState once and gives up on
// null, so the owner flow polls that same read until the state shows up.

export interface WaitOptions {
  /** Give up after this long. Default 2 min. */
  timeoutMs?: number;
  /** Pause between reads. Default 2 s. */
  intervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/** Reads `query(address)` until it returns a state, or throws once `timeoutMs` has passed. */
export async function waitForContractState<T>(
  query: (address: string) => Promise<T | null | undefined>,
  address: string,
  { timeoutMs = 120_000, intervalMs = 2_000, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: WaitOptions = {},
): Promise<T> {
  const start = now();
  for (;;) {
    const read = await query(address);
    if (read != null) return read;
    const waited = now() - start;
    if (waited >= timeoutMs) {
      throw new Error(
        `Vault ${address} is deployed, but the indexer has not shown it after ${Math.round(waited / 1000)} s. ` +
          'Open it from the Owner page in a minute.',
      );
    }
    await sleep(Math.min(intervalMs, timeoutMs - waited));
  }
}

/**
 * Runs `work` again while it fails with ContractNotFoundError, up to `timeoutMs`.
 * The indexer's answers are not monotonic: on 27 Nov 2026 a read found a new vault and
 * the next read, inside findDeployedContract, did not. Any other error is thrown at once.
 */
export async function retryWhileNotFound<T>(
  work: () => Promise<T>,
  { timeoutMs = 120_000, intervalMs = 2_000, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: WaitOptions = {},
): Promise<T> {
  const start = now();
  for (;;) {
    try {
      return await work();
    } catch (e) {
      const waited = now() - start;
      if (!(e instanceof ContractNotFoundError) || waited >= timeoutMs) throw e;
      await sleep(Math.min(intervalMs, timeoutMs - waited));
    }
  }
}
