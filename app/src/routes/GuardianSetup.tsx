// Guardian setup: a fresh key, four PINs (1 normal + 3 duress), and the owner's
// slot bundle. The PINs are shown once, to be told to the owner in person: they are
// never stored, so a reload hides them. The key waits in this browser until the
// guardian opens the deployed vault here; the bundle (no secrets) survives a reload.
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Copy, Download, KeyRound } from 'lucide-react';
import { makeVaultSetup, publicKey, sampleScalar } from '@silent-alarm/crypto';
import { PinCard } from '../components/GuardianConsole';
import { Button, PageTitle } from '../components/ui';
import { decodeBundle, encodeBundle } from '../lib/bundle';
import { bigHex } from '../lib/format';
import { Link } from '../router';
import { setPendingGuardian, toast, useStore } from '../store';
import { CHAIN_LABEL } from '../vault/wallet';

export function GuardianSetup() {
  const s = useStore();
  const out = s.pendingGuardian;
  const [name, setName] = useState(out?.name ?? "Mum's savings");
  const href = useMemo(() => (out ? URL.createObjectURL(new Blob([out.bundleText], { type: 'application/json' })) : null), [out]);
  useEffect(
    () => () => {
      if (href) URL.revokeObjectURL(href);
    },
    [href],
  );
  const pkHex = useMemo(() => {
    if (!out) return null;
    const pk = decodeBundle(out.bundleText).guardianPk;
    return `${bigHex(pk.x)}${bigHex(pk.y)}`;
  }, [out]);
  const pretty = useMemo(() => (out ? JSON.stringify(JSON.parse(out.bundleText), null, 2) : ''), [out]);

  const generate = async () => {
    const guardianSk = sampleScalar();
    const pk = publicKey(guardianSk);
    const setup = makeVaultSetup({ pk });
    const bundleText = encodeBundle({ guardianPk: pk, commits: setup.commits, bundles: setup.bundles });
    (await import('../vault/chain')).stashGuardianKey(guardianSk);
    setPendingGuardian({ name, pins: setup.pins, bundleText });
  };

  return (
    <main className="setup-main">
      <Link to="/" className="back-home">
        <ArrowLeft size={14} /> Back to overview
      </Link>
      <PageTitle
        kicker="GUARDIAN SETUP · 01 OF 02"
        title={
          <>
            Make the quiet
            <br />
            <em>safety net.</em>
          </>
        }
        description="This device keeps the guardian key: the only key that can read a withdrawal's flag. The owner gets four unlabelled slots and four PINs. Nothing they carry says which PIN is the alarm."
      />
      <div className="setup-layout">
        <section className="setup-main-card">
          <div className="setup-step-head">
            <span>01</span>
            <div>
              <h2>Generate your guardian key</h2>
              <p>This key is the only way to read the private flag attached to a withdrawal.</p>
            </div>
          </div>
          <label className="setup-field-label">
            Vault name <span>ONLY YOU SEE IT</span>
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={!!out} />
          </label>
          <div className="key-visual">
            <div className="key-emblem">
              <KeyRound size={23} />
            </div>
            <div>
              <span>GUARDIAN PUBLIC KEY · JUBJUB</span>
              <code>{pkHex ? `${pkHex.slice(0, 16)}…${pkHex.slice(-10)}` : 'Not generated yet'}</code>
            </div>
            {out ? (
              <Button variant="secondary" onClick={() => setPendingGuardian(null)}>
                Start over
              </Button>
            ) : (
              <Button onClick={generate}>
                Generate key and PINs <ArrowRight size={14} />
              </Button>
            )}
          </div>

          <div className="setup-step-head pin-step-head">
            <span>02</span>
            <div>
              <h2>Four PINs, told in person</h2>
              <p>The owner memorises them. Never send them in a message, and never write the labels where the phone can see them.</p>
            </div>
          </div>
          <div className="pin-card-grid">
            {out?.pins ? (
              <>
                <PinCard pin={out.pins.normal} kind="normal" index={1} />
                {out.pins.duress.map((p, i) => (
                  <PinCard key={p} pin={p} kind="duress" index={i + 2} />
                ))}
              </>
            ) : (
              ['normal', 'duress', 'duress', 'duress'].map((k, i) => <PinCard key={i} pin="••••••" kind={k as 'normal' | 'duress'} index={i + 1} />)
            )}
          </div>

          {out && !out.pins && (
            <p className="setup-inline-note">
              The PINs were shown once and are not stored, so this page cannot show them again. If they were not told to the owner, start over:
              that makes a new key, new PINs and a new bundle.
            </p>
          )}
          <div className="bundle-heading">
            <div>
              <h3>Owner slot bundle</h3>
              <p>Four encrypted flags, their salts, the commitments and your public key. No PINs, no labels, no secret key.</p>
            </div>
            <div>
              <button
                disabled={!out}
                onClick={async () => {
                  await navigator.clipboard.writeText(out!.bundleText);
                  toast('ok', 'Bundle copied');
                }}
              >
                <Copy size={14} />
                Copy
              </button>
              {out && href ? (
                <a className="bundle-download" download="silent-alarm-owner-bundle.json" href={href}>
                  <Download size={14} />
                  Download
                </a>
              ) : (
                <button disabled>
                  <Download size={14} />
                  Download
                </button>
              )}
            </div>
          </div>
          <pre className="bundle-code">{out ? pretty : '{ "v": 1, "kind": "silent-alarm/owner-bundle", … }'}</pre>
          <div className="setup-warning">
            <AlertTriangle size={16} />
            <p>
              <strong>Keep these apart.</strong> Give the four PINs to the owner in person. The bundle holds no PINs; share it privately. Two or
              more PINs forced in a row still lose: every withdrawal from the attack window is tainted.
            </p>
          </div>
          {out ? (
            <Link to="/owner/setup" className="button button-primary setup-next">
              Owner setup <ArrowRight size={15} />
            </Link>
          ) : (
            <Button className="setup-next" disabled>
              Generate the key first
            </Button>
          )}
        </section>
        <aside className="setup-aside">
          <span className="aside-number">01 / 02</span>
          <h3>Built for a real conversation.</h3>
          <p>Meet the owner face to face. Agree on the four PINs, and on what you will do if one of the duress PINs is ever used.</p>
          <div className="aside-rule" />
          <span className="section-label">BEFORE YOU BEGIN</span>
          <ul>
            <li>
              <CheckCircle2 size={15} /> Be someone who will answer.
            </li>
            <li>
              <CheckCircle2 size={15} /> Never save the duress PINs in a phone.
            </li>
            <li>
              <CheckCircle2 size={15} /> Agree on the recovery address in advance.
            </li>
          </ul>
          <p className="aside-mode">
            {CHAIN_LABEL}: the key waits in this browser until you open the deployed vault here; then it moves into the encrypted key store. Testing
            both roles alone? Do the owner setup in this same browser and account.
          </p>
          <Link to="/owner/setup" className="aside-link">
            Then set up the owner vault <ArrowRight size={14} />
          </Link>
        </aside>
      </div>
    </main>
  );
}
