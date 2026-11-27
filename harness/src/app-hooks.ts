// Hooks for the two app-level distinguishers (PRD §4 M-2), run against the built
// app with Playwright rather than the simulator:
//
//   - HAR: every network request the owner app makes during one withdraw session
//     (PIN typed -> "Sent ✓"). Normal and duress sessions must be byte-identical
//     in method, path and body size, and in order.
//   - IndexedDB write order: every write the owner app makes to IndexedDB during
//     one withdraw session (store, key, value size), in order.
//
// TODO(app): record N sessions per class with Playwright (page.routeFromHAR /
// context.recordHar, and an IndexedDB put/delete spy injected with addInitScript),
// map each session to its signature with the helpers below, then call
// harDistinguisher / idbWriteOrderDistinguisher and add the results to
// harness/results.json next to the simulator distinguishers.
import { type DistinguisherResult, signatureDistinguisher } from './distinguishers';

export interface HarRequest {
  method: string;
  url: string;
  requestBytes: number;
  status: number;
}

export interface IdbWrite {
  op: 'put' | 'add' | 'delete' | 'clear';
  store: string;
  /** Key as written; pass a stable label (not the raw key) if keys are random ids. */
  key: string;
  valueBytes: number;
}

/** One session -> one signature. Host is dropped (it is the same app); query strings are kept. */
export function harSignature(session: HarRequest[]): string {
  return session
    .map((r) => {
      const u = new URL(r.url);
      return `${r.method} ${u.pathname}${u.search} ${r.requestBytes} ${r.status}`;
    })
    .join('\n');
}

export function idbSignature(session: IdbWrite[]): string {
  return session.map((w) => `${w.op} ${w.store} ${w.key} ${w.valueBytes}`).join('\n');
}

export function harDistinguisher(normal: HarRequest[][], duress: HarRequest[][]): DistinguisherResult {
  return signatureDistinguisher(
    'har',
    'owner app network requests during a withdraw session (method, path, size, status, order)',
    normal.map(harSignature),
    duress.map(harSignature),
  );
}

export function idbWriteOrderDistinguisher(normal: IdbWrite[][], duress: IdbWrite[][]): DistinguisherResult {
  return signatureDistinguisher(
    'indexeddb-write-order',
    'owner app IndexedDB writes during a withdraw session (op, store, key, size, order)',
    normal.map(idbSignature),
    duress.map(idbSignature),
  );
}
