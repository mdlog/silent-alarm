// The first screen, before 1AM is connected and the key store is open.
import { ShieldCheck } from 'lucide-react';
import { Link } from '../router';
import { useStore } from '../store';
import { GateButton, InstallHint, ShellTop, useGateState } from './AppShell';

export function Welcome() {
  const s = useStore();
  const state = useGateState();
  return (
    <div className="app-shell app-shell-locked">
      <ShellTop />
      <main className="app-main app-welcome">
        <span className="app-welcome-icon">
          <ShieldCheck size={26} />
        </span>
        <h1>A vault with a silent alarm</h1>
        <p>
          Four PINs, one of them a duress signal only your guardian can read. Every withdrawal waits behind a time-lock on Midnight, so a forced one
          can be clawed back.
        </p>
        <div className="app-actions">
          <GateButton state={state} />
          <Link to="/judges" className="app-btn">
            See the evidence
          </Link>
        </div>
        {state === 'missing' && <InstallHint />}
        {state === 'unlock' && <p className="app-muted">{s.wallet?.name} is connected. Enter your key-store passphrase in the wallet menu at the top right.</p>}
        {s.walletUi.error && !s.walletUi.open && (
          <p className="app-error" role="alert">
            {s.walletUi.error}
          </p>
        )}
      </main>
    </div>
  );
}
