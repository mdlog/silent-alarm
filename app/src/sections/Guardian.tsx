// Guardian: the only place duress is visible. Shown only for a vault whose guardian
// key this browser holds (the shell sends any other vault to Overview).
import { GuardianConsole } from '../components/GuardianConsole';
import { selectedVault, useStore } from '../store';
import { NoVault, PageHead } from './common';

export function GuardianSection() {
  const s = useStore();
  const vault = selectedVault(s);
  if (!vault) return <NoVault />;
  return (
    <>
      <PageHead title="Guardian" sub={`${vault.name}. Your key reads every withdrawal's flag; on chain they all look the same.`} />
      <div className="app-guardian">
        {/* A new console per vault: nothing from one vault shows under another. */}
        <GuardianConsole key={vault.id} vault={vault} />
      </div>
    </>
  );
}
