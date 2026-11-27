import { ArrowRight } from 'lucide-react';
import { ChainGate, VaultTabs } from '../components/Chrome';
import { OwnerApp } from '../components/OwnerApp';
import { Eyebrow } from '../components/ui';
import { Link } from '../router';
import { selectedVault, useStore, useTicker, useVaultPolling } from '../store';

export function Owner() {
  const s = useStore();
  useTicker();
  useVaultPolling();
  const vault = selectedVault(s);
  const body = vault ? (
    <OwnerApp vault={vault} />
  ) : (
    <p className="muted-line">
      No vault on this device yet. <Link to="/owner/setup">Set one up</Link>.
    </p>
  );
  return (
    <main className="owner-main">
      <div className="owner-heading">
        <div>
          <Eyebrow>
            OWNER VAULT <span className="eyebrow-divider">/</span> {vault ? vault.name.toUpperCase() : 'THIS DEVICE'}
          </Eyebrow>
          <h1>
            Your money.
            <br />
            <em>One more moment.</em>
          </h1>
          <p>Every NIGHT withdrawal waits a little before it settles. That time belongs to you.</p>
        </div>
        <div className="owner-heading-side">
          <VaultTabs />
          <Link to="/owner/setup" className="quiet-link">
            New vault <ArrowRight size={14} />
          </Link>
        </div>
      </div>
      <ChainGate>{body}</ChainGate>
    </main>
  );
}
