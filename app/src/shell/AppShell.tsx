// The dashboard frame: top bar, side menu (bottom tab bar on phones), the wallet gate,
// and one component per section.
import type { ReactElement } from 'react';
import { ArrowDownToLine, ArrowUpRight, FileCheck2, History, KeyRound, LayoutDashboard, Plus, Settings, ShieldAlert, Wallet } from 'lucide-react';
import { connect1AM, openWalletMenu, use1AM, WalletButton } from '../components/WalletMenu';
import { Brand } from '../components/ui';
import { Link, navigate } from '../router';
import { selectedVault, useStore, vaultsOf } from '../store';
import { CHAIN_LABEL, DEFAULT_NETWORK, ONE_AM } from '../vault/wallet';
import { alarmCount, guardianSignals, type GuardianSignals } from './model';
import { sectionPath, type Section } from './routes';
import { OpenByAddress, VaultPicker } from './VaultPicker';

export const SECTION_LABEL: Record<Section, string> = {
  overview: 'Overview',
  withdraw: 'Withdraw',
  deposit: 'Deposit',
  activity: 'Activity',
  guardian: 'Guardian',
  settings: 'Settings',
  new: 'New vault',
};

const ICON: Record<Section, ReactElement> = {
  overview: <LayoutDashboard size={17} />,
  withdraw: <ArrowUpRight size={17} />,
  deposit: <ArrowDownToLine size={17} />,
  activity: <History size={17} />,
  guardian: <ShieldAlert size={17} />,
  settings: <Settings size={17} />,
  new: <Plus size={17} />,
};

function Placeholder({ section }: { section: Section }) {
  return (
    <div className="app-card">
      <h2 className="app-card-title">{SECTION_LABEL[section]}</h2>
      <p className="app-muted">Coming in the next step.</p>
    </div>
  );
}

/** One renderer per section. Sections without a vault show NoVault themselves. */
export const SECTIONS: Record<Section, () => ReactElement> = {
  overview: () => <Placeholder section="overview" />,
  withdraw: () => <Placeholder section="withdraw" />,
  deposit: () => <Placeholder section="deposit" />,
  activity: () => <Placeholder section="activity" />,
  guardian: () => <Placeholder section="guardian" />,
  settings: () => <Placeholder section="settings" />,
  new: () => <Placeholder section="new" />,
};

/** Guardian signals for this browser, from every loaded vault. */
export function useGuardianSignals(): GuardianSignals {
  const s = useStore();
  const vaults = vaultsOf(s).map((v) => ({ id: v.id, hasGuardianKey: v.hasGuardianKey, alarms: alarmCount(v) }));
  return guardianSignals(vaults, selectedVault(s)?.id ?? null);
}

export function ShellTop({ signals }: { signals?: GuardianSignals }) {
  const s = useStore();
  const unlocked = !!s.wallet && !!s.chainCtx;
  return (
    <header className="app-top">
      <Brand />
      {unlocked && <VaultPicker alarmVaults={signals?.alarmVaults ?? []} />}
      <span className="app-top-spacer" />
      <span className="app-network" title="Every call goes on chain through 1AM">
        Midnight {CHAIN_LABEL}
      </span>
      <WalletButton />
    </header>
  );
}

function NavLinks({ section, signals, className }: { section: Section; signals: GuardianSignals; className: string }) {
  const items: Section[] = ['overview', 'withdraw', 'deposit', 'activity', ...(signals.showGuardian ? (['guardian'] as const) : []), 'settings'];
  return (
    <>
      {items.map((it) => (
        <Link key={it} to={sectionPath(it)} className={`${className} ${it === 'deposit' ? 'app-nav-deposit' : ''}`} current={it === section}>
          {ICON[it]}
          <span>{SECTION_LABEL[it]}</span>
          {it === 'guardian' && signals.badge > 0 && (
            <span className="app-badge" aria-label={`${signals.badge} open alarm${signals.badge > 1 ? 's' : ''}`}>
              {signals.badge}
            </span>
          )}
        </Link>
      ))}
    </>
  );
}

export function AppShell({ section }: { section: Section }) {
  const s = useStore();
  const signals = useGuardianSignals();
  const unlocked = !!s.wallet && !!s.chainCtx;
  if (!unlocked)
    return (
      <div className="app-shell app-shell-locked">
        <ShellTop />
        <main className="app-main app-main-gate">
          <GateCard />
        </main>
      </div>
    );
  return (
    <div className="app-shell">
      <ShellTop signals={signals} />
      <nav className="app-side" aria-label="Vault sections">
        <NavLinks section={section} signals={signals} className="app-nav-link" />
        <div className="app-side-foot">
          <Link to="/judges" className="app-nav-link">
            <FileCheck2 size={17} />
            <span>Evidence</span>
          </Link>
        </div>
      </nav>
      <main className="app-main">{SECTIONS[section]()}</main>
      <nav className="app-tabbar" aria-label="Vault sections">
        <NavLinks section={section} signals={signals} className="app-tab" />
      </nav>
    </div>
  );
}

export type GateState = 'detecting' | 'missing' | 'connect' | 'connecting' | 'unlock' | 'opening' | 'ready';

/** Where this browser stands between "no wallet" and "vaults loaded". */
export function useGateState(): GateState {
  const s = useStore();
  const one = use1AM();
  if (s.wallet && s.chainCtx) return 'ready';
  if (s.wallet) return s.walletUi.step === 'opening' ? 'opening' : 'unlock';
  if (one === undefined) return 'detecting';
  if (one === null) return 'missing';
  return s.walletUi.step === 'connecting' ? 'connecting' : 'connect';
}

/** The primary action for a gate state. connect1AM() runs in the click itself: 1AM blocks a window opened after an await. */
export function GateButton({ state, label = 'Connect 1AM wallet' }: { state: GateState; label?: string }) {
  if (state === 'missing' || state === 'ready') return null;
  const busy = state === 'detecting' || state === 'connecting' || state === 'opening';
  const text =
    state === 'connecting' ? 'Waiting for 1AM…' : state === 'opening' ? 'Loading your vaults…' : state === 'unlock' ? 'Enter passphrase' : label;
  return (
    <button
      type="button"
      className="app-btn app-btn-primary"
      disabled={busy}
      onClick={() => {
        if (state === 'unlock') openWalletMenu();
        else connect1AM();
      }}
    >
      {state === 'unlock' ? <KeyRound size={15} /> : <Wallet size={15} />} {text}
    </button>
  );
}

export function InstallHint() {
  return (
    <p className="app-muted">
      1AM is not installed in this browser.{' '}
      <a href={ONE_AM.install} target="_blank" rel="noreferrer">
        Install 1AM
      </a>
      , switch it to {DEFAULT_NETWORK}, then reload.
    </p>
  );
}

/** Shown in place of a section until 1AM is connected and the key store is open. */
export function GateCard() {
  const s = useStore();
  const state = useGateState();
  if (state === 'ready') return null;
  const locked = state === 'unlock' || state === 'opening';
  return (
    <div className="app-card app-gate" role={state === 'opening' ? 'status' : undefined}>
      <span className="app-gate-icon">{locked ? <KeyRound size={20} /> : <Wallet size={20} />}</span>
      <h2 className="app-card-title">
        {state === 'opening' ? "Loading this account's vaults…" : locked ? 'Unlock your vault keys' : 'Connect your 1AM wallet'}
      </h2>
      <p className="app-muted">
        {state === 'opening'
          ? 'Opening the key store and reading each vault from the indexer.'
          : locked
            ? `${s.wallet!.name} is connected. Enter your key-store passphrase in the wallet menu to load this account's vaults.`
            : `Every call is proved, signed and paid with DUST through 1AM on Midnight ${CHAIN_LABEL}.`}
      </p>
      {state === 'missing' ? <InstallHint /> : <GateButton state={state} />}
      {s.walletUi.error && !s.walletUi.open && (
        <p className="app-error" role="alert">
          {s.walletUi.error}
        </p>
      )}
    </div>
  );
}

/** For a section that needs a vault when none is selected. */
export function NoVault() {
  return (
    <div className="app-card app-empty">
      <h2 className="app-card-title">No vault yet</h2>
      <p className="app-muted">Create a vault, or open one by its contract address (a guardian opens the vault the owner deployed).</p>
      <div className="app-actions">
        <button type="button" className="app-btn app-btn-primary" onClick={() => navigate('/app/new')}>
          <Plus size={15} /> Create a vault
        </button>
      </div>
      <OpenByAddress />
    </div>
  );
}
