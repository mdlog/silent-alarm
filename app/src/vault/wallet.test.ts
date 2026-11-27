// Wallet discovery (1AM only), wallet errors, and the network the wallet points at.
import type { InitialAPI } from '@midnightntwrk/dapp-connector-api';
import { errorMessage } from '../lib/format';
import { find1AM, isDisconnected, walletNetwork } from './wallet';

const connector = (over: Partial<InitialAPI>): InitialAPI => ({
  rdns: '',
  name: '',
  icon: '',
  apiVersion: '4.0.0',
  connect: async () => {
    throw new Error('not in tests');
  },
  ...over,
});

describe('find1AM', () => {
  it('finds 1AM by its rdns and ignores every other wallet', () => {
    const w = find1AM({
      'b2c-uuid': connector({ rdns: 'org.example.other', name: 'Other', apiVersion: '4.0.1' }),
      '30e694e2-uuid': connector({ rdns: 'io.lace.wallet', name: 'lace', apiVersion: '4.1.0' }),
      '1am': connector({ rdns: 'com.midnight.1am', name: '1AM', apiVersion: '4.0.0' }),
    });
    expect(w).toMatchObject({ id: 'com.midnight.1am', label: '1AM', apiVersion: '4.0.0' });
    expect(find1AM({ lace: connector({ rdns: 'io.lace.wallet', apiVersion: '4.1.0' }) })).toBeNull();
  });

  it('recognises 1AM by its injection key when it gives no rdns, and only then', () => {
    expect(find1AM({ '1am': connector({ name: 'whatever' }) })).toMatchObject({ id: 'com.midnight.1am', label: '1AM' });
    expect(find1AM({ '1am': connector({ rdns: 'io.lace.wallet' }) })).toBeNull();
  });

  it('skips connectors that are not API v4 or cannot connect', () => {
    expect(
      find1AM({
        old: connector({ rdns: 'com.midnight.1am', apiVersion: '3.0.0' }),
        broken: { rdns: 'com.midnight.1am', name: '1AM', icon: '', apiVersion: '4.0.0' } as unknown as InitialAPI,
        bad: connector({ rdns: 'com.midnight.1am', apiVersion: 'canary' }),
      }),
    ).toBeNull();
  });

  it('takes the newest API version when 1AM injects twice', () => {
    expect(
      find1AM({
        '1am': connector({ rdns: 'com.midnight.1am', apiVersion: '4.0.0' }),
        'f00-uuid': connector({ rdns: 'com.midnight.1am', apiVersion: '4.2.0' }),
      })?.apiVersion,
    ).toBe('4.2.0');
  });

  it('shows only an inline image icon', () => {
    expect(find1AM({ '1am': connector({ icon: 'https://tracker.example/icon.png' }) })?.icon).toBeNull();
    expect(find1AM({ '1am': connector({ icon: 'data:image/png;base64,iVBORw0KGgo=' }) })?.icon).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it('returns null when no wallet is injected', () => {
    expect(find1AM(undefined)).toBeNull();
  });
});

describe('wallet errors', () => {
  it("shows the wallet's own reason that Midnight.js puts on cause", () => {
    const cause = Object.assign(new Error('APIError: Insufficient DUST to pay the fee'), { code: 'InternalError' });
    const e = new Error(
      "balanceTx rejected the transaction (circuit 'deposit'). The provider's own failure is on `cause`, with its message redacted of anything that could carry transaction or witness material; read the provider's own logs for the unredacted detail.",
      { cause },
    );
    expect(errorMessage(e)).toBe(
      "The wallet would not pay the fee for this transaction (circuit 'deposit') (balanceTx). Wallet says: APIError: Insufficient DUST to pay the fee [InternalError]",
    );
    expect(errorMessage(new Error('Access to wallet api denied'))).toBe('Access to wallet api denied');
  });

  // 27 Nov 2026, Preview: a clawback on a normal withdrawal failed in the circuit, on this
  // machine, and the message blamed the wallet ("Wallet says: …").
  it('does not put a contract refusal in the wallet\'s mouth', () => {
    const assert = new Error('failed assert: flag is not DURESS');
    const e = Object.assign(
      new Error('Unexpected error executing scoped transaction: failed assert: flag is not DURESS', {
        cause: new Error("Error executing circuit 'clawback'", { cause: assert }),
      }),
      { code: 'MIDNIGHT_JS_P_CONTRACT_EXECUTION_FAILED' },
    );
    expect(errorMessage(e)).toBe(
      "flag is not DURESS [MIDNIGHT_JS_P_CONTRACT_EXECUTION_FAILED] Details: Error executing circuit 'clawback' ← failed assert: flag is not DURESS",
    );
  });

  // 27 Nov 2026, Preview: twice, the first call after 1AM sat idle for 10+ minutes came
  // back "Request failed" at once, and the same call went through on the next try.
  it('says to try again when 1AM refuses a call without a reason', () => {
    const e = new Error("balanceTx rejected the transaction (circuit 'finalize'). The provider's own failure is on `cause`.", {
      cause: new Error('Request failed'),
    });
    expect(errorMessage(e)).toBe(
      "The wallet would not pay the fee for this transaction (circuit 'finalize') (balanceTx). Wallet says: Request failed. " +
        '1AM gave no reason. After it has sat idle, its first answer can be this; open 1AM and try again.',
    );
  });

  it('names the prover, not the wallet, when proving fails: it may be a proof server on this machine', () => {
    const e = new Error("proveTx rejected the transaction (circuit 'withdraw'). The provider's own failure is on `cause`.", {
      cause: new Error('Failed to fetch'),
    });
    expect(errorMessage(e)).toBe("The prover would not prove this transaction (circuit 'withdraw') (proveTx). Prover says: Failed to fetch");
  });
});

describe('walletNetwork', () => {
  const cfg = (over: Record<string, string>) => ({
    getConfiguration: async () =>
      ({
        networkId: 'preview',
        indexerUri: 'https://api-preview.1am.xyz/api/v4/graphql?session_token=t',
        indexerWsUri: 'wss://api-preview.1am.xyz/api/v4/graphql/ws?session_token=t',
        substrateNodeUri: '',
        proverServerUri: 'https://api-preview.1am.xyz',
        ...over,
      }) as Awaited<ReturnType<import('@midnightntwrk/dapp-connector-api').ConnectedAPI['getConfiguration']>>,
  });

  it("accepts 1AM's empty node URI: the app never talks to a node", async () => {
    expect(await walletNetwork(cfg({}))).toEqual({
      networkId: 'preview',
      indexer: {
        queryURL: 'https://api-preview.1am.xyz/api/v4/graphql?session_token=t',
        subscriptionURL: 'wss://api-preview.1am.xyz/api/v4/graphql/ws?session_token=t',
      },
    });
  });

  it('still rejects a missing indexer or network id, without echoing the value', async () => {
    await expect(walletNetwork(cfg({ indexerUri: '' }))).rejects.toThrow("The wallet's indexerUri must be a http: or https: URL with a host.");
    await expect(walletNetwork(cfg({ indexerWsUri: 'https://x.y/ws?session_token=secret' }))).rejects.toThrow(/indexerWsUri must be a ws: or wss:/);
    await expect(walletNetwork(cfg({ networkId: '' }))).rejects.toThrow(/networkId/);
  });
});

describe('isDisconnected', () => {
  it("spots 1AM's Disconnected code on the error or on a Midnight.js cause", () => {
    const own = Object.assign(new Error('Wallet or network changed — please reconnect'), { code: 'Disconnected' });
    expect(isDisconnected(own)).toBe(true);
    expect(isDisconnected(new Error('balanceTx rejected the transaction.', { cause: own }))).toBe(true);
    expect(isDisconnected(new Error('Connection expired — please reconnect'))).toBe(true);
    expect(isDisconnected(Object.assign(new Error('Insufficient funds'), { code: 'InternalError' }))).toBe(false);
  });
});
