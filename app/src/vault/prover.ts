// Where the app's proofs are made. A proof's witnesses include the PIN and the owner
// secret, so whoever proves sees them. 1AM proves on its own server
// (api-preview.1am.xyz on Preview, seen 27 Nov 2026); a proof server the user runs
// keeps them on their machine. The wallet still balances and signs either way, and
// its own fee proof carries none of this app's witnesses.
const KEY = 'sa:prover';

/** A proof server URL: http(s), no trailing slash. */
export function proofServerUrl(input: string): string {
  const s = input.trim().replace(/\/+$/, '');
  const url = URL.canParse(s) ? new URL(s) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    throw new Error("Enter the proof server's URL, like http://localhost:6300.");
  }
  return s;
}

/** The proof server this browser proves on, or null for the wallet's own prover. */
export function savedProofServer(): string | null {
  try {
    const v = localStorage.getItem(KEY);
    return v ? proofServerUrl(v) : null;
  } catch {
    return null;
  }
}

export function saveProofServer(url: string | null): void {
  if (url) localStorage.setItem(KEY, proofServerUrl(url));
  else localStorage.removeItem(KEY);
}

/** Checks the server answers before any proof is sent to it. */
export async function checkProofServer(url: string): Promise<void> {
  let ok = false;
  try {
    ok = (await fetch(`${url}/health`, { signal: AbortSignal.timeout(5_000) })).ok;
  } catch {
    ok = false;
  }
  if (!ok)
    throw new Error(
      `No proof server answers at ${url}. Start one (docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2), or switch back to 1AM's prover.`,
    );
}
