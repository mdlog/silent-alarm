// Deposit: top up the selected vault from the connected wallet. The contract takes a
// deposit from anyone, frozen or not.
import { AddFunds } from '../components/OwnerApp';
import { fmtNight } from '../lib/format';
import { selectedVault, useStore } from '../store';
import { Loading, NoVault, PageHead, viewOf } from './common';

export function DepositSection() {
  const s = useStore();
  const vault = selectedVault(s);
  if (!vault) return <NoVault />;
  const view = viewOf(vault);
  if (!view) return <Loading />;
  return (
    <>
      <PageHead title="Deposit" sub={`Add NIGHT to ${vault.name} from your ${s.wallet?.name ?? 'wallet'} balance.`} />
      <div className="app-narrow">
        <div className="app-stat">
          <span className="app-label">In the vault now</span>
          <strong>{fmtNight(view.balance)} NIGHT</strong>
        </div>
        <div className="app-card">
          <AddFunds vault={vault} />
        </div>
      </div>
    </>
  );
}
