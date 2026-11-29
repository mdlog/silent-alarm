// Where a path leads: the landing page, a dashboard section, the evidence page,
// or a redirect from one of the pages the dashboard replaced.

export type Section = 'overview' | 'withdraw' | 'deposit' | 'activity' | 'guardian' | 'settings' | 'new';

export type Route =
  | { kind: 'landing' }
  | { kind: 'app'; section: Section }
  | { kind: 'evidence' }
  | { kind: 'redirect'; to: string }
  | { kind: 'notFound' };

/** The six pages before the dashboard, and where each now lives. */
export const LEGACY_REDIRECTS: Readonly<Record<string, string>> = {
  '/owner': '/app',
  '/guardian': '/app/guardian',
  '/guardian/setup': '/app/new',
  '/owner/setup': '/app/new',
};

const SECTIONS: readonly Section[] = ['overview', 'withdraw', 'deposit', 'activity', 'guardian', 'settings', 'new'];

/**
 * A path resolves the same whether or not 1AM is connected, so a deep link survives the
 * unlock; until then the dashboard shows its wallet gate. "/" is always the landing page,
 * whose Launch App button leads to /app.
 */
export function resolveRoute(path: string): Route {
  const p = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (p === '/') return { kind: 'landing' };
  if (p === '/judges') return { kind: 'evidence' };
  if (p in LEGACY_REDIRECTS) return { kind: 'redirect', to: LEGACY_REDIRECTS[p] };
  if (p === '/app') return { kind: 'app', section: 'overview' };
  const m = /^\/app\/([a-z]+)$/.exec(p);
  const section = m?.[1] as Section | undefined;
  if (section && section !== 'overview' && SECTIONS.includes(section)) return { kind: 'app', section };
  return { kind: 'notFound' };
}

export function sectionPath(section: Section): string {
  return section === 'overview' ? '/app' : `/app/${section}`;
}

/** The Guardian section exists only for a vault whose guardian key this browser holds. */
export function guardSection(section: Section, hasGuardianKey: boolean): Section {
  return section === 'guardian' && !hasGuardianKey ? 'overview' : section;
}
