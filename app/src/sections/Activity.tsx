// Activity: the vault's withdrawals (Release when one is ready), then every call this
// browser made on the vault, with its transaction.
import { EventLog } from '../components/GuardianConsole';
import { OwnerActivity } from '../components/OwnerApp';
import { selectedVault, useStore } from '../store';
import { Loading, NoVault, PageHead, viewOf } from './common';

export function ActivitySection() {
  const s = useStore();
  const vault = selectedVault(s);
  if (!vault) return <NoVault />;
  if (!viewOf(vault)) return <Loading />;
  return (
    <>
      <PageHead title="Activity" sub={vault.name} />
      <div className="app-card">
        <OwnerActivity vault={vault} />
      </div>
      <div className="app-card app-events">
        <EventLog vault={vault} />
      </div>
    </>
  );
}
