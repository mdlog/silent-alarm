// Withdraw: amount and destination, then the PIN, then "Sent ✓". It must look and
// behave the same for every valid PIN, so nothing here reads a flag or the guardian
// key, and nothing is red.
import { useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { UNLOCK_MARGIN } from '@contract/scenario';
import { PinPad, ProofScreen, SendForm, ownerError } from '../components/OwnerApp';
import { fmtDelay, fmtNight, hex, shortHex } from '../lib/format';
import { act, busy, selectedVault, useStore } from '../store';
import type { VaultClient } from '../vault/types';
import { Loading, NoVault, PageHead, viewOf } from './common';

type Screen = { k: 'form' } | { k: 'pin'; dest: Uint8Array; amount: bigint } | { k: 'sent'; dest: Uint8Array; amount: bigint };

export function WithdrawSection() {
  const s = useStore();
  const vault = selectedVault(s);
  if (!vault) return <NoVault />;
  // A new key per vault resets the screen when the vault changes.
  return <Withdraw key={vault.id} vault={vault} />;
}

function Withdraw({ vault }: { vault: VaultClient }) {
  const s = useStore();
  const [screen, setScreen] = useState<Screen>({ k: 'form' });
  const view = viewOf(vault);
  if (!view) return <Loading />;
  const available = view.balance - view.outstanding;
  const room = view.cap - view.outstanding;
  const max = available < room ? available : room;
  const stage = busy(s, vault);
  const capPct = view.cap > 0n ? Number((view.outstanding * 1000n) / view.cap) / 10 : 0;

  return (
    <>
      <PageHead title="Withdraw" sub={`From ${vault.name}. Every withdrawal waits ${fmtDelay(view.delay)} before it settles.`} />
      <div className="app-withdraw">
        <div className="app-card app-withdraw-card">
          <div className="app-withdraw-balance">
            <span className="app-label">Available balance</span>
            <strong>
              {fmtNight(available)} <small>NIGHT</small>
            </strong>
            <div className="app-cap">
              <span>On its way · limit</span>
              <span>
                {fmtNight(view.outstanding)} / {fmtNight(view.cap)} NIGHT
              </span>
            </div>
            <div className="app-cap-bar">
              <i style={{ width: `${Math.min(100, capPct)}%` }} />
            </div>
          </div>
          <div className="send-panel">
            {screen.k === 'form' && (
              <SendForm vault={vault} max={max > 0n ? max : 0n} onNext={(dest, amount) => setScreen({ k: 'pin', dest, amount })} />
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
                <p>Settles in about {fmtDelay(view.delay + Number(UNLOCK_MARGIN))}. You can release it from Activity then.</p>
                <div className="sent-details">
                  <span>{fmtNight(screen.amount)} NIGHT</span>
                  <span>To {shortHex(hex(screen.dest), 4, 4)}</span>
                  <span>Time-locked</span>
                </div>
                <button className="app-btn" onClick={() => setScreen({ k: 'form' })}>
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
        <p className="app-note">
          <ShieldCheck size={15} />
          <span>Every withdrawal waits before it settles. Nothing on this screen changes with the PIN you use.</span>
        </p>
      </div>
    </>
  );
}
