// New vault: guardian key and PINs (or the guardian's bundle), policy, deploy and fund,
// activate. One browser can do all four; with two, the guardian stops after step 1 and
// the owner starts from the guardian's bundle.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, KeyRound } from 'lucide-react';
import { PinCard } from '../components/GuardianConsole';
import { decodeBundle } from '../lib/bundle';
import { bigHex, errorMessage, fmtDelay, fmtNight, shortHex } from '../lib/format';
import { navigate } from '../router';
import { deployFromPolicy, deployInFlight, generateGuardianKey, openByAddress, parsePolicy, type PolicyInput } from '../shell/actions';
import { act, setPendingGuardian, toast, useStore } from '../store';
import { VaultNotOpenYet } from '../vault/errors';
import type { VaultClient } from '../vault/types';
import { CHAIN_LABEL, DEFAULT_NETWORK } from '../vault/wallet';
import { BundleBox, CopyButton, PageHead } from './common';

export const WIZARD_STEPS = ['key', 'policy', 'deploy', 'activate'] as const;
type Step = (typeof WIZARD_STEPS)[number];
const STEP_LABEL: Record<Step, string> = { key: 'Guardian key', policy: 'Policy', deploy: 'Deploy', activate: 'Activate' };

const DELAYS = [
  { s: 900, note: 'Testing' },
  { s: 3_600, note: 'Short' },
  { s: 86_400, note: 'Recommended' },
];

export function NewVaultSection() {
  const s = useStore();
  const deploying = !!deployInFlight();
  // Back on this page while a deploy runs: follow it rather than start over.
  const [step, setStep] = useState<Step>(() => (deployInFlight() ? 'deploy' : 'key'));
  const [imported, setImported] = useState<string | null>(null);
  const [vault, setVault] = useState<VaultClient | null>(null);
  const [stuck, setStuck] = useState<VaultNotOpenYet | null>(null);
  const [policy, setPolicy] = useState<PolicyInput>({
    name: s.pendingGuardian?.name ?? 'My vault',
    bundleText: '',
    recovery: '',
    delaySecs: 86_400,
    cap: '100',
    deposit: '',
  });
  const bundleText = imported ?? s.pendingGuardian?.bundleText ?? '';
  const at = WIZARD_STEPS.indexOf(step);
  // While a deploy runs, and once one is final, an earlier step would deploy a second vault.
  const canOpen = (i: number) => (vault ? WIZARD_STEPS[i] === 'activate' : deploying || stuck ? false : i < at);

  return (
    <>
      <PageHead title="New vault" sub={`Four steps on Midnight ${CHAIN_LABEL}. Each on-chain step asks for your approval in 1AM.`} />
      <ol className="app-stepper">
        {WIZARD_STEPS.map((k, i) => (
          <li key={k} className={i === at ? 'is-current' : i < at ? 'is-done' : undefined}>
            <button type="button" disabled={!canOpen(i)} onClick={() => setStep(k)} aria-current={i === at ? 'step' : undefined}>
              <span className="app-stepper-n">{i < at ? <Check size={13} /> : i + 1}</span>
              {STEP_LABEL[k]}
            </button>
          </li>
        ))}
      </ol>
      {step === 'key' && (
        <KeyStep
          imported={imported}
          onImport={(text) => {
            setImported(text);
            setPolicy((p) => ({ ...p, bundleText: text }));
            setStep('policy');
          }}
          onClearImport={() => setImported(null)}
          onContinue={() => {
            setPolicy((p) => ({ ...p, bundleText, name: s.pendingGuardian?.name ?? p.name }));
            setStep('policy');
          }}
        />
      )}
      {step === 'policy' && (
        <PolicyStep
          policy={{ ...policy, bundleText: policy.bundleText || bundleText }}
          onChange={setPolicy}
          onBack={() => setStep('key')}
          onNext={() => setStep('deploy')}
        />
      )}
      {step === 'deploy' &&
        (stuck ? (
          <NotOpenYet
            stuck={stuck}
            onOpened={(v) => {
              setVault(v);
              setStuck(null);
              setStep('activate');
            }}
          />
        ) : (
          <DeployStep
            policy={{ ...policy, bundleText: policy.bundleText || bundleText }}
            onBack={() => setStep('policy')}
            onDeployed={(v) => {
              setVault(v);
              setStep('activate');
            }}
            onStuck={setStuck}
          />
        ))}
      {step === 'activate' && vault && <ActivateStep vault={vault} />}
    </>
  );
}

function KeyStep({
  imported,
  onImport,
  onClearImport,
  onContinue,
}: {
  imported: string | null;
  onImport: (bundleText: string) => void;
  onClearImport: () => void;
  onContinue: () => void;
}) {
  const s = useStore();
  const p = s.pendingGuardian;
  const [name, setName] = useState(p?.name ?? "Mum's savings");
  const [importing, setImporting] = useState(imported !== null);
  const [text, setText] = useState(imported ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pkHex = useMemo(() => {
    if (!p) return null;
    try {
      const pk = decodeBundle(p.bundleText).guardianPk;
      return `${bigHex(pk.x)}${bigHex(pk.y)}`;
    } catch {
      return null;
    }
  }, [p]);

  if (importing && !p)
    return (
      <div className="app-card app-wizard-card">
        <h2 className="app-card-title">Paste your guardian's bundle</h2>
        <p className="app-muted">Your guardian made it on their device and sent it to you. It holds no secrets; your four PINs come from them in person.</p>
        <textarea
          className="app-bundle-text"
          placeholder={'{"v":1,"kind":"silent-alarm/owner-bundle",…}'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Owner slot bundle"
        />
        <label className="app-file">
          Or open the file
          <input
            type="file"
            accept="application/json,.json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setText(await f.text());
            }}
          />
        </label>
        {err && (
          <p className="app-error" role="alert">
            {err}
          </p>
        )}
        <div className="app-actions">
          <button
            type="button"
            className="app-btn"
            onClick={() => {
              setImporting(false);
              onClearImport();
            }}
          >
            <ArrowLeft size={15} /> Make a guardian key instead
          </button>
          <button
            type="button"
            className="app-btn app-btn-primary"
            disabled={!text.trim()}
            onClick={() => {
              try {
                decodeBundle(text);
                onImport(text.trim());
              } catch (x) {
                setErr(errorMessage(x));
              }
            }}
          >
            Continue <ArrowRight size={15} />
          </button>
        </div>
      </div>
    );

  if (!p)
    return (
      <div className="app-card app-wizard-card">
        <h2 className="app-card-title">Make the guardian key and four PINs</h2>
        <p className="app-muted">
          Do this on the guardian's device. The key stays here and is the only way to read a withdrawal's private flag. The owner gets one normal PIN and
          three duress PINs, told in person.
        </p>
        <label className="app-field">
          <span>Vault name (only you see it)</span>
          <input className="app-input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="app-actions">
          <button
            type="button"
            className="app-btn app-btn-primary"
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                await generateGuardianKey(name.trim());
              } catch (x) {
                toast('fail', 'Could not make the key', errorMessage(x));
              } finally {
                setBusy(false);
              }
            }}
          >
            <KeyRound size={15} /> {busy ? 'Generating…' : 'Generate key and PINs'}
          </button>
        </div>
        <p className="app-muted app-wizard-alt">
          You are the owner?{' '}
          <button type="button" className="app-link" onClick={() => setImporting(true)}>
            I have a bundle from my guardian
          </button>
        </p>
      </div>
    );

  return (
    <div className="app-card app-wizard-card">
      <div className="app-card-head">
        <h2 className="app-card-title">Guardian key ready: {p.name}</h2>
        <button type="button" className="app-btn" onClick={() => setPendingGuardian(null)}>
          Start over
        </button>
      </div>
      <p className="app-muted">
        Public key <code className="app-address">{pkHex ? `${pkHex.slice(0, 16)}…${pkHex.slice(-10)}` : '—'}</code>
      </p>
      <h3 className="app-sub-title">Four PINs, told to the owner in person</h3>
      {p.pins ? (
        <>
          <div className="pin-card-grid">
            <PinCard pin={p.pins.normal} kind="normal" index={1} />
            {p.pins.duress.map((pin, i) => (
              <PinCard key={pin} pin={pin} kind="duress" index={i + 2} />
            ))}
          </div>
          <p className="app-muted">They are shown once and never stored. Never send them in a message.</p>
        </>
      ) : (
        <p className="app-error">
          The PINs were shown once and are not stored, so they cannot be shown again. If the owner does not know them yet, start over for a new key and
          new PINs.
        </p>
      )}
      <h3 className="app-sub-title">The owner's bundle</h3>
      <p className="app-muted">Send it to the owner. It holds no secrets.</p>
      <BundleBox text={p.bundleText} />
      <div className="app-actions app-wizard-end">
        <button type="button" className="app-btn" onClick={() => navigate('/app')}>
          <Check size={15} /> Done: the owner sets up the vault
        </button>
        <button type="button" className="app-btn app-btn-primary" onClick={onContinue}>
          Continue: set up the vault here too <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}

function PolicyStep({ policy, onChange, onBack, onNext }: { policy: PolicyInput; onChange: (p: PolicyInput) => void; onBack: () => void; onNext: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof PolicyInput) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...policy, [k]: e.target.value });
  return (
    <form
      className="app-card app-wizard-card"
      onSubmit={(e) => {
        e.preventDefault();
        setErr(null);
        try {
          parsePolicy(policy);
          onNext();
        } catch (x) {
          setErr(errorMessage(x));
        }
      }}
    >
      <h2 className="app-card-title">Set the vault policy</h2>
      <p className="app-muted">Written into the contract at deploy. Nobody can loosen it later, not even a coerced owner.</p>
      <label className="app-field">
        <span>Vault name (only on this device)</span>
        <input className="app-input" value={policy.name} onChange={set('name')} />
      </label>
      <label className="app-field">
        <span>Recovery address: where clawed-back NIGHT goes. It cannot be changed.</span>
        <input className="app-input app-mono" placeholder={`mn_addr_${DEFAULT_NETWORK}1… (a cold address, not this wallet's)`} value={policy.recovery} onChange={set('recovery')} />
      </label>
      <fieldset className="app-field app-choice">
        <legend>Time-lock on every withdrawal</legend>
        <div className="app-choice-row">
          {DELAYS.map((d) => (
            <button
              type="button"
              key={d.s}
              className={policy.delaySecs === d.s ? 'is-on' : undefined}
              aria-pressed={policy.delaySecs === d.s}
              onClick={() => onChange({ ...policy, delaySecs: d.s })}
            >
              <strong>{fmtDelay(d.s)}</strong>
              <small>{d.note}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="app-field-row">
        <label className="app-field">
          <span>Limit on its way at once (NIGHT)</span>
          <input className="app-input" inputMode="decimal" value={policy.cap} onChange={set('cap')} />
        </label>
        <label className="app-field">
          <span>First deposit (NIGHT, optional)</span>
          <input className="app-input" inputMode="decimal" placeholder="0" value={policy.deposit} onChange={set('deposit')} />
        </label>
      </div>
      {err && (
        <p className="app-error" role="alert">
          {err}
        </p>
      )}
      <div className="app-actions app-wizard-end">
        <button type="button" className="app-btn" onClick={onBack}>
          <ArrowLeft size={15} /> Back
        </button>
        <button type="submit" className="app-btn app-btn-primary" disabled={!policy.bundleText.trim() || !policy.recovery.trim()}>
          Continue <ArrowRight size={15} />
        </button>
      </div>
      {!policy.bundleText.trim() && <p className="app-muted">No guardian bundle yet: go back to step 1.</p>}
    </form>
  );
}

function DeployStep({
  policy,
  onBack,
  onDeployed,
  onStuck,
}: {
  policy: PolicyInput;
  onBack: () => void;
  onDeployed: (v: VaultClient) => void;
  onStuck: (x: VaultNotOpenYet) => void;
}) {
  useStore(); // re-render as the running deploy reports its progress
  const flight = deployInFlight();
  const [err, setErr] = useState<string | null>(null);
  const mounted = useRef(false);
  const followed = useRef<Promise<VaultClient> | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Follow the running deploy, also one started before this step was mounted.
  useEffect(() => {
    if (!flight || followed.current === flight.promise) return;
    followed.current = flight.promise;
    flight.promise.then(
      (v) => {
        if (mounted.current) onDeployed(v);
      },
      (x: unknown) => {
        if (!mounted.current) return;
        if (x instanceof VaultNotOpenYet) onStuck(x);
        else setErr(errorMessage(x));
      },
    );
  }, [flight, onDeployed, onStuck]);
  let summary: ReturnType<typeof parsePolicy> | null = null;
  try {
    summary = parsePolicy(policy);
  } catch {
    summary = null;
  }
  return (
    <div className="app-card app-wizard-card">
      <h2 className="app-card-title">Deploy and fund</h2>
      <p className="app-muted">1AM asks you to approve the deploy{summary?.deposit ? ', then the first deposit' : ''}. Proving takes a minute or two.</p>
      {summary && (
        <dl className="app-facts">
          <div>
            <dt>Name</dt>
            <dd>{summary.name}</dd>
          </div>
          <div>
            <dt>Recovery address</dt>
            <dd>
              <code className="app-address">{shortHex(policy.recovery.trim(), 14, 10)}</code>
            </dd>
          </div>
          <div>
            <dt>Time-lock</dt>
            <dd>{fmtDelay(summary.delaySecs)}</dd>
          </div>
          <div>
            <dt>Limit on its way at once</dt>
            <dd>{fmtNight(summary.cap)} NIGHT</dd>
          </div>
          <div>
            <dt>First deposit</dt>
            <dd>{summary.deposit > 0n ? `${fmtNight(summary.deposit)} NIGHT` : 'None'}</dd>
          </div>
        </dl>
      )}
      {err && (
        <p className="app-error" role="alert">
          {err}
        </p>
      )}
      <div className="app-actions app-wizard-end">
        <button type="button" className="app-btn" disabled={!!flight} onClick={onBack}>
          <ArrowLeft size={15} /> Back
        </button>
        <button
          type="button"
          className="app-btn app-btn-primary"
          disabled={!!flight || !summary}
          onClick={() => {
            setErr(null);
            // The effect above follows it; deployFromPolicy refuses a second one while this runs.
            deployFromPolicy(policy).catch(() => {});
          }}
        >
          {flight ? (
            (flight.progress ?? 'Working…')
          ) : (
            <>
              Deploy the vault <ArrowRight size={15} />
            </>
          )}
        </button>
      </div>
    </div>
  );
}

/** The deploy is final but the vault did not open (the indexer lags): offer to open it, never to deploy again. */
function NotOpenYet({ stuck, onOpened }: { stuck: VaultNotOpenYet; onOpened: (v: VaultClient) => void }) {
  const [opening, setOpening] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="app-card app-wizard-card">
      <h2 className="app-card-title">Vault deployed, not open yet</h2>
      <p className="app-muted">
        The deploy is final on chain, but the vault could not be opened yet, usually because the indexer is a little behind. Do not deploy again: open
        this one in a minute. If you asked for a first deposit, check the balance once it is open.
      </p>
      <div className="app-address-row">
        <code className="app-address">{stuck.address}</code>
        <CopyButton text={stuck.address} />
      </div>
      <p className="app-muted">{stuck.message}</p>
      {err && (
        <p className="app-error" role="alert">
          {err}
        </p>
      )}
      <div className="app-actions app-wizard-end">
        <button
          type="button"
          className="app-btn app-btn-primary"
          disabled={opening}
          onClick={async () => {
            setOpening(true);
            setErr(null);
            try {
              onOpened(await openByAddress(stuck.address));
            } catch (x) {
              setErr(errorMessage(x));
            } finally {
              setOpening(false);
            }
          }}
        >
          {opening ? 'Opening…' : 'Open it'} <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}

function ActivateStep({ vault }: { vault: VaultClient }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!vault.hasGuardianKey)
    return (
      <div className="app-card app-wizard-card">
        <h2 className="app-card-title">Send the address to your guardian</h2>
        <p className="app-muted">
          The vault is deployed. Withdrawals stay closed until your guardian activates it: they open it with "Open by address" on their device and prove
          the guardian key.
        </p>
        <div className="app-address-row">
          <code className="app-address">{vault.id}</code>
          <CopyButton text={vault.id} />
        </div>
        <div className="app-actions app-wizard-end">
          <button type="button" className="app-btn app-btn-primary" onClick={() => navigate('/app')}>
            Go to overview <ArrowRight size={15} />
          </button>
        </div>
      </div>
    );
  return (
    <div className="app-card app-wizard-card">
      <h2 className="app-card-title">Activate the vault</h2>
      <p className="app-muted">
        This browser holds the guardian key. Prove it on chain: withdrawals stay closed until you do, so a typo in setup cannot lock the owner into an
        unwatched vault.
      </p>
      {err && (
        <p className="app-error" role="alert">
          {err}
        </p>
      )}
      <div className="app-actions app-wizard-end">
        <button type="button" className="app-btn" onClick={() => navigate('/app')}>
          Later
        </button>
        <button
          type="button"
          className="app-btn app-btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            const e = await act(vault, 'registerGuardian', () => vault.registerGuardian());
            setBusy(false);
            if (e.ok) {
              toast('ok', 'Vault activated', e.message);
              navigate('/app');
            } else setErr(e.message);
          }}
        >
          {busy ? 'Activating…' : 'Activate'} <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}
