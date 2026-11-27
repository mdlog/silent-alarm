// Where a path leads: the welcome screen, a dashboard section, the evidence page,
// or a redirect from one of the pages the dashboard replaced.

export type Section = 'overview' | 'withdraw' | 'deposit' | 'activity' | 'guardian' | 'settings' | 'new';

export type Route =
  | { kind: 'welcome' }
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
 * `unlocked`: 1AM is connected and the key store is open. A section path resolves the
 * same either way, so a deep link survives the unlock; the shell shows the gate meanwhile.
 */
export function resolveRoute(path: string, { unlocked }: { unlocked: boolean }): Route {
  const p = path.length > 1 ? path.replace(/\/$/, '') : path;
  if (p === '/') return unlocked ? { kind: 'redirect', to: '/app' } : { kind: 'welcome' };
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
