import { ChainGate, VaultTabs } from '../components/Chrome';
import { GuardianConsole, STATUS_LABEL, useGuardian } from '../components/GuardianConsole';
import { PageTitle } from '../components/ui';
import { Link } from '../router';
import { selectedVault, useGuardianDaemon, useStore, useTicker, useVaultPolling } from '../store';
import type { VaultClient } from '../vault/types';

export function Guardian() {
  const s = useStore();
  useTicker();
  useVaultPolling();
  useGuardianDaemon();
  const vault = selectedVault(s);
  const body = vault ? (
    <>
      <VaultTabs />
      <GuardianConsole vault={vault} />
    </>
  ) : (
    <p className="muted-line">
      No vault to watch on this account yet. <Link to="/guardian/setup">Start with guardian setup</Link>, or open a vault by its address above.
    </p>
  );
  return (
    <main className="guardian-main">
      <div className="guardian-title-row">
        <PageTitle
          inverse
          kicker="GUARDIAN CONSOLE · KEEP THIS OPEN"
          title={
            <>
              A clear signal.
              <br />
              <em>A careful response.</em>
            </>
          }
          description="Only your key can read a withdrawal's flag. When one says DURESS, you have until the time-lock runs out to prove it and claw the money back."
          action={vault ? <StateChip vault={vault} /> : undefined}
        />
      </div>
      <ChainGate>{body}</ChainGate>
    </main>
  );
}

function StateChip({ vault }: { vault: VaultClient }) {
  const g = useGuardian(vault);
  const red = g.status === 'frozen' || g.alarms.length > 0;
  return (
    <span className="guardian-state">
      <span className={red ? 'state-red' : 'state-green'} />
      {g.alarms.length ? 'ALARM' : STATUS_LABEL[g.status].toUpperCase()}
    </span>
  );
}
