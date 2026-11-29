import { LEGACY_REDIRECTS, guardSection, resolveRoute, sectionPath } from './routes';

describe('routes', () => {
  it('opens on the landing page', () => {
    expect(resolveRoute('/')).toEqual({ kind: 'landing' });
  });
  it('maps every section path, with or without a trailing slash', () => {
    expect(resolveRoute('/app')).toEqual({ kind: 'app', section: 'overview' });
    expect(resolveRoute('/app/')).toEqual({ kind: 'app', section: 'overview' });
    for (const s of ['withdraw', 'deposit', 'activity', 'guardian', 'settings', 'new'] as const)
      expect(resolveRoute(`/app/${s}/`)).toEqual({ kind: 'app', section: s });
  });
  it('resolves a deep link the same before the unlock', () => {
    expect(resolveRoute('/app/withdraw')).toEqual({ kind: 'app', section: 'withdraw' });
  });
  it('redirects the old pages', () => {
    expect(LEGACY_REDIRECTS).toEqual({ '/owner': '/app', '/guardian': '/app/guardian', '/guardian/setup': '/app/new', '/owner/setup': '/app/new' });
    expect(resolveRoute('/owner/')).toEqual({ kind: 'redirect', to: '/app' });
    expect(resolveRoute('/guardian/setup')).toEqual({ kind: 'redirect', to: '/app/new' });
  });
  it('keeps /judges as the evidence page and answers everything else with not found', () => {
    expect(resolveRoute('/judges')).toEqual({ kind: 'evidence' });
    expect(resolveRoute('/app/nope')).toEqual({ kind: 'notFound' });
    expect(resolveRoute('/nope')).toEqual({ kind: 'notFound' });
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
