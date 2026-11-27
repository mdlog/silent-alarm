// The owner's phone. It must look and behave exactly the same whichever valid
// PIN is typed: same screens, same copy, same timing, nothing stored. No red,
// anywhere: an attacker standing over the owner sees an ordinary wallet.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Clock3, Fingerprint, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import { act, bump, busy, toast, useStore } from '../store';
import { errorMessage, fmtCountdown, fmtDelay, fmtNight, hex, shortHex, toPositiveUnits } from '../lib/format';
import { parseUserAddress } from '../lib/address';
import { bundleFitsVault, decodeBundle } from '../lib/bundle';
import { UNLOCK_MARGIN } from '@contract/scenario';
import { Badge } from './ui';
import type { CallStage, PendingView, VaultClient } from '../vault/types';
import { CHAIN_LABEL } from '../vault/wallet';

type Screen = { k: 'form' } | { k: 'pin'; dest: Uint8Array; amount: bigint } | { k: 'sent'; dest: Uint8Array; amount: bigint };

const OWNER_COPY: [RegExp, (v: VaultClient) => string][] = [
  [/wrong PIN/, () => 'Wrong PIN. Try again.'],
  [/over the outstanding cap/, (v) => `Over your limit: at most ${fmtNight(v.view().cap)} NIGHT can be on its way at once.`],
  [/insufficient vault balance/, () => 'Not enough in the vault.'],
  [/vault frozen/, () => 'This vault is on hold. Contact your guardian.'],
  [/guardian not registered/, () => 'Your guardian has not activated this vault yet.'],
  [/amount must be positive/, () => 'Enter an amount.'],
];
function ownerError(v: VaultClient, msg: string): string {
  for (const [re, f] of OWNER_COPY) if (re.test(msg)) return f(v);
  return msg;
}

export function OwnerApp({ vault }: { vault: VaultClient }) {
  const s = useStore();
  const [screen, setScreen] = useState<Screen>({ k: 'form' });
  useEffect(() => {
    setScreen({ k: 'form' });
  }, [vault.id]);
  let view;
  try {
    view = vault.view();
  } catch {
    return <div className="owner-columns">Loading vault…</div>;
  }
  const available = view.balance - view.outstanding;
  const room = view.cap - view.outstanding;
  const max = available < room ? available : room;
  const stage = busy(s, vault);
  const capPct = view.cap > 0n ? Number((view.outstanding * 1000n) / view.cap) / 10 : 0;
  const state = !view.guardianReady ? 'WAITING FOR GUARDIAN' : view.frozen ? 'ON HOLD' : 'PROTECTED';

  return (
    <div className="owner-columns">
      <section className="owner-phone-card wallet">
        <div className="phone-topline">
          <div>
            <span className="online-dot" /> {state}
          </div>
          <span>
            {CHAIN_LABEL.toUpperCase()} <span className="small-dot">·</span> {fmtDelay(view.delay).toUpperCase()}
          </span>
        </div>
        <div className="owner-vault-name wallet-name">{vault.name.replace(/ · .*/, '')}</div>
        <div className="owner-balance-caption">AVAILABLE BALANCE</div>
        <div className="owner-balance">
          {fmtNight(available)}
          <small> NIGHT</small>
        </div>
        <div className="owner-cap">
          <span>On its way · limit</span>
          <span>
            {fmtNight(view.outstanding)} / {fmtNight(view.cap)} NIGHT
          </span>
        </div>
        <div className="cap-progress">
          <i style={{ width: `${Math.min(100, capPct)}%` }} />
        </div>

        <div className="send-panel">
          {screen.k === 'form' && (
            <SendForm
              vault={vault}
              max={max > 0n ? max : 0n}
              onNext={(dest, amount) => setScreen({ k: 'pin', dest, amount })}
            />
          )}
          {screen.k === 'pin' && (
            <>
              {stage && <ProofScreen stage={stage} />}
              {/* Stays mounted under the proof screen so a rejected PIN can show its message. */}
              <PinPad
                hidden={!!stage}
                amount={screen.amount}
                onCancel={() => setScreen({ k: 'form' })}
                onPin={async (pin) => {
                  const e = await act(vault, 'withdraw', () => vault.withdraw(pin, screen.dest, screen.amount));
                  if (e.ok) {
                    setScreen({ k: 'sent', dest: screen.dest, amount: screen.amount });
                    return null;
                  }
                  return ownerError(vault, e.message);
                }}
              />
            </>
          )}
          {screen.k === 'sent' && (
            <div className="sent-screen sent">
              <div className="sent-check">
                <Check size={22} />
              </div>
              <span className="proof-kicker">WITHDRAWAL REQUESTED</span>
              <h3>
                Sent <span>✓</span>
              </h3>
              <p>Settles in about {fmtDelay(view.delay + Number(UNLOCK_MARGIN))}. You can release it from your activity then.</p>
              <div className="sent-details">
                <span>{fmtNight(screen.amount)} NIGHT</span>
                <span>To {shortHex(hex(screen.dest), 4, 4)}</span>
                <span>Time-locked</span>
              </div>
              <button className="button button-secondary owner-send" onClick={() => setScreen({ k: 'form' })}>
                Done
              </button>
            </div>
          )}
        </div>
        <div className="phone-safety-note">
          <ShieldCheck size={15} />
          <span>Every withdrawal waits before it settles. Nothing on this screen changes with the PIN you use.</span>
        </div>
      </section>
      <Activity vault={vault} pending={view.pending} />
    </div>
  );
}

function SendForm({ vault, max, onNext }: { vault: VaultClient; max: bigint; onNext: (dest: Uint8Array, amount: bigint) => void }) {
  const [amount, setAmount] = useState('');
  const [custom, setCustom] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const id = 'amount';

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const units = toPositiveUnits(amount);
      onNext(parseUserAddress(custom), units);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    }
  };

  return (
    <form onSubmit={submit}>
      <div className="send-panel-heading">
        <span>MAKE A WITHDRAWAL</span>
        <span>
          01 <i>/ 03</i>
        </span>
      </div>
      <label className="field-label" htmlFor={id}>
        Amount <span>UP TO {fmtNight(max)} NIGHT NOW</span>
      </label>
      <div className="amount-field">
        <input
          id={id}
          className="pinput num"
          inputMode="decimal"
          value={amount}
          placeholder="0"
          onChange={(e) => setAmount(e.target.value)}
          aria-label="Amount in NIGHT"
        />
        <button type="button" onClick={() => setAmount(fmtNight(max).replace(/,/g, ''))}>
          MAX
        </button>
      </div>
      <label className="field-label" htmlFor={`${id}-dest`}>
        Send to <span>PASTE AN ADDRESS</span>
      </label>
      <input
        id={`${id}-dest`}
        className="destination-input"
        aria-label="Paste destination address"
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        placeholder={`mn_addr_… (${CHAIN_LABEL}) or 64 hex characters`}
      />
      <button className="button button-primary owner-send pbtn" type="submit" disabled={!vault.hasOwnerKeys}>
        Continue <ArrowRight size={15} />
      </button>
      {!vault.hasOwnerKeys && <p className="owner-error">This browser does not hold the owner keys for this vault.</p>}
      {err && (
        <p className="owner-error" role="alert">
          {err}
        </p>
      )}
    </form>
  );
}

const STAGE_COPY: Record<string, string> = {
  building: 'Building proof',
  proving: 'Building proof',
  signing: 'Confirm in your wallet',
  submitting: 'Submitting withdrawal',
};

function ProofScreen({ stage }: { stage: string }) {
  return (
    <div className="proof-screen" role="status">
      <div className="proof-orbit">
        <Fingerprint size={30} />
      </div>
      <span className="proof-kicker">PROTECTED WITH ZERO-KNOWLEDGE</span>
      <h3>{STAGE_COPY[stage] ?? 'Working'}</h3>
      <p>Your request is being processed securely.</p>
      <div className="proof-progress proof-indeterminate">
        <i />
      </div>
    </div>
  );
}

function PinPad({
  amount,
  hidden,
  onPin,
  onCancel,
}: {
  amount: bigint;
  hidden: boolean;
  onPin: (pin: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const working = useRef(false);

  const press = (d: string) => {
    if (working.current) return;
    setMsg(null);
    setPin((p) => (p.length < 6 ? p + d : p));
  };
  const back = () => !working.current && setPin((p) => p.slice(0, -1));

  // Six digits submit at once: no "confirm" step whose timing could differ.
  useEffect(() => {
    if (pin.length !== 6 || working.current) return;
    working.current = true;
    void onPin(pin).then((err) => {
      working.current = false;
      if (err) {
        setMsg(err);
        setPin('');
      }
    });
  }, [pin, onPin]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="pin-screen pinpad" hidden={hidden}>
      <button className="back-button" onClick={onCancel}>
        <ArrowLeft size={14} /> Back
      </button>
      <div className="send-panel-heading">
        <span>CONFIRM WITH YOUR PIN</span>
        <span>
          02 <i>/ 03</i>
        </span>
      </div>
      <LockKeyhole className="pin-lock" size={22} />
      <h3>Enter your 6-digit PIN</h3>
      <p>
        to approve <strong>{fmtNight(amount)} NIGHT</strong>
      </p>
      <div className="pin-dots" aria-label={`${pin.length} of 6 digits entered`}>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={i < pin.length ? 'filled' : ''} />
        ))}
      </div>
      <div className="keypad" role="group" aria-label="PIN keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((x, i) => (
          <button
            key={`${x}-${i}`}
            disabled={!x}
            aria-label={x === '⌫' ? 'Delete last digit' : x ? `Digit ${x}` : undefined}
            onClick={() => (x === '⌫' ? back() : press(x))}
          >
            {x}
          </button>
        ))}
      </div>
      {msg && (
        <p className="owner-error" role="alert">
          {msg}
        </p>
      )}
      <p className="keyboard-hint">You can type the PIN on a keyboard too.</p>
    </div>
  );
}

function Activity({ vault, pending }: { vault: VaultClient; pending: PendingView[] }) {
  const s = useStore();
  const now = vault.now();
  const view = vault.view();
  return (
    <section className="owner-activity">
      <div className="activity-heading">
        <div>
          <span className="section-label">YOUR ACTIVITY</span>
          <h2>Recent withdrawals</h2>
        </div>
        <button
          className="icon-plain"
          aria-label="Refresh activity"
          onClick={async () => {
            await vault.refresh().catch(() => undefined);
            bump();
          }}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      {pending.length ? (
        pending.slice(0, 6).map((p) => {
          const left = p.unlockAt - now;
          const held = view.frozen && p.phase === 'pending' && p.unlockAt >= view.taintFrom;
          let badge: React.ReactNode;
          let sub: React.ReactNode;
          if (held) {
            badge = <Badge kind="held">On hold by your guardian</Badge>;
            sub = 'Held';
          } else if (p.phase === 'pending' && left > 0) {
            badge = <Badge kind="warm">Time-locked</Badge>;
            sub = <>Settles in {fmtCountdown(left)}</>;
          } else if (p.phase === 'pending') {
            badge = (
              <button className="release-button" disabled={!!busy(s, vault)} onClick={() => void act(vault, 'finalize', () => vault.finalize(p.id))}>
                Release
              </button>
            );
            sub = 'Ready to release';
          } else if (p.phase === 'done') {
            badge = <Badge kind="green">Delivered</Badge>;
            sub = 'Settled';
          } else {
            badge = <Badge kind="held">Returned to recovery</Badge>;
            sub = 'Held by your guardian';
          }
          return (
            <div className="activity-row" key={String(p.id)}>
              <div className="activity-symbol">↗</div>
              <div className="activity-details">
                <strong>{fmtNight(p.amount)} NIGHT</strong>
                <small>To {shortHex(hex(p.dest), 4, 4)}</small>
              </div>
              <div className="activity-status">
                {badge}
                <small>{sub}</small>
              </div>
            </div>
          );
        })
      ) : (
        <div className="activity-empty">
          <span className="empty-clock">
            <Clock3 size={19} />
          </span>
          <strong>No withdrawals yet</strong>
          <p>Your recent activity will appear here.</p>
        </div>
      )}
      <div className="owner-lock-note">
        <Clock3 size={16} />
        <span>
          <strong>Every withdrawal has a time lock.</strong>
          <br />
          It gives your guardian a chance to help if something feels wrong.
        </span>
      </div>
      <AddFunds vault={vault} />
      {vault.hasOwnerKeys && <NewBundle vault={vault} />}
    </section>
  );
}

/**
 * Top up a vault that already exists. Before this, the only deposit was the one inside
 * Owner setup, so a vault whose first deposit failed could never be funded from the app.
 * The contract takes a deposit from anyone, frozen or not.
 */
const DEPOSIT_STAGE: Record<NonNullable<CallStage>, string> = {
  building: 'Building proof',
  proving: 'Building proof',
  signing: 'Confirm in your wallet',
  submitting: 'Submitting deposit',
};

function AddFunds({ vault }: { vault: VaultClient }) {
  const s = useStore();
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const stage = busy(s, vault);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    let units: bigint;
    try {
      units = toPositiveUnits(amount);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
      return;
    }
    const r = await act(vault, 'deposit', () => vault.deposit(units));
    if (r.ok) {
      setAmount('');
      toast('ok', 'Added to your vault', `${fmtNight(units)} NIGHT`);
    } else {
      setErr(r.message);
    }
  };

  return (
    <form className="add-funds" onSubmit={submit}>
      <span className="section-label">ADD FUNDS</span>
      <label className="field-label" htmlFor="deposit-amount">
        Amount <span>FROM YOUR {(s.wallet?.name ?? 'wallet').toUpperCase()} BALANCE</span>
      </label>
      <div className="amount-field">
        <input
          id="deposit-amount"
          inputMode="decimal"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-label="Deposit amount in NIGHT"
        />
      </div>
      <button className="button button-secondary owner-send" type="submit" disabled={!!stage}>
        {stage ? `${DEPOSIT_STAGE[stage]}…` : 'Add to vault'}
      </button>
      {err && (
        <p className="owner-error" role="alert">
          {err}
        </p>
      )}
    </form>
  );
}

/**
 * After a re-arm the vault has fresh PINs, and the old slot bundles no longer open any of
 * them. The guardian hands over a new bundle; this takes it only if its four commitments
 * are the ones now on chain. The form looks the same whatever PIN the owner uses.
 */
function NewBundle({ vault }: { vault: VaultClient }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setSaving(true);
    try {
      const bundle = decodeBundle(text);
      const view = await vault.refresh();
      if (!bundleFitsVault(bundle, view.slotCommit))
        throw new Error("This bundle is not for this vault's current PINs. Ask your guardian for the one shown after the re-arm.");
      await vault.loadOwnerBundle!(bundle);
      setText('');
      toast('ok', 'New PINs ready', 'Use the PINs your guardian told you.');
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setSaving(false);
    }
  };
  return (
    <details className="new-bundle">
      <summary>Guardian gave you new PINs?</summary>
      <form onSubmit={submit}>
        <textarea
          className="bundle-input"
          placeholder='Paste the new owner slot bundle: {"v":1,"kind":"silent-alarm/owner-bundle",…}'
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="New owner slot bundle"
        />
        <button className="button button-secondary owner-send" type="submit" disabled={saving || !text.trim()}>
          {saving ? 'Saving…' : 'Load the new bundle'}
        </button>
        {err && (
          <p className="owner-error" role="alert">
            {err}
          </p>
        )}
      </form>
    </details>
  );
}
