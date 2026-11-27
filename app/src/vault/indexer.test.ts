// After a deploy is final, the indexer can still answer "no such contract" for a while.
// The owner flow waits for the state instead of failing on a vault that exists.
import { ContractNotFoundError } from '@midnight-ntwrk/midnight-js-contracts';
import { retryWhileNotFound, waitForContractState } from './indexer';

const ADDR = 'bdc8ab3547256ac76faeffe6561cdcb8cf6447592f69f11b1c709060a8bbc38a';

/** A clock that only moves when the code under test sleeps. */
function fakeClock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

describe('waitForContractState', () => {
  it('polls past "not found yet" and returns the state once the indexer has it', async () => {
    const answers = [null, null, { state: 'vault' }];
    const asked: string[] = [];
    const query = async (address: string) => {
      asked.push(address);
      return answers.shift() ?? null;
    };
    const clock = fakeClock();

    const read = await waitForContractState(query, ADDR, { ...clock, intervalMs: 1_000, timeoutMs: 60_000 });

    expect(read).toEqual({ state: 'vault' });
    expect(asked).toEqual([ADDR, ADDR, ADDR]);
    expect(clock.now()).toBe(2_000);
  });

  it('returns at once when the indexer already knows the contract', async () => {
    const clock = fakeClock();
    const read = await waitForContractState(async () => ({ state: 'vault' }), ADDR, clock);
    expect(read).toEqual({ state: 'vault' });
    expect(clock.now()).toBe(0);
  });

  it('gives up after the bound, saying the vault is deployed and where to open it', async () => {
    let calls = 0;
    const clock = fakeClock();
    const waiting = waitForContractState(
      async () => {
        calls++;
        return null;
      },
      ADDR,
      { ...clock, intervalMs: 2_000, timeoutMs: 10_000 },
    );

    await expect(waiting).rejects.toThrow(`Vault ${ADDR} is deployed`);
    await expect(waiting).rejects.toThrow(/Open it by address/);
    expect(clock.now()).toBeLessThanOrEqual(10_000);
    expect(calls).toBe(6); // t = 0, 2, 4, 6, 8, 10 s
  });
});

// 27 Nov 2026, Preview: the deploy wait read the new vault's state, then Midnight.js's
// findDeployedContract read the same address a moment later and got null. The
// indexer's answers are not monotonic, so a lookup right after a deploy retries.
describe('retryWhileNotFound', () => {
  const notFound = () => new ContractNotFoundError(`No contract deployed at contract address '${ADDR}'`);

  it('retries a lookup the indexer answers with "no contract", until it finds it', async () => {
    let calls = 0;
    const clock = fakeClock();
    const found = await retryWhileNotFound(
      async () => {
        if (++calls < 3) throw notFound();
        return 'handle';
      },
      { ...clock, intervalMs: 2_000, timeoutMs: 60_000 },
    );
    expect(found).toBe('handle');
    expect(calls).toBe(3);
    expect(clock.now()).toBe(4_000);
  });

  it('throws any other error at once', async () => {
    let calls = 0;
    const clock = fakeClock();
    const failing = retryWhileNotFound(
      async () => {
        calls++;
        throw new Error('Verifier key mismatch');
      },
      clock,
    );
    await expect(failing).rejects.toThrow('Verifier key mismatch');
    expect(calls).toBe(1);
    expect(clock.now()).toBe(0);
  });

  it('gives up after the bound with the indexer\'s own error', async () => {
    let calls = 0;
    const clock = fakeClock();
    const failing = retryWhileNotFound(
      async () => {
        calls++;
        throw notFound();
      },
      { ...clock, intervalMs: 2_000, timeoutMs: 6_000 },
    );
    await expect(failing).rejects.toBeInstanceOf(ContractNotFoundError);
    expect(calls).toBe(4); // t = 0, 2, 4, 6 s
  });
});
