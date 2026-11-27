import { LEGACY_REDIRECTS, guardSection, resolveRoute, sectionPath } from './routes';

describe('routes', () => {
  it('sends a visitor to the welcome screen, and an unlocked account to the dashboard', () => {
    expect(resolveRoute('/', { unlocked: false })).toEqual({ kind: 'welcome' });
    expect(resolveRoute('/', { unlocked: true })).toEqual({ kind: 'redirect', to: '/app' });
  });
  it('maps every section path, with or without a trailing slash', () => {
    expect(resolveRoute('/app', { unlocked: true })).toEqual({ kind: 'app', section: 'overview' });
    expect(resolveRoute('/app/', { unlocked: true })).toEqual({ kind: 'app', section: 'overview' });
    for (const s of ['withdraw', 'deposit', 'activity', 'guardian', 'settings', 'new'] as const)
      expect(resolveRoute(`/app/${s}/`, { unlocked: true })).toEqual({ kind: 'app', section: s });
  });
  it('keeps a deep link while the key store is locked', () => {
    expect(resolveRoute('/app/withdraw', { unlocked: false })).toEqual({ kind: 'app', section: 'withdraw' });
  });
  it('redirects the old pages', () => {
    expect(LEGACY_REDIRECTS).toEqual({ '/owner': '/app', '/guardian': '/app/guardian', '/guardian/setup': '/app/new', '/owner/setup': '/app/new' });
    expect(resolveRoute('/owner/', { unlocked: false })).toEqual({ kind: 'redirect', to: '/app' });
    expect(resolveRoute('/guardian/setup', { unlocked: true })).toEqual({ kind: 'redirect', to: '/app/new' });
  });
  it('keeps /judges as the evidence page and answers everything else with not found', () => {
    expect(resolveRoute('/judges', { unlocked: false })).toEqual({ kind: 'evidence' });
    expect(resolveRoute('/app/nope', { unlocked: true })).toEqual({ kind: 'notFound' });
    expect(resolveRoute('/nope', { unlocked: true })).toEqual({ kind: 'notFound' });
  });
  it('builds section paths', () => {
    expect(sectionPath('overview')).toBe('/app');
    expect(sectionPath('guardian')).toBe('/app/guardian');
  });
  it('sends the Guardian section to Overview when this browser has no guardian key for the vault', () => {
    expect(guardSection('guardian', false)).toBe('overview');
    expect(guardSection('guardian', true)).toBe('guardian');
    expect(guardSection('withdraw', false)).toBe('withdraw');
  });
});
