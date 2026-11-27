// Owner setup: deploy a vault from the guardian's bundle, then fund it.
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ShieldCheck } from 'lucide-react';
import { ChainGate } from '../components/Chrome';
import { Button, PageTitle } from '../components/ui';
import { parseUserAddress } from '../lib/address';
import { decodeBundle } from '../lib/bundle';
import { errorMessage, fmtDelay, shortHex, toUnits } from '../lib/format';
import { Link, navigate } from '../router';
import { act, addVault, getState, recordEvent, setPendingGuardian, toast, useStore, walletDropped } from '../store';
import { CHAIN_LABEL, DEFAULT_NETWORK } from '../vault/wallet';

const DELAYS = [
  { s: 900, note: 'Testing' },
  { s: 3_600, note: 'Short' },
  { s: 86_400, note: 'Recommended' },
];

export function OwnerSetup() {
  const s = useStore();
  const pg = s.pendingGuardian;
  const [bundleText, setBundleText] = useState(pg?.bundleText ?? '');
  const [name, setName] = useState(pg?.name ?? 'My vault');
  const [recovery, setRecovery] = useState('');
  const [delay, setDelay] = useState(86_400);
  const [cap, setCap] = useState('100');
  const [deposit, setDeposit] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  // The guardian's bundle can arrive after this page opened (setup in another tab, or restored after a reload).
  useEffect(() => {
    if (pg?.bundleText) setBundleText((t) => t || pg.bundleText);
  }, [pg?.bundleText]);

  const deploy = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const bundle = decodeBundle(bundleText);
      const rec = parseUserAddress(recovery);
      const capUnits = toUnits(cap);
      const depUnits = deposit.trim() ? toUnits(deposit) : 0n;
      if (capUnits <= 0n) throw new Error('The cap must be positive.');
      const chain = await import('../vault/chain');
      const ctx = getState().chainCtx as import('../vault/chain').ChainContext;
      const walletName = s.wallet?.name ?? 'your wallet';
      setWorking(`Deploying: confirm in ${walletName}…`);
      // Between the wallet's last stage and the end of setup the button stays busy:
      // a second click here would deploy a second vault.
      const t0 = performance.now();
      const { address, txHash, block } = await chain.deployVault(ctx, { name, bundle, recovery: rec, delaySecs: delay, cap: capUnits }, (st) =>
        setWorking(st ? `Deploy: ${st}…` : 'Deployed: waiting for the indexer…'),
      );
      recordEvent({ vaultId: address, circuit: 'deploy', ok: true, message: `Deployed "${name}"`, at: Math.floor(Date.now() / 1000), txHash, block, ms: performance.now() - t0 });
      setPendingGuardian(null);
      // Guardian setup ran in this same browser (a one-browser test): hold both roles.
      if (chain.holdsGuardianKeyFor(bundle.guardianPk)) await chain.joinAsGuardian(ctx, address, name);
      let v = await chain.openVault(ctx, chain.savedVaults(ctx.session).find((x) => x.address === address)!);
      if (depUnits > 0n) {
        setWorking(`Depositing: confirm in ${walletName}…`);
        const d = await act(v, 'deposit', () => v.deposit(depUnits));
        if (!d.ok) toast('fail', 'Deposit failed', d.message);
        v = await chain.openVault(ctx, chain.savedVaults(ctx.session).find((x) => x.address === address)!);
      }
      addVault(v);
      toast('ok', 'Vault deployed', v.hasGuardianKey ? 'Next: activate it on the Guardian page (prove the guardian key).' : 'Next: the guardian opens it by address and activates it.');
      navigate(v.hasGuardianKey ? '/guardian' : '/owner');
    } catch (x) {
      console.error('[silent-alarm] owner setup failed', x);
      if (!walletDropped(x)) setErr(errorMessage(x));
    } finally {
      setWorking(null);
    }
  };

  const form = (
    <div className="setup-layout">
      <form className="setup-main-card" onSubmit={deploy}>
        <div className="setup-step-head">
          <span>01</span>
          <div>
            <h2>Pair your guardian's bundle</h2>
            <p>Four encrypted flags. Your phone keeps them, but cannot tell which one the normal PIN opens.</p>
          </div>
        </div>
        <textarea
          className="bundle-input"
          placeholder={'Paste the owner slot bundle here…\n{"v":1,"kind":"silent-alarm/owner-bundle",…}'}
          value={bundleText}
          onChange={(e) => setBundleText(e.target.value)}
          aria-label="Owner slot bundle"
        />
        {!bundleText.trim() && (
          <p className="setup-inline-note">
            The guardian makes this bundle in <Link to="/guardian/setup">guardian setup</Link>. Testing both roles alone? Run it in this browser first:
            the bundle fills in here.
          </p>
        )}
        <label className="setup-field-label">
          Vault name <span>ONLY ON THIS DEVICE</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="setup-field-label">
          Recovery address <span>WHERE CLAWED-BACK NIGHT GOES · IMMUTABLE</span>
          <input
            className="mono-input"
            placeholder={`mn_addr_${DEFAULT_NETWORK}1… (a cold address, not this phone's)`}
            value={recovery}
            onChange={(e) => setRecovery(e.target.value)}
          />
        </label>

        <div className="setup-step-head field-step-head">
          <span>02</span>
          <div>
            <h2>Set the vault policy</h2>
            <p>Written into the contract at deploy. A coerced you cannot loosen it later.</p>
          </div>
        </div>
        <div className="delay-options delay-options-3" role="group" aria-label="Time-lock">
          {DELAYS.map((d) => (
            <button type="button" className={delay === d.s ? 'selected' : ''} key={d.s} onClick={() => setDelay(d.s)} aria-pressed={delay === d.s}>
              <span>{fmtDelay(d.s)}</span>
              <small>{d.note}</small>
              <i>{delay === d.s ? '●' : '○'}</i>
            </button>
          ))}
        </div>
        <div className="setup-number-fields">
          <label>
            Outstanding cap <span>NIGHT</span>
            <input inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} />
          </label>
          <label>
            First deposit <span>NIGHT · OPTIONAL</span>
            <input inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
          </label>
        </div>
        {err && (
          <p className="owner-error" role="alert">
            {err}
          </p>
        )}
        <Button type="submit" className="setup-next" disabled={!!working || !bundleText.trim() || !recovery.trim()}>
          {working ?? (
            <>
              Deploy and fund the vault <ArrowRight size={15} />
            </>
          )}
        </Button>
      </form>
      <aside className="setup-aside">
        <span className="aside-number">02 / 02</span>
        <h3>Your phone stays ordinary.</h3>
        <p>All four correct PINs look and feel exactly alike. The safety is in the delay and the guardian's private proof.</p>
        <div className="aside-rule" />
        <span className="section-label">YOUR VAULT</span>
        <div className="aside-vault-stat">
          <span>NETWORK</span>
          <strong>Midnight · {CHAIN_LABEL}</strong>
        </div>
        <div className="aside-vault-stat">
          <span>RECOVERY ADDRESS</span>
          <code>{recovery.trim() ? shortHex(recovery.trim(), 10, 8) : '—'}</code>
        </div>
        <div className="aside-vault-stat">
          <span>WITHDRAWAL TIME-LOCK</span>
          <strong>{fmtDelay(delay)}</strong>
        </div>
        <div className="aside-notice">
          <ShieldCheck size={15} />
          {CHAIN_LABEL}: every call is proved (by 1AM or your own proof server, see the wallet menu), then balanced and paid with DUST by{' '}
          {s.wallet?.name ?? '1AM'}.
        </div>
      </aside>
    </div>
  );

  return (
    <main className="setup-main">
      <Link to="/guardian/setup" className="back-home">
        <ArrowLeft size={14} /> Back to guardian setup
      </Link>
      <PageTitle
        kicker="OWNER SETUP · 02 OF 02"
        title={
          <>
            Choose a little
            <br />
            <em>more time.</em>
          </>
        }
        description="The time-lock, the cap and the recovery address are written into the contract and can never change."
      />
      <ChainGate>{form}</ChainGate>
    </main>
  );
}
