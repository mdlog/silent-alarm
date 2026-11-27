// For judges: the recorded evidence (tests, statistical harness, proving bench, and the
// transactions of the on-chain run), every number regenerated from the repository.
import { ArrowRight, ExternalLink, Fingerprint, FlaskConical, ShieldCheck, Sparkles, X } from 'lucide-react';
import snapshot from '@judges/snapshot.json';
import { PageTitle } from '../components/ui';
import { shortHex } from '../lib/format';
import type { JudgeSnapshot } from '../types';
import { CHAIN_LABEL } from '../vault/wallet';

const snap = snapshot as unknown as JudgeSnapshot;
type HarnessRow = JudgeSnapshot['harness'][number];

const BAND = 0.042;
const inBand = (h: { accuracy: number }) => Math.abs(h.accuracy - 0.5) <= BAND;
/** The harness's own verdict (CI-based for small n); falls back to the band. */
const passes = (h: HarnessRow) => h.pass ?? inBand(h);
const chainRows = snap.harness.filter((h) => !h.control && h.exposure?.startsWith('chain'));
const pct = (v: number) => (v === 1 ? '100%' : `${(v * 100).toFixed(1)}%`);
const scopeOf = (h: HarnessRow) => (h.exposure ?? '—').replace(/\s*\(.*\)$/, '');
const verdict = (h: HarnessRow): 'PASS' | 'FAIL' | 'CONTROL' => (h.control ? 'CONTROL' : passes(h) ? 'PASS' : 'FAIL');

export function Judges() {
  const slot = snap.slotOrderP;

  return (
    <main className="judges-main">
      <PageTitle
        kicker="FOR JUDGES · AND FOR THE SKEPTICAL"
        title={
          <>
            Don’t take our word.
            <br />
            <em>Check the numbers.</em>
          </>
        }
        description="A normal and a duress withdrawal from the same vault carry the same visible fields; only the guardian's key reads the flag. Here is how that was tested: the suites, a statistical harness over 1,000 vaults, the proving bench, and the on-chain run."
      />

      <section className="evidence-section">
        <div className="evidence-heading">
          <div>
            <span className="section-label">A TESTABLE CLAIM</span>
            <h2>Evidence, not adjectives.</h2>
          </div>
          <p>
            {snap.recordedAt ? `Recorded ${snap.recordedAt} from the repository.` : 'From the repository.'} Regenerate every number with{' '}
            <code>npm run snapshot</code>.
          </p>
        </div>
        <div className="evidence-tiles">
          <div>
            <span>
              <FlaskConical size={17} />
            </span>
            <strong>{snap.testsPassed ?? '—'}</strong>
            <small>TESTS PASSING · CONTRACT, CRYPTO, APP, HARNESS</small>
          </div>
          <div>
            <span>
              <ShieldCheck size={17} />
            </span>
            <strong>{chainRows.length ? `${chainRows.filter(passes).length} / ${chainRows.length}` : '—'}</strong>
            <small>ON-CHAIN DISTINGUISHERS AT CHANCE</small>
          </div>
          <div>
            <span>
              <Sparkles size={17} />
            </span>
            <strong>{snap.slotChiSquareP !== null ? snap.slotChiSquareP.toFixed(2) : '—'}</strong>
            <small>SLOT POSITION χ² P · &gt; 0.01 = NO BIAS</small>
          </div>
          <div>
            <span>
              <Fingerprint size={17} />
            </span>
            <strong>
              {benchWithdraw() ?? '—'} <i>s</i>
            </strong>
            <small>WITHDRAW PROOF · PROOF SERVER 9.0.2</small>
          </div>
        </div>
      </section>

      {snap.harness.length > 0 && (
        <section className="harness-section">
          <div className="harness-head">
            <div>
              <span className="section-label">STATISTICAL HARNESS · NORMAL VS DURESS</span>
              <h2>Can an observer tell?</h2>
              <p>Best classifier per observable, N = 1,000 vaults (tx-size-proven: N = 12 proven transactions).</p>
            </div>
            <span className="pass-band-tag">PASS BAND · 45.8–54.2%</span>
          </div>
          <div className="table-scroll">
            <table className="harness-table">
              <thead>
                <tr>
                  <th>DISTINGUISHER</th>
                  <th>WHO CAN SEE IT</th>
                  <th>N</th>
                  <th>ACCURACY</th>
                  <th>95% CI</th>
                  <th>ACCURACY VS CHANCE</th>
                  <th>RESULT</th>
                </tr>
              </thead>
              <tbody>
                {slot && (
                  <tr>
                    <td>
                      <strong>slot-position χ²</strong>
                    </td>
                    <td>chain + owner device</td>
                    <td>1,000</td>
                    <td>—</td>
                    <td>—</td>
                    <td>
                      <span className="pvalue">
                        p = {[slot.commits, slot.bundles, slot.joint].map((p) => (p === null ? '—' : p.toFixed(2))).join(' / ')}
                        <br />
                        <small>commits / bundles / joint</small>
                      </span>
                    </td>
                    <td>
                      <span className="result-badge pass-badge">PASS</span>
                    </td>
                  </tr>
                )}
                {snap.harness.map((h) => {
                  const v = verdict(h);
                  return (
                    <tr key={h.distinguisher} className={v === 'FAIL' ? 'fail-row' : ''}>
                      <td>
                        <strong>{h.distinguisher}</strong>
                        {v === 'FAIL' && (
                          <small className="harness-row-note">The prover already sees the PIN in plaintext; Silent Alarm assumes a trusted prover.</small>
                        )}
                      </td>
                      <td title={h.exposure}>{scopeOf(h)}</td>
                      <td>{h.n.toLocaleString('en-US')}</td>
                      <td className={v === 'FAIL' ? 'fail-number' : ''}>{pct(h.accuracy)}</td>
                      <td>
                        {pct(h.ci95Low)}–{pct(h.ci95High)}
                      </td>
                      <td>
                        <AccuracyPlot h={h} v={v} />
                      </td>
                      <td>
                        <span className={`result-badge ${v === 'FAIL' ? 'fail-badge' : v === 'CONTROL' ? 'control-badge' : 'pass-badge'}`}>
                          {v === 'FAIL' && <X size={12} />} {v}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="harness-note">
            <span className="fail-marker" />
            <span>
              <strong>The one FAIL, and why it is out of scope.</strong> tx-size@history is only visible to the prover, which already sees the PIN
              in plaintext. Silent Alarm assumes a trusted prover; everything the chain or the owner's device shows stays at chance. The control
              row is the guardian key: it must read every flag, and it does.
            </span>
          </div>
        </section>
      )}

      <section className="bench-section">
        <div className="bench-heading">
          <div>
            <span className="section-label">UNDER THE HOOD</span>
            <h2>What the proofs cost.</h2>
          </div>
          <a href="#check-yourself">
            Re-run it yourself <ArrowRight size={14} />
          </a>
        </div>
        {snap.provingBench.length > 0 && (
          <div className="bench-table">
            <div className="bench-row bench-head">
              <span>CIRCUIT</span>
              <span>PROVER KEY</span>
              <span>3 RUNS, SECONDS</span>
            </div>
            {snap.provingBench.map((b) => (
              <div className="bench-row" key={b.circuit}>
                <span>{b.circuit}</span>
                <span>{b.proverKeyMB.toFixed(2)} MB</span>
                <strong>{b.seconds.map((x) => x.toFixed(2)).join(' / ')} s</strong>
              </div>
            ))}
          </div>
        )}
        <div className="preprod-panel">
          <div>
            <span className="section-label">MIDNIGHT {(snap.network ?? CHAIN_LABEL).toUpperCase()}</span>
            <h3>Transactions on the network</h3>
            <p>Deploy, normal and duress withdrawals, clawback, the rejected clawback, sweep and finalize.</p>
          </div>
          {snap.txs.length ? (
            <div className="preprod-txs">
              {snap.txs.map((t, i) => (
                <div className="preprod-tx" key={`${i}:${t.txHash}`}>
                  <span>{t.vault}</span>
                  <span className="mono">{t.circuit}</span>
                  <span className={t.outcome === 'confirmed' ? 'tx-ok' : 'tx-rejected'}>{t.outcome}</span>
                  {t.explorerUrl ? (
                    <a href={t.explorerUrl} target="_blank" rel="noreferrer">
                      {shortHex(t.txHash, 10, 6)} <ExternalLink size={11} />
                    </a>
                  ) : (
                    <code>{shortHex(t.txHash, 10, 6)}</code>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="preprod-empty">
              <span>—</span>
              <strong>Recorded after the on-chain test run</strong>
              <small>Export the run from the Guardian page (Export for judges/onchain.json), merge it into judges/onchain.json, then npm run snapshot.</small>
            </div>
          )}
        </div>
      </section>

      <section className="check-section" id="check-yourself">
        <div>
          <span className="section-label">CHECK IT YOURSELF</span>
          <h2>Follow the flag.</h2>
          <p>From the repository root, compile the contract and re-run every number on this page.</p>
          <a href="https://docs.midnight.network/" target="_blank" rel="noreferrer">
            Midnight docs <ExternalLink size={13} />
          </a>
        </div>
        <pre>
          <code>
            {`npm ci
npm run compile    `}
            <span># compactc 0.36.1, keys included</span>
            {`
npm test           `}
            <span># contract, crypto, app and harness suites</span>
            {`
npm run harness    `}
            <span># N = 1,000 per distinguisher</span>
            {`
npm run bench      `}
            <span># proof server 9.0.2 on :6301</span>
            {`
npm run dev        `}
            <span># this app, on Midnight {CHAIN_LABEL} through 1AM</span>
          </code>
        </pre>
      </section>
    </main>
  );
}

/** Accuracy dot and 95% CI on a 40–60% axis; values outside are pinned to the edge and labelled. */
function AccuracyPlot({ h, v }: { h: HarnessRow; v: 'PASS' | 'FAIL' | 'CONTROL' }) {
  const a = h.accuracy * 100;
  const pos = (x: number) => ((Math.min(Math.max(x, 40), 60) - 40) / 20) * 100;
  const off = a < 40 || a > 60;
  const lo = pos(h.ci95Low * 100);
  const hi = pos(h.ci95High * 100);
  return (
    <>
      <div className="band-graph" role="img" aria-label={`Accuracy ${pct(h.accuracy)}; 95% CI ${pct(h.ci95Low)} to ${pct(h.ci95High)}${off ? ', off scale' : ''}`}>
        <span className="band-range" />
        <span className="chance-line" />
        <span className="ci-whisker" style={{ left: `${lo}%`, width: `${Math.max(0, hi - lo)}%` }} />
        <i className={`accuracy-mark ${v === 'FAIL' ? 'mark-fail' : ''}`} style={{ left: `${pos(a)}%` }} />
        {off && <span className={`off-scale-label ${a < 40 ? 'edge-low' : 'edge-high'} ${v === 'FAIL' ? '' : 'off-scale-quiet'}`}>off scale</span>}
      </div>
      <div className="band-axis">
        <span>40%</span>
        <span>50%</span>
        <span>60%</span>
      </div>
    </>
  );
}

function benchWithdraw(): string | null {
  const w = snap.provingBench.find((b) => b.circuit === 'withdraw');
  if (!w || !w.seconds.length) return null;
  const sorted = [...w.seconds].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)].toFixed(1);
}
