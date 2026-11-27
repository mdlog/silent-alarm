// Settings: what this vault is, and the form for the owner's new PINs after a re-arm.
import { NewBundle } from '../components/OwnerApp';
import { fmtDelay, fmtNight } from '../lib/format';
import { selectedVault, useStore } from '../store';
import { CopyButton, Loading, NoVault, PageHead, viewOf } from './common';

export function SettingsSection() {
  const s = useStore();
  const vault = selectedVault(s);
  if (!vault) return <NoVault />;
  const view = viewOf(vault);
  if (!view) return <Loading />;
  // The owner's words for it: Settings is open on the owner's phone too.
  const guardian = !view.guardianReady ? 'Waiting for the guardian to activate' : view.frozen ? 'On hold' : 'Active';
  return (
    <>
      <PageHead title="Settings" sub={vault.name} />
      <div className="app-card">
        <dl className="app-facts">
          <div>
            <dt>Name</dt>
            <dd>{vault.name}</dd>
          </div>
          <div>
            <dt>Contract address</dt>
            <dd className="app-facts-address">
              <code>{vault.id}</code>
              <CopyButton text={vault.id} />
            </dd>
          </div>
          <div>
            <dt>Time-lock</dt>
            <dd>{fmtDelay(view.delay)}</dd>
          </div>
          <div>
            <dt>Limit on its way at once</dt>
            <dd>{fmtNight(view.cap)} NIGHT</dd>
          </div>
          <div>
            <dt>Guardian</dt>
            <dd>{guardian}</dd>
          </div>
        </dl>
      </div>
      {vault.hasOwnerKeys && vault.loadOwnerBundle && (
        <div className="app-card">
          <NewBundle vault={vault} />
        </div>
      )}
    </>
  );
}
