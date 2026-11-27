// Silent Alarm: one dashboard per vault, on chain only. Every call is proved, balanced
// and paid through the 1AM wallet on Midnight (Preview by default).
import { useEffect } from 'react';
import { Toasts } from './components/Chrome';
import { Link, redirect, usePath } from './router';
import { Judges } from './routes/Judges';
import { AppShell, ShellTop } from './shell/AppShell';
import { guardSection, resolveRoute, sectionPath } from './shell/routes';
import { Welcome } from './shell/Welcome';
import { selectedVault, useGuardianDaemon, useStore, useTicker, useVaultPolling } from './store';

export function App() {
  const path = usePath();
  const s = useStore();
  // Once, for every screen: the countdowns, the vault refresh, and the guardian's
  // scheduled clawbacks keep running whichever section (or the evidence page) is open.
  useTicker();
  useVaultPolling();
  useGuardianDaemon();
  const unlocked = !!s.wallet && !!s.chainCtx;
  const route = resolveRoute(path, { unlocked });
  const section = route.kind === 'app' ? guardSection(route.section, selectedVault(s)?.hasGuardianKey ?? false) : null;
  // A redirect from an old page, or (once unlocked, so a deep link survives the gate)
  // from the Guardian section of a vault whose guardian key is not in this browser.
  const redirectTo =
    route.kind === 'redirect' ? route.to : route.kind === 'app' && unlocked && section !== route.section ? sectionPath(section!) : null;
  useEffect(() => {
    if (redirectTo) redirect(redirectTo);
  }, [redirectTo]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  let page: React.ReactElement | null = null;
  if (route.kind === 'welcome') page = <Welcome />;
  else if (route.kind === 'app') page = <AppShell section={section!} />;
  else if (route.kind === 'evidence')
    page = (
      <div className="paper-page judges-page">
        <ShellTop />
        <Judges />
      </div>
    );
  else if (route.kind === 'notFound')
    page = (
      <div className="app-shell app-shell-locked">
        <ShellTop />
        <main className="app-main app-main-gate">
          <div className="app-card">
            <h2 className="app-card-title">Nothing here</h2>
            <p className="app-muted">
              <Link to="/app">Go to your vault</Link>
            </p>
          </div>
        </main>
      </div>
    );
  return (
    <>
      {page}
      <Toasts />
    </>
  );
}
