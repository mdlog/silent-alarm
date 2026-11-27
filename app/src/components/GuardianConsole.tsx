// The guardian's console: the only screen where duress is visible. It reads each
// withdrawal's flag with the guardian key, schedules the clawback, and lets the
// guardian act early ("victim is safe"), sweep tainted withdrawals and re-arm.
import { useState } from 'react';
import { AlertTriangle, ArrowRight, Download, ExternalLink, KeyRound, X } from 'lucide-react';
import { act, busy, setRearmed, toast, useStore } from '../store';
import { evidenceTxs, explorerTxUrl } from '../lib/evidence';
import { rearmVault } from '../shell/actions';
import { fmtClock, fmtCountdown, fmtDelay, fmtNight, hex, shortHex } from '../lib/format';
import { classify, openAlarms, sweepable, type Row } from '../vault/guardian';
import type { Circuit, TxEvent, VaultClient, VaultView } from '../vault/types';
import { Badge, Button } from './ui';
import { DEFAULT_NETWORK, explorerFor } from '../vault/wallet';

export const STATE_LABEL: Record<Row['state'], string> = {
  scheduled: 'Clawback scheduled',
  due: 'Clawing back…',
  clawed: 'Clawed back',
  missed: 'Window missed',
  watching: 'Time-locked',
  tainted: 'Tainted · held',
  swept: 'Swept',
  settled: 'Delivered',
};
const STATE_BADGE: Record<Row['state'], string> = {
  scheduled: 'alarm',
  due: 'alarm',
  clawed: 'alarm',
  missed: 'due',
  watching: 'warm',
  tainted: 'held',
  swept: 'dark',
  settled: 'green',
};

type Run = (circuit: Circuit, work: () => Promise<TxEvent>, okTitle: string) => Promise<void>;

function report(e: TxEvent, okTitle: string) {
  if (e.ok) toast('ok', okTitle, e.message);
  else if (/flag is not DURESS/.test(e.message))
    toast('fail', 'Proof failed: flag is not DURESS', 'The contract only accepts a clawback when the flag provably decrypts to DURESS.');
  else toast('fail', 'Rejected', e.message);
}

/** Everything a guardian surface needs, read once per render. */
export function useGuardian(vault: VaultClient) {
  const s = useStore();
  let view: VaultView | null = null;
  try {
    view = vault.view();
  } catch {
    view = null;
  }
  const now = vault.now();
  const rows = view ? classify(view, (p) => vault.readFlag(p), vault.clawbackLead, now) : [];
  const run: Run = async (circuit, work, okTitle) => report(await act(vault, circuit, work), okTitle);
  const recovered = view ? view.pending.filter((p) => p.phase === 'clawed' || p.phase === 'swept').reduce((a, p) => a + p.amount, 0n) : 0n;
  const status: 'off' | 'frozen' | 'armed' = !view?.guardianReady ? 'off' : view.frozen ? 'frozen' : 'armed';
  const lastGuardianEvent = s.events.find(
    (e) => e.vaultId === vault.id && (e.circuit === 'clawback' || e.circuit === 'sweep' || e.circuit === 'rearm' || e.circuit === 'registerGuardian'),
  );
  return { view, now, rows, alarms: openAlarms(rows), tainted: sweepable(rows), run, recovered, status, stage: busy(s, vault), lastGuardianEvent };
}
export type GuardianState = ReturnType<typeof useGuardian>;

export const STATUS_LABEL = { off: 'Not activated', frozen: 'Frozen', armed: 'Armed' } as const;

export function GuardianConsole({ vault }: { vault: VaultClient }) {
  const s = useStore();
  const g = useGuardian(vault);
  // Kept in the store, so the PINs survive leaving this section while the re-arm proves.
  const newPins = s.rearmed[vault.id] ?? null;
  const { view, now, rows, alarms, run, recovered, status, stage } = g;
  if (!view) return <p className="console-loading">Loading vault…</p>;
  const inWindow = view.pending.filter((p) => p.phase === 'pending').length;

  return (
    <div className="console">
      <div className="guardian-overview">
        <div className="overview-stat">
          <span>IN VAULT</span>
          <strong>
            {fmtNight(view.balance)} <small>NIGHT</small>
          </strong>
          <span>{recovered > 0n ? `${fmtNight(recovered)} NIGHT sent to recovery` : 'Nothing sent to recovery'}</span>
        </div>
        <div className="overview-stat">
          <span>ON ITS WAY / CAP</span>
          <strong>
            {fmtNight(view.outstanding)} <small>/ {fmtNight(view.cap)}</small>
          </strong>
          <span>
            {String(inWindow).padStart(2, '0')} withdrawal{inWindow === 1 ? '' : 's'} in the window
          </span>
        </div>
        <div className="overview-stat">
          <span>TIME-LOCK</span>
          <strong>{fmtDelay(view.delay)}</strong>
          <span>Auto-clawback at T−{fmtDelay(vault.clawbackLead)}</span>
        </div>
        <div className="overview-stat overview-status">
          <span>GUARDIAN STATUS</span>
          <strong>
            <i className={status === 'frozen' ? 'status-frozen' : status === 'off' ? 'status-off' : ''} />
            {STATUS_LABEL[status]}
          </strong>
          <span>{status === 'armed' ? 'Reading every flag with your key' : status === 'frozen' ? 'Duress clawback done' : 'Action required'}</span>
        </div>
      </div>

      <GuardianBanners vault={vault} g={g} />

      {alarms.map((r) => (
        <AlarmCard key={String(r.p.id)} row={r} now={now} delay={view.delay} vault={vault} disabled={!!stage} onClaw={run} />
      ))}

      <FrozenBanner vault={vault} g={g} />

      {newPins && (
        <div className="rearm-pins">
          <div className="rearm-pins-head">
            <div>
              <span className="section-label">TELL THE OWNER, IN PERSON</span>
              <h3>Fresh PINs</h3>
            </div>
            <button className="export-button" onClick={() => setRearmed(vault.id, null)}>
              I told them
            </button>
          </div>
          <div className="pin-card-grid">
            <PinCard pin={newPins.normal} kind="normal" index={1} />
            {newPins.duress.map((p, i) => (
              <PinCard key={p} pin={p} kind="duress" index={i + 2} />
            ))}
          </div>
          {newPins.bundle && (
            <>
              <p className="rearm-hint">
                Give the owner this new slot bundle too, privately. On their device, in Settings: "Guardian gave you new PINs?". If this browser also
                holds the owner keys, it already has it.
              </p>
              <textarea className="bundle-input" readOnly value={newPins.bundle} />
            </>
          )}
        </div>
      )}

      <LastResult g={g} />

      <section className="ledger-section">
        <div className="ledger-heading">
          <div>
            <span className="section-label">EVERY WITHDRAWAL</span>
            <h2>Withdrawal ledger</h2>
            <p>Your key reads each flag. On chain, they all look the same.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>#</th>
                <th>AMOUNT</th>
                <th>DESTINATION</th>
                <th>UNLOCKS</th>
                <th>DECRYPTED FLAG</th>
                <th>STATE</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={String(r.p.id)} className={r.flag === 'DURESS' && r.p.phase === 'pending' ? 'is-duress' : undefined}>
                  <td className="mono">{String(r.p.id)}</td>
                  <td>{fmtNight(r.p.amount)} NIGHT</td>
                  <td className="mono">{shortHex(hex(r.p.dest), 6, 4)}</td>
                  <td>
                    {fmtClock(r.p.unlockAt)}
                    {r.p.phase === 'pending' && <small className="ledger-sub">{r.p.unlockAt > now ? `in ${fmtCountdown(r.p.unlockAt - now)}` : 'unlocked'}</small>}
                  </td>
                  <td>
                    <FlagText flag={r.flag} />
                  </td>
                  <td>
                    <Badge kind={STATE_BADGE[r.state]}>{STATE_LABEL[r.state]}</Badge>
                  </td>
                  <td>
                    <RowAction r={r} vault={vault} disabled={!!stage} run={run} />
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} className="table-empty">
                    Nothing yet. Every withdrawal will appear here; on chain, they all look the same.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      <EventLog vault={vault} />
    </div>
  );
}

/** Activation (prove the guardian key) and the read-only notice. */
export function GuardianBanners({ vault, g }: { vault: VaultClient; g: GuardianState }) {
  if (!g.view) return null;
  if (!vault.hasGuardianKey)
    return (
      <div className="activate-banner">
        <div className="activate-icon">
          <KeyRound size={19} />
        </div>
        <div>
          <span className="section-label">READ-ONLY</span>
          <h3>No guardian key in this browser</h3>
          <p>This browser does not hold the guardian key for this vault, so it cannot read flags.</p>
        </div>
      </div>
    );
  if (g.view.guardianReady) return null;
  return (
    <div className="activate-banner">
      <div className="activate-icon">
        <KeyRound size={19} />
      </div>
      <div>
        <span className="section-label">GUARDIAN ACTIVATION</span>
        <h3>Activate the vault</h3>
        <p>Prove you hold the guardian key. Withdrawals stay closed until you do, so a typo in setup cannot lock the owner into an unwatched vault.</p>
      </div>
      <button className="guardian-button" disabled={!!g.stage} onClick={() => g.run('registerGuardian', () => vault.registerGuardian(), 'Vault activated')}>
        Prove guardian key <ArrowRight size={15} />
      </button>
    </div>
  );
}

export function FrozenBanner({ vault, g }: { vault: VaultClient; g: GuardianState }) {
  if (!g.view?.frozen) return null;
  const { tainted, stage, run, view } = g;
  return (
    <div className="frozen-banner">
      <AlertTriangle size={20} />
      <div>
        <strong>Vault frozen after a duress clawback.</strong>
        <p>
          Every pending withdrawal that unlocks at or after <span className="mono">{fmtClock(view.taintFrom)}</span> was made inside the attack
          window and is tainted: it can only ever reach the recovery address. Withdrawals that unlock earlier settle normally.
        </p>
      </div>
      <div className="frozen-actions">
        {tainted.length > 0 && (
          <Button
            variant="danger"
            disabled={!!stage}
            onClick={async () => {
              for (const r of tainted) await run('sweep', () => vault.sweep(r.p.id), `Swept #${r.p.id} to recovery`);
            }}
          >
            Sweep {tainted.length} tainted to recovery
          </Button>
        )}
        <Button
          variant="secondary"
          className="rearm-button"
          disabled={!!stage || view.outstanding > 0n}
          title={view.outstanding > 0n ? 'Settle every pending withdrawal first' : undefined}
          onClick={async () => report(await rearmVault(vault), 'Vault re-armed')}
        >
          Re-arm with fresh PINs
        </Button>
      </div>
    </div>
  );
}

/** The outcome of the guardian's last call on this vault, next to where it happened. */
export function LastResult({ g, compact }: { g: GuardianState; compact?: boolean }) {
  const [hidden, setHidden] = useState<TxEvent | null>(null);
  const e = g.lastGuardianEvent;
  if (!e || e === hidden) return null;
  const notDuress = !e.ok && /flag is not DURESS/.test(e.message);
  const text = e.ok ? e.message : notDuress ? 'Proof failed: flag is not DURESS. The contract only accepts a clawback when the flag provably decrypts to DURESS.' : `Rejected: ${e.message}`;
  if (compact)
    return (
      <div className={`demo-result ${e.ok ? '' : 'result-fail'}`} role="status">
        {text}
      </div>
    );
  return (
    <div className={`guardian-notice ${e.ok ? '' : 'notice-fail'}`} role="status">
      <span>
        <span className="mono">{fmtClock(e.at)}</span> · {text}
      </span>
      <button onClick={() => setHidden(e)} aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  );
}

function FlagText({ flag }: { flag: string | null }) {
  if (flag === 'DURESS') return <span className="flag-duress">Duress</span>;
  if (flag === 'NORMAL') return <span className="flag-normal">Normal</span>;
  return <span className="flag-normal">Unreadable</span>;
}

function RowAction({ r, vault, disabled, run }: { r: Row; vault: VaultClient; disabled: boolean; run: Run }) {
  if (r.state === 'tainted')
    return (
      <button className="table-action" disabled={disabled} onClick={() => run('sweep', () => vault.sweep(r.p.id), `Swept #${r.p.id}`)}>
        Sweep
      </button>
    );
  if (r.state === 'watching' && r.flag === 'NORMAL')
    return (
      <button
        className="table-action"
        disabled={disabled}
        title="The contract only accepts a proof that this flag decrypts to DURESS"
        onClick={() => run('clawback', () => vault.clawback(r.p.id), 'Clawed back')}
      >
        Attempt clawback
      </button>
    );
  return null;
}

export function AlarmCard({
  row,
  now,
  delay,
  vault,
  disabled,
  onClaw,
  compact,
}: {
  row: Row;
  now: number;
  delay: number;
  vault: VaultClient;
  disabled: boolean;
  onClaw: Run;
  compact?: boolean;
}) {
  const start = row.p.unlockAt - delay;
  const span = row.p.unlockAt - start;
  const pct = Math.min(100, Math.max(0, ((now - start) / span) * 100));
  const mark = Math.min(100, Math.max(0, ((row.clawbackAt - start) / span) * 100));
  const untilClaw = row.clawbackAt - now;
  return (
    <article className={`alarm-card${compact ? ' demo-alarm' : ''}`} aria-live="assertive">
      <div className="alarm-topline">
        <span className="alarm-tag">
          <span className="alarm-pulse" /> SILENT ALARM · DURESS PIN USED
        </span>
        <span className="alarm-id">
          #{String(row.p.id)} <span>·</span> {vault.name}
        </span>
      </div>
      <div className="alarm-content">
        <div className="alarm-primary">
          <div>
            <span className="alarm-eyebrow">DURESS WITHDRAWAL</span>
            <h2>
              {fmtNight(row.p.amount)} <small>NIGHT</small>
            </h2>
            <p>
              To <code>{shortHex(hex(row.p.dest), 6, 4)}</code> · unlocks {fmtClock(row.p.unlockAt)}
            </p>
          </div>
          <div className="alarm-countdown">
            <span>{untilClaw > 0 ? 'AUTO-CLAWBACK IN' : 'CLAWING BACK'}</span>
            <strong>{fmtCountdown(untilClaw)}</strong>
            <div className="alarm-track" title="Clawback window">
              <i style={{ width: `${pct}%` }} />
              <b style={{ left: `${mark}%` }} />
            </div>
            <small>Unlocks in {fmtCountdown(row.p.unlockAt - now)}</small>
          </div>
        </div>
        {!compact && (
          <div className="alarm-warning-grid">
            <div>
              <AlertTriangle size={14} />
              <p>
                Do not contact the owner during the window: the attacker may be holding their phone. <strong>Call the police.</strong>
              </p>
            </div>
            <div>
              <ExternalLink size={14} />
              <p>
                The attacker learns the moment you claw back: <strong>the payout to recovery is public.</strong>
              </p>
            </div>
          </div>
        )}
        <Button
          variant="danger"
          className="clawback-button"
          disabled={disabled}
          onClick={() => onClaw('clawback', () => vault.clawback(row.p.id), 'Clawed back to recovery · vault frozen')}
        >
          Victim is safe → claw back now <ArrowRight size={16} />
        </Button>
        {!compact && (
          <p className="alarm-hint">
            Waiting keeps the attacker unaware until T−{fmtDelay(vault.clawbackLead)}. Clawing back early is safe once the owner is.
          </p>
        )}
      </div>
    </article>
  );
}

export function EventLog({ vault }: { vault: VaultClient }) {
  const s = useStore();
  const list = s.events.filter((e) => e.vaultId === vault.id).slice(0, 10);
  return (
    <section className="event-section">
      <div className="event-heading">
        <div>
          <span className="section-label">AUDIT TRAIL</span>
          <h2>Calls from this browser</h2>
        </div>
        <button className="export-button" onClick={() => exportRun(vault, s.events)}>
          <Download size={14} /> Export for judges/onchain.json
        </button>
      </div>
      <div className="event-list">
        {list.map((e, i) => (
          <div className="event-row" key={i}>
            <span className={`event-dot${e.ok ? '' : ' event-bad'}`} />
            <time>{fmtClock(e.at)}</time>
            <span>
              <b className="event-circuit">{e.circuit}</b> {e.ok ? e.message : `rejected: ${e.message}`}
            </span>
            <TxRef e={e} />
          </div>
        ))}
        {!list.length && <div className="event-row event-empty">No calls from this browser yet.</div>}
      </div>
    </section>
  );
}

/** A call's transaction hash, linked to the explorer when there is one, or how long the call took. */
function TxRef({ e }: { e: TxEvent }) {
  const url = explorerTxUrl(explorerFor(DEFAULT_NETWORK), e.txHash);
  if (url && e.txHash)
    return (
      <a className="event-tx" href={url} target="_blank" rel="noreferrer" title="Open in Midnight Explorer">
        <code>{shortHex(e.txHash, 8, 6)}</code>
        <ExternalLink size={12} />
      </a>
    );
  return <code>{e.txHash ? shortHex(e.txHash, 8, 6) : e.ms < 1000 ? `${Math.round(e.ms)} ms` : `${(e.ms / 1000).toFixed(1)} s`}</code>;
}

export function PinCard({ pin, kind, index }: { pin: string; kind: 'normal' | 'duress'; index: number }) {
  return (
    <div className={`setup-pin ${kind === 'duress' ? 'duress-pin' : 'normal-pin'}`}>
      <span>
        0{index} · {kind === 'normal' ? 'NORMAL' : 'DURESS'}
      </span>
      <strong>{pin}</strong>
      <small>{kind === 'normal' ? 'Everyday withdrawal' : 'Private guardian signal'}</small>
    </div>
  );
}

/** Download this vault's evidence (confirmed calls and contract refusals) in the shape judges/onchain.json expects (see README). */
function exportRun(vault: VaultClient, events: TxEvent[]) {
  const view = vault.view();
  const txs = evidenceTxs(vault.name, vault.id, events, explorerFor(DEFAULT_NETWORK));
  const body = { network: DEFAULT_NETWORK, vaults: [{ name: vault.name, contractAddress: vault.id, delaySecs: view.delay }], txs, quizPair: null };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }));
  a.download = `silent-alarm-${DEFAULT_NETWORK}-${vault.id.slice(0, 8)}.json`;
  a.click();
}

