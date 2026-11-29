// The on-chain app's own rules: when the guardian claws back, which bundle an owner
// may load after a re-arm, what the wallet menu shows, where proofs are made, and
// the call log that becomes judges/onchain.json.
import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { bundleFitsVault, decodeBundle, encodeBundle } from './lib/bundle';
import { evidenceTxs, explorerTxUrl } from './lib/evidence';
import { dustPercent } from './lib/format';
import { chainLead } from './vault/guardian';
import { proofServerUrl } from './vault/prover';
import type { TxEvent, VaultClient } from './vault/types';
import { connectHint, explorerFor } from './vault/wallet';

describe('guardian clawback lead on chain', () => {
  it('leaves at least five minutes to prove and land a clawback before the unlock', () => {
    expect(chainLead(900)).toBe(300);
    expect(chainLead(60)).toBe(300);
    expect(chainLead(3_600)).toBe(900);
    expect(chainLead(86_400)).toBe(900);
  });
});

describe('a new owner bundle after a re-arm', () => {
  const setup = () => {
    const pk = publicKey(sampleScalar());
    const s = makeVaultSetup({ pk });
    return decodeBundle(encodeBundle({ guardianPk: pk, commits: s.commits, bundles: s.bundles }));
  };
  it('fits the vault only when its four commitments are the ones on chain', () => {
    const fresh = setup();
    expect(bundleFitsVault(fresh, fresh.commits)).toBe(true);
    expect(bundleFitsVault(fresh, setup().commits)).toBe(false);
    expect(bundleFitsVault(fresh, fresh.commits.slice(0, 3))).toBe(false);
  });
});

describe('wallet menu', () => {
  it('shows DUST as a share of the cap only when both are on the same scale', () => {
    expect(dustPercent({ balance: 2_500n, cap: 5_000n })).toBe(50);
    expect(dustPercent({ balance: 0n, cap: 5_000n })).toBe(0);
    // What 1AM reported on Preview on 27 Nov 2026: a balance far above its own cap.
    expect(dustPercent({ balance: 2_303_021_265_231_668_571n, cap: 5_000_000_000n })).toBeNull();
    expect(dustPercent({ balance: 1n, cap: 0n })).toBeNull();
  });
  it('says what to do when 1AM refuses without a reason', () => {
    expect(connectHint('Request failed [InternalError]')).toMatch(/Open 1AM/);
    expect(connectHint('Wallet is locked — open 1AM to unlock it [InternalError]')).toBeNull();
    expect(connectHint('1AM is on the preprod network.')).toBeNull();
  });
});

describe('local proof server', () => {
  it('takes an http(s) URL and nothing else', () => {
    expect(proofServerUrl(' http://localhost:6300/ ')).toBe('http://localhost:6300');
    expect(proofServerUrl('http://127.0.0.1:6301')).toBe('http://127.0.0.1:6301');
    expect(() => proofServerUrl('localhost:6300')).toThrow('like http://localhost:6300');
    expect(() => proofServerUrl('ftp://localhost:6300')).toThrow('like http://localhost:6300');
  });
});

describe('the call log', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };
  const vault = { id: 'ab'.repeat(32), now: () => 1_700_000_000 } as unknown as VaultClient;

  it('logs a call that threw under the circuit it was for, and keeps it across a reload', async () => {
    vi.stubGlobal('localStorage', memory());
    vi.resetModules();
    const first = await import('./store');
    const e = await first.act(vault, 'rearm', async () => {
      throw new Error('No guardian key on this device.');
    });
    expect(e).toMatchObject({ circuit: 'rearm', ok: false, message: 'No guardian key on this device.' });

    vi.resetModules();
    const reloaded = await import('./store');
    expect(reloaded.getState().events[0]).toEqual(e);
    vi.unstubAllGlobals();
  });
});

describe('the evidence export (judges/onchain.json)', () => {
  const at = 1_795_746_387;
  const ev = (circuit: TxEvent['circuit'], ok: boolean, message: string, extra: Partial<TxEvent> = {}): TxEvent => ({
    vaultId: 'v1',
    circuit,
    ok,
    message,
    at,
    ms: 0,
    ...extra,
  });

  it('keeps confirmed calls and contract refusals, oldest first, and leaves out wallet and indexer trouble', () => {
    const newestFirst: TxEvent[] = [
      ev('sweep', true, 'Swept tainted #0 to recovery', { txHash: 'cc', block: 3 }),
      // The indexer briefly lost the contract: nothing was proved or sent.
      ev('sweep', false, "No public state found at contract address 'v1' [MIDNIGHT_JS_C_CONTRACT_NOT_FOUND]"),
      // 1AM refused to balance without a reason.
      ev('clawback', false, "The wallet would not pay the fee for this transaction (circuit 'clawback') (balanceTx). Wallet says: Request failed"),
      ev('clawback', false, "flag is not DURESS [MIDNIGHT_JS_P_CONTRACT_EXECUTION_FAILED] Details: Error executing circuit 'clawback' ← failed assert: flag is not DURESS"),
      ev('withdraw', true, 'Sent', { txHash: 'bb', block: 2 }),
      ev('withdraw', true, 'Sent', { vaultId: 'other', txHash: 'zz', block: 9 }),
      ev('deploy', true, 'Deployed', { txHash: 'aa', block: 1 }),
    ];
    const txs = evidenceTxs('E2E', 'v1', newestFirst);
    expect(txs.map((t) => [t.circuit, t.outcome, t.txHash])).toEqual([
      ['deploy', 'confirmed', 'aa'],
      ['withdraw', 'confirmed', 'bb'],
      ['clawback', 'rejected-at-proving', ''],
      ['sweep', 'confirmed', 'cc'],
    ]);
    expect(txs[0]).toMatchObject({ vault: 'E2E', block: 1, timestamp: new Date(at * 1000).toISOString(), explorerUrl: '' });
  });

  it('links each confirmed transaction to the explorer, and a refusal to nothing: it never reached the chain', () => {
    const txs = evidenceTxs(
      'E2E',
      'v1',
      [ev('clawback', false, 'flag is not DURESS [MIDNIGHT_JS_P_CONTRACT_EXECUTION_FAILED]'), ev('deploy', true, 'Deployed', { txHash: 'aa'.repeat(32), block: 1 })],
      'https://preview.midnightexplorer.com',
    );
    expect(txs.map((t) => t.explorerUrl)).toEqual([`https://preview.midnightexplorer.com/transactions/0x${'aa'.repeat(32)}`, '']);
  });
});

describe('explorer', () => {
  it('links a transaction hash in the call log, and nothing without one or without an explorer', () => {
    expect(explorerTxUrl('https://preview.midnightexplorer.com', 'ab12')).toBe('https://preview.midnightexplorer.com/transactions/0xab12');
    expect(explorerTxUrl('https://preview.midnightexplorer.com', '0xab12')).toBe('https://preview.midnightexplorer.com/transactions/0xab12');
    expect(explorerTxUrl(null, 'ab12')).toBeNull();
    expect(explorerTxUrl('https://preview.midnightexplorer.com', undefined)).toBeNull();
  });
  it('is known for Preview only', () => {
    expect(explorerFor('preview')).toBe('https://preview.midnightexplorer.com');
    expect(explorerFor('preprod')).toBeNull();
  });
});
