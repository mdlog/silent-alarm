// The landing hero's picture: the product in one loop. The owner types a duress PIN on the phone and sees
// "Sent ✓", the chain records an ordinary withdraw, and only the guardian's console raises the silent alarm.
// The copy mirrors the app's own screens (components/OwnerApp.tsx, sections/Withdraw.tsx,
// components/GuardianConsole.tsx); the withdrawals, blocks and flags are the filmed take's (sample.json).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, LockKeyhole } from 'lucide-react';
import sample from './sample.json';

type Phase = 'pin' | 'sent' | 'chain' | 'alarm';
const TIMELINE: [Phase, number][] = [
  ['pin', 2700],
  ['sent', 1600],
  ['chain', 1900],
  ['alarm', 5600],
];
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
/** Keys lit while the dots fill: an animation, not a PIN. */
const PRESSES = [4, 0, 8, 6, 2, 10];
// The countdowns the guardian's console showed when this alarm came in (seconds).
const CLAW_IN = 14 * 60 + 21;
const UNLOCK_IN = 19 * 60 + 21;

const STAGE_W = 640;
const STAGE_H = 560;

const normal = sample.withdrawals.find((w) => w.guardianReads === 'normal')!;
const duress = sample.withdrawals.find((w) => w.guardianReads === 'duress')!;
const short = (h: string, a = 4, b = 4) => `${h.slice(0, a)}…${h.slice(-b)}`;
const clock = (secs: number) => new Date(secs * 1000).toISOString().slice(11, 16);
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

const STEPS: { n: string; text: string; on: Phase[] }[] = [
  { n: '01', text: 'A duress PIN, typed under threat', on: ['pin', 'sent'] },
  { n: '02', text: 'An ordinary withdrawal on chain', on: ['chain'] },
  { n: '03', text: 'Only the guardian is alerted', on: ['alarm'] },
];

function useStill(): boolean {
  const [still] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  return still;
}

/** Steps through the timeline forever; a reduced-motion visitor gets the last frame, still. */
function useScene(still: boolean) {
  const [phase, setPhase] = useState<Phase>(still ? 'alarm' : 'pin');
  const [digits, setDigits] = useState(still ? 6 : 0);
  const [press, setPress] = useState(-1);
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    if (still) return;
    let timers: number[] = [];
    let i = 0;
    const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    const step = () => {
      timers.forEach(clearTimeout);
      timers = [];
      const [p, ms] = TIMELINE[i];
      setPhase(p);
      if (p === 'pin') {
        setDigits(0);
        setCycle((c) => c + 1);
        PRESSES.forEach((key, d) => {
          later(380 + d * 340, () => {
            setDigits(d + 1);
            setPress(key);
          });
          later(380 + d * 340 + 170, () => setPress(-1));
        });
      }
      later(ms, () => {
        i = (i + 1) % TIMELINE.length;
        step();
      });
    };
    step();
    return () => timers.forEach(clearTimeout);
  }, [still]);
  return { phase, digits, press, cycle };
}

/** Seconds left on the alarm's countdowns: they start when the alarm shows and tick while it stays. */
function useCountdown(running: boolean, still: boolean) {
  const [gone, setGone] = useState(0);
  useEffect(() => {
    setGone(0);
    if (!running || still) return;
    const t = window.setInterval(() => setGone((g) => g + 1), 1000);
    return () => window.clearInterval(t);
  }, [running, still]);
  return gone;
}

/** The stage is drawn at 640×560 and scaled down to fit its column. */
function useFit(ref: React.RefObject<HTMLDivElement | null>) {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / STAGE_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return scale;
}

export function HeroScene() {
  const still = useStill();
  const { phase, digits, press, cycle } = useScene(still);
  const gone = useCountdown(phase === 'alarm', still);
  const box = useRef<HTMLDivElement>(null);
  const scale = useFit(box);
  const onChain = phase === 'chain' || phase === 'alarm';
  const alarm = phase === 'alarm';
  return (
    <figure className={`hs is-${phase}`} aria-label="The owner's phone shows Sent; only the guardian's console shows the silent alarm">
      <div className="hs-box" ref={box} style={{ height: STAGE_H * scale }}>
        <div className="hs-stage" style={{ transform: `scale(${scale})` }} aria-hidden>
          <div className="hs-glow" />

          <p className="hs-label hs-label-phone">
            Owner’s phone
            <span>what the attacker sees</span>
          </p>
          <Phone phase={phase} digits={digits} press={press} />

          <div className={`hs-console ${alarm ? 'is-alarm' : ''}`}>
            <div className="hs-chrome">
              <i />
              <i />
              <i />
              <span>Guardian console</span>
              <em>guardian’s key only</em>
            </div>
            <div className="hs-console-body">
              <div className="hs-stats">
                <div>
                  <span>In vault</span>
                  <strong>
                    20 <small>NIGHT</small>
                  </strong>
                </div>
                <div>
                  <span>Time-lock</span>
                  <strong>15 min</strong>
                </div>
                <div>
                  <span>Status</span>
                  <strong className="hs-armed">
                    <b /> Armed
                  </strong>
                </div>
              </div>

              <div className="hs-alarm-wrap">
                <div className="hs-alarm-clip">
                  <div className="hs-alarm">
                    <div className="hs-alarm-top">
                      <span className="hs-alarm-tag">
                        <b /> SILENT ALARM · DURESS PIN USED
                      </span>
                      <span className="hs-alarm-id">#{duress.id} · Camille’s savings</span>
                    </div>
                    <div className="hs-alarm-main">
                      <div>
                        <span className="hs-eyebrow">Duress withdrawal</span>
                        <p className="hs-alarm-amount">
                          {duress.amount} <small>NIGHT</small>
                        </p>
                        <p className="hs-alarm-to">
                          To <code>{short(duress.dest, 6, 4)}</code> · unlocks {clock(duress.unlockAt)}
                        </p>
                      </div>
                      <div className="hs-countdown">
                        <span className="hs-eyebrow">Auto-clawback in</span>
                        <strong>{mmss(Math.max(0, CLAW_IN - gone))}</strong>
                        <i>
                          <b style={{ width: `${Math.min(100, 26 + gone * 0.6)}%` }} />
                        </i>
                        <small>Unlocks in {mmss(Math.max(0, UNLOCK_IN - gone))}</small>
                      </div>
                    </div>
                    <p className="hs-alarm-warn">
                      <AlertTriangle size={11} />
                      <span>
                        Don’t contact the owner: the attacker may hold their phone. <strong>Call the police.</strong>
                      </span>
                    </p>
                    <span className="hs-claw">
                      Victim is safe → claw back now <ArrowRight size={12} />
                    </span>
                  </div>
                </div>
              </div>

              <div className="hs-ledger">
                <div className="hs-ledger-head">
                  <strong>Withdrawal ledger</strong>
                  <span>Your key reads each flag. On chain, they all look the same.</span>
                </div>
                <div className="hs-row">
                  <span>#{normal.id}</span>
                  <span>
                    {normal.amount} <small>NIGHT</small>
                  </span>
                  <code>{short(normal.dest)}</code>
                  <span className="hs-pill">Normal</span>
                  <span className="hs-state">Time-locked</span>
                </div>
                <div className={`hs-row hs-row-new ${onChain ? 'is-in' : ''}`} key={cycle}>
                  <span>#{duress.id}</span>
                  <span>
                    {duress.amount} <small>NIGHT</small>
                  </span>
                  <code>{short(duress.dest)}</code>
                  {alarm ? (
                    <span className="hs-pill is-duress">Duress</span>
                  ) : (
                    <span className="hs-decrypt">
                      <b /> decrypting
                    </span>
                  )}
                  <span className={`hs-state ${alarm ? 'is-duress' : ''}`}>{alarm ? 'Clawback scheduled' : 'Time-locked'}</span>
                </div>
              </div>

              <div className="hs-audit">
                <div className="hs-ledger-head">
                  <strong>Calls from this browser</strong>
                  <span>Every one a transaction on Midnight Preview.</span>
                </div>
                {[...sample.setup].reverse().map((c) => (
                  <div className="hs-audit-row" key={c.tx}>
                    <span>{clock(c.time / 1000)}</span>
                    <strong>{c.circuit}</strong>
                    <span>{c.message}</span>
                    <code>{short(c.tx, 6, 4)}</code>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className={`hs-chain ${onChain ? 'is-in' : ''} ${phase === 'chain' ? 'is-live' : ''}`}>
            <span className="hs-chain-label">On chain · what anyone sees</span>
            {onChain ? (
              <div className="hs-chain-entry" key={cycle}>
                <p>
                  <strong>withdraw</strong>
                  <span>block {duress.block}</span>
                  <span>{duress.bytes.toLocaleString('en-US')} B</span>
                  <span>
                    {duress.amount} NIGHT → {short(duress.dest)}
                  </span>
                </p>
                <code>
                  flag ({short(duress.flag.c1, 8, 4)}, {short(duress.flag.c2, 8, 4)})
                </code>
              </div>
            ) : (
              <p className="hs-chain-wait">
                <b /> Midnight Preview · waiting for the next block
              </p>
            )}
          </div>
        </div>
      </div>

      <ol className="hs-steps">
        {STEPS.map((s) => {
          const order = STEPS.findIndex((x) => x.on.includes(phase));
          const me = STEPS.indexOf(s);
          return (
            <li key={s.n} className={me === order ? 'is-on' : me < order ? 'is-done' : ''}>
              <i>
                <b />
              </i>
              <span>{s.n}</span>
              {s.text}
            </li>
          );
        })}
      </ol>
      <figcaption className="hs-source">
        Real data from vault {short(sample.vault, 8, 6)} on Midnight Preview:{' '}
        <a href={`${sample.explorerTx}${duress.tx}`} target="_blank" rel="noreferrer">
          the duress withdrawal, block {duress.block}
        </a>
        .
      </figcaption>
    </figure>
  );
}

function Phone({ phase, digits, press }: { phase: Phase; digits: number; press: number }) {
  const pin = phase === 'pin';
  return (
    <div className="hs-phone">
      <div className="hs-screen">
        <div className="hs-status">
          <span>9:41</span>
          <i className="hs-island" />
          <span className="hs-status-icons">
            <i />
            <i />
            <i />
            <b />
          </span>
        </div>
        <div className="hs-appbar">
          <span className="hs-mini-brand">
            <i />
            silent<em>alarm</em>
          </span>
          <span>Withdraw</span>
        </div>
        {pin ? (
          <div className="hs-pin" key="pin">
            <div className="hs-pin-head">
              <span>Confirm with your PIN</span>
              <span>
                02 <i>/ 03</i>
              </span>
            </div>
            <LockKeyhole size={17} className="hs-pin-lock" />
            <p className="hs-pin-title">Enter your 6-digit PIN</p>
            <p className="hs-pin-sub">
              to approve <strong>{duress.amount} NIGHT</strong>
            </p>
            <div className="hs-dots">
              {Array.from({ length: 6 }, (_, i) => (
                <b key={i} className={i < digits ? 'is-on' : ''} />
              ))}
            </div>
            <div className="hs-keys">
              {KEYS.map((k, i) => (
                <span key={i} className={`${k ? '' : 'is-blank'} ${press === i ? 'is-press' : ''}`}>
                  {k}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="hs-sent" key="sent">
            <span className="hs-sent-check">
              <Check size={18} />
            </span>
            <span className="hs-eyebrow">Withdrawal requested</span>
            <p className="hs-sent-big">
              Sent <span>✓</span>
            </p>
            <p className="hs-sent-note">Settles in about 20 min. You can release it from Activity then.</p>
            <div className="hs-receipt">
              <p>
                {duress.amount} <small>NIGHT</small>
              </p>
              <span>To {short(duress.dest)}</span>
              <span className="hs-badge">Time-locked</span>
            </div>
            <span className="hs-done">Done</span>
          </div>
        )}
        <i className="hs-home" />
      </div>
    </div>
  );
}
