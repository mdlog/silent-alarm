// Silent Alarm: one app, two roles (owner and guardian), on chain only: every call is
// proved, balanced and paid through the 1AM wallet on Midnight (Preview by default).
import { useEffect } from 'react';
import { Toasts } from './components/Chrome';
import { Footer, Header } from './components/ui';
import { Link, usePath } from './router';
import { Guardian } from './routes/Guardian';
import { GuardianSetup } from './routes/GuardianSetup';
import { Home } from './routes/Home';
import { Judges } from './routes/Judges';
import { Owner } from './routes/Owner';
import { OwnerSetup } from './routes/OwnerSetup';

const ROUTES: Record<string, () => React.ReactElement> = {
  '/': Home,
  '/guardian/setup': GuardianSetup,
  '/owner/setup': OwnerSetup,
  '/owner': Owner,
  '/guardian': Guardian,
  '/judges': Judges,
};

/** Page-level surface: the guardian console is the only dark (alarm) surface. */
const SHELL: Record<string, string> = {
  '/owner': 'paper-page owner-page',
  '/guardian': 'guardian-shell',
  '/guardian/setup': 'paper-page setup-page',
  '/owner/setup': 'paper-page setup-page',
  '/judges': 'paper-page judges-page',
};

export function App() {
  const raw = usePath();
  const path = raw.length > 1 ? raw.replace(/\/$/, '') : raw;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const Page = ROUTES[path] ?? NotFound;
  const dark = path === '/guardian';
  return (
    <div className={SHELL[path] ?? 'paper-page'}>
      <Header path={path} dark={dark} />
      <Page />
      <Footer />
      <Toasts />
    </div>
  );
}

function NotFound() {
  return (
    <main className="setup-main">
      <p className="muted-line">
        Nothing here. <Link to="/">Back to the overview</Link>
      </p>
    </main>
  );
}
