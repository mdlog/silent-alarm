// Overview: what to do next for the selected vault, open alarms (only where this
// browser holds the guardian key), the three numbers that matter, and the withdrawals.
import { AlertTriangle, ArrowDownToLine, ArrowRight, ArrowUpRight, Check, Circle, KeyRound } from 'lucide-react';
import { AlarmCard, useGuardian } from '../components/GuardianConsole';
import { OwnerActivity } from '../components/OwnerApp';
import { fmtDelay, fmtNight } from '../lib/format';
import { Link, navigate } from '../router';
import { setupProgress, type SetupStepKey } from '../shell/model';
import { OpenByAddress } from '../shell/VaultPicker';
import { selectedVault, useStore } from '../store';
import type { VaultClient, VaultView } from '../vault/types';
import { BundleBox, CopyButton, Loading, NoVault, PageHead, viewOf } from './common';

const STEP_LABEL: Record<SetupStepKey, string> = {
  key: 'Guardian key and PINs made',
  deployed: 'Vault deployed',
  funded: 'Funds added',
  activated: 'Guardian activated the vault',
};

export function OverviewSection() {
  const s = useStore();
  const vault = selectedVault(s);
  return (
    <>
      {s.pendingGuardian && <WaitingForOwnerCard />}
      {vault ? <VaultOverview key={vault.id} vault={vault} /> : !s.pendingGuardian && <NoVault />}
    </>
  );
}

/** A guardian who made the key here and left the deploy to the owner: hand over the bundle, then open the vault by its address. */
export function WaitingForOwnerCard() {
  const s = useStore();
  const p = s.pendingGuardian;
  if (!p) return null;
  return (
    <div className="app-card app-waiting">
      <div className="app-card-head">
        <h2 className="app-card-title">Waiting for the owner</h2>
        <span className="app-label">{p.name}</span>
      </div>
      <ol className="app-steps-text">
        <li>Send the owner this bundle (it holds no secrets), and tell them the four PINs in person.</li>
        <li>The owner deploys the vault with it and sends you the vault's contract address.</li>
        <li>Open the vault by that address here: this browser joins as its guardian, then you activate it.</li>
      </ol>
      <BundleBox text={p.bundleText} />
      <OpenByAddress />
      <p className="app-muted">
        Setting up the vault on this device too? <Link to="/app/new">Continue: set up the vault here too</Link>
      </p>
    </div>
  );
}

function VaultOverview({ vault }: { vault: VaultClient }) {
  const view = viewOf(vault);
  if (!view) return <Loading />;
  const available = view.balance - view.outstanding;
  return (
    <>
      <PageHead title={vault.name} sub="Overview">
        <div className="app-actions">
          <button type="button" className="app-btn" onClick={() => navigate('/app/deposit')}>
            <ArrowDownToLine size={15} /> Add funds
          </button>
          <button type="button" className="app-btn app-btn-primary" onClick={() => navigate('/app/withdraw')}>
            <ArrowUpRight size={15} /> Withdraw
          </button>
        </div>
      </PageHead>
      <SetupCard vault={vault} view={view} />
      {vault.hasGuardianKey && <GuardianAlerts vault={vault} />}
      <div className="app-stats">
        <div className="app-stat">
          <span className="app-label">Available balance</span>
          <strong>
            {fmtNight(available)} <small>NIGHT</small>
          </strong>
          <small>{fmtNight(view.balance)} NIGHT in the vault</small>
        </div>
        <div className="app-stat">
          <span className="app-label">Time-lock</span>
          <strong>{fmtDelay(view.delay)}</strong>
          <small>Every withdrawal waits this long</small>
        </div>
        <div className="app-stat">
          <span className="app-label">On its way · limit</span>
          <strong>
            {fmtNight(view.outstanding)} <small>/ {fmtNight(view.cap)}</small>
          </strong>
          <small>NIGHT at once</small>
        </div>
      </div>
      <div className="app-card">
        <OwnerActivity vault={vault} />
      </div>
    </>
  );
}

/** "Finish setting up": the checklist and the one action that moves it forward. */
function SetupCard({ vault, view }: { vault: VaultClient; view: VaultView }) {
  const g = useGuardian(vault);
  const p = setupProgress(view, vault.hasGuardianKey);
  if (!p.next) return null;
  return (
    <div className="app-card app-setup">
      <h2 className="app-card-title">Finish setting up</h2>
      <ul className="app-checklist">
        {p.steps.map((st) => (
          <li key={st.key} className={st.done ? 'is-done' : undefined}>
            {st.done ? <Check size={15} /> : <Circle size={15} />} {STEP_LABEL[st.key]}
          </li>
        ))}
      </ul>
      {p.next === 'activate' && (
        <div className="app-next">
          <p className="app-muted">You hold the guardian key. Prove it on chain to open the vault for withdrawals.</p>
          <button
            type="button"
            className="app-btn app-btn-primary"
            disabled={!!g.stage}
            onClick={() => g.run('registerGuardian', () => vault.registerGuardian(), 'Vault activated')}
          >
            {g.stage ? 'Activating…' : 'Activate now'} <ArrowRight size={15} />
          </button>
        </div>
      )}
      {p.next === 'send-address' && (
        <div className="app-next">
          <p className="app-muted">Send this address to your guardian. They open it with "Open by address" and activate the vault.</p>
          <div className="app-address-row">
            <code className="app-address">{vault.id}</code>
            <CopyButton text={vault.id} />
          </div>
        </div>
      )}
      {p.next === 'fund' && (
        <div className="app-next">
          <p className="app-muted">The vault is active. Add NIGHT to it before the first withdrawal.</p>
          <button type="button" className="app-btn app-btn-primary" onClick={() => navigate('/app/deposit')}>
            <ArrowDownToLine size={15} /> Add funds
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Open duress alarms with their clawback, and a frozen notice. Sweep and re-arm stay in
 * the Guardian section, where the fresh PINs a re-arm returns are shown.
 */
function GuardianAlerts({ vault }: { vault: VaultClient }) {
  const s = useStore();
  const g = useGuardian(vault);
  if (!g.view) return null;
  return (
    <>
      {s.rearmed[vault.id] && (
        <div className="app-card app-alert" role="status">
          <KeyRound size={18} />
          <div>
            <strong>Fresh PINs are waiting for the owner.</strong>
            <p className="app-muted">Tell them the four new PINs in person, then press "I told them" in the Guardian section.</p>
          </div>
          <Link to="/app/guardian" className="app-btn">
            Show PINs <ArrowRight size={15} />
          </Link>
        </div>
      )}
      {g.alarms.map((r) => (
        <AlarmCard key={String(r.p.id)} row={r} now={g.now} delay={g.view!.delay} vault={vault} disabled={!!g.stage} onClaw={g.run} />
      ))}
      {g.status === 'frozen' && (
        <div className="app-card app-alert" role="status">
          <AlertTriangle size={18} />
          <div>
            <strong>Vault frozen after a duress clawback.</strong>
            <p className="app-muted">Sweep the tainted withdrawals and re-arm with fresh PINs in the Guardian section.</p>
          </div>
          <Link to="/app/guardian" className="app-btn">
            Open Guardian <ArrowRight size={15} />
          </Link>
        </div>
      )}
    </>
  );
}
