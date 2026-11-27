// Display helpers. Amounts on chain are integer base units.
// ASSUMPTION: NIGHT has 6 decimals (1 NIGHT = 1,000,000 base units). Display only;
// every amount the contract sees is an integer of base units.
export const DECIMALS = 6;
const UNIT = 10n ** BigInt(DECIMALS);

export function toUnits(night: string): bigint {
  const m = /^\s*(\d+)(?:\.(\d{1,6}))?\s*$/.exec(night);
  if (!m) throw new RangeError('Enter an amount like 250 or 12.5');
  return BigInt(m[1]) * UNIT + BigInt((m[2] ?? '').padEnd(DECIMALS, '0') || '0');
}

/** An amount the contract will take: `deposit` and `withdraw` both assert amount > 0. */
export function toPositiveUnits(night: string): bigint {
  const units = toUnits(night);
  if (units <= 0n) throw new RangeError('Enter an amount above 0.');
  return units;
}

export function fmtNight(units: bigint): string {
  const whole = units / UNIT;
  const frac = units % UNIT;
  const w = whole.toLocaleString('en-US');
  if (frac === 0n) return w;
  return `${w}.${frac.toString().padStart(DECIMALS, '0').replace(/0+$/, '')}`;
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(s: string): Uint8Array {
  const clean = s.trim().replace(/^0x/, '');
  if (!/^([0-9a-fA-F]{2})*$/.test(clean)) throw new RangeError('not a hex string');
  return Uint8Array.from(clean.match(/../g) ?? [], (b) => parseInt(b, 16));
}

export function shortHex(s: string, head = 6, tail = 4): string {
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export function bigHex(n: bigint, width = 64): string {
  return n.toString(16).padStart(width, '0');
}

/** "15 min", "24h", "2h 30 min" */
export function fmtDelay(seconds: number): string {
  if (seconds % 86_400 === 0) return `${(seconds / 86_400) * 24}h`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600}h`;
  if (seconds < 3_600) return `${Math.round(seconds / 60)} min`;
  return `${Math.floor(seconds / 3_600)}h ${Math.round((seconds % 3_600) / 60)} min`;
}

/** Countdown: "23:59:12", "14:05", "0:07" */
export function fmtCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  const ss = String(r).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function fmtClock(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** One error's own text, plus its code/reason when it gives them (DApp Connector APIError, Midnight.js errors). */
function ownText(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  const extra = e as Error & { code?: unknown; reason?: unknown };
  const parts = [e.message.trim()];
  if (typeof extra.code === 'string' && !e.message.includes(extra.code)) parts.push(`[${extra.code}]`);
  if (typeof extra.reason === 'string' && extra.reason && !e.message.includes(extra.reason)) parts.push(extra.reason);
  return parts.filter(Boolean).join(' ');
}

/**
 * The text to show for a failure. Midnight.js wraps wallet failures (balanceTx, submitTx, proving)
 * and puts the wallet's own error on `cause`; that is the part that says what went wrong, so it is
 * appended. Midnight.js has already redacted transaction and witness material from it.
 */
export function errorMessage(e: unknown): string {
  const causes: string[] = [];
  for (let c = (e as { cause?: unknown } | null)?.cause, depth = 0; c != null && depth < 3; c = (c as { cause?: unknown }).cause, depth++) {
    const t = ownText(c).replace(/^Error:\s*/, '');
    if (t && !causes.includes(t)) causes.push(t);
  }
  const top = errorMessageTop(e);
  if (!causes.length) return top;
  // Say whose words these are: the wallet's (fees, submission), the prover's (1AM's server
  // or a proof server on this machine), or the contract's own refusal.
  const raw = e instanceof Error ? e.message : String(e);
  const who = /^(balanceTx|submitTx) rejected/.test(raw) ? 'Wallet says' : /^proveTx rejected/.test(raw) ? 'Prover says' : 'Details';
  const said = `${top} ${who}: ${causes.join(' ← ')}`;
  // 1AM's bare refusal. Seen on Preview as the first answer after it sat idle; the retry went through.
  return who === 'Wallet says' && causes.length === 1 && causes[0] === 'Request failed'
    ? `${said}. 1AM gave no reason. After it has sat idle, its first answer can be this; open 1AM and try again.`
    : said;
}

function errorMessageTop(e: unknown): string {
  const raw = e instanceof Error ? ownText(e) : String(e);
  const wrapped = /^(balanceTx|submitTx|proveTx) rejected the transaction( \(circuit '[^']*'\))?\./.exec(raw);
  if (wrapped) {
    const what = { balanceTx: 'The wallet would not pay the fee for', submitTx: 'The wallet would not submit', proveTx: 'The prover would not prove' }[
      wrapped[1] as 'balanceTx' | 'submitTx' | 'proveTx'
    ];
    return `${what} this transaction${wrapped[2] ?? ''} (${wrapped[1]}).`;
  }
  return raw.replace(/^.*failed assert:\s*/i, '').replace(/^Error:\s*/, '');
}

/**
 * DUST as a share of its cap, one decimal. Null when the two cannot be on the same scale:
 * on Preview, 1AM 6.4 reports a balance far above its own cap.
 */
export function dustPercent({ balance, cap }: { balance: bigint; cap: bigint }): number | null {
  if (cap <= 0n || balance > cap) return null;
  return Number((balance * 1000n) / cap) / 10;
}
