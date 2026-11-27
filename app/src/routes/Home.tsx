import { ArrowRight, ArrowUpRight, CircleCheck, Clock3, Fingerprint, KeyRound, LockKeyhole, Shield, ShieldAlert } from 'lucide-react';
import { ArrowLink, Eyebrow, MiniPhone, TrustStamp } from '../components/ui';
import { Link } from '../router';

const STEPS = [
  {
    n: '01',
    icon: KeyRound,
    title: 'Guardian sets four PINs',
    text: "One normal, three duress. The owner's phone holds four encrypted slots and cannot tell which PIN opens which.",
  },
  {
    n: '02',
    icon: Clock3,
    title: 'Every withdrawal waits',
    text: 'A time-lock (24 h by policy, 15 min for a test run) and a cap on how much can be on its way at once.',
  },
  {
    n: '03',
    icon: Fingerprint,
    title: 'Only the guardian can read',
    text: "Each withdrawal carries a fresh ElGamal encryption of its flag. Only the guardian's key decrypts it.",
  },
  {
    n: '04',
    icon: Shield,
    title: 'A proof, not a promise',
    text: 'Clawback proves in zero knowledge that the flag says DURESS. A guardian cannot freeze a normal withdrawal.',
  },
];

const DOORS = [
  {
    tag: '01 / GUARDIAN',
    title: 'Prepare a trusted person',
    text: 'Create the guardian key and four PINs, then hand the owner their bundle.',
    href: '/guardian/setup',
    label: 'Set up as guardian',
    visual: 'guardian',
  },
  {
    tag: '02 / OWNER',
    title: 'Deploy a protected vault',
    text: "Deploy from the guardian's bundle, choose a time-lock, and fund it.",
    href: '/owner/setup',
    label: 'Set up an owner vault',
    visual: 'owner',
  },
  {
    tag: '03 / USE',
    title: 'Withdraw, watch, claw back',
    text: "The owner's phone and the guardian's console, on your vault on Midnight.",
    href: '/owner',
    label: 'Open your vault',
    visual: 'demo',
  },
  {
    tag: '04 / EVIDENCE',
    title: 'Check the numbers',
    text: 'Tests, the statistical harness, the proving bench, and the on-chain record.',
    href: '/judges',
    label: 'Open the evidence',
    visual: 'evidence',
  },
];

export function Home() {
  return (
    <main>
      <section className="hero-wrap">
        <div className="hero-copy">
          <Eyebrow>
            A NIGHT VAULT <span className="eyebrow-divider">/</span> ON MIDNIGHT
          </Eyebrow>
          <h1>
            Four PINs.
            <br />
            One of them is
            <br />
            <em>a cry for help.</em>
          </h1>
          <p className="hero-lede">
            Forced to unlock your vault, you type a duress PIN. Your phone says "Sent ✓" like always. Only your guardian can tell, and they
            claw the money back before the time-lock runs out.
          </p>
          <div className="hero-actions">
            <ArrowLink to="/guardian/setup">Set up a guardian and a vault</ArrowLink>
            <span className="hero-time">ON MIDNIGHT · NEEDS THE 1AM WALLET</span>
          </div>
          <div className="hero-proof">
            <span>
              <CircleCheck size={15} /> Same screen. Same wait. Every PIN.
            </span>
            <span>On 1,000 test vaults, every on-chain test stayed at chance.</span>
          </div>
        </div>
        <div className="hero-visual" aria-hidden>
          <div className="visual-note">
            <span>THE OWNER SEES</span>
            <strong>
              Sent <span>✓</span>
            </strong>
            <small>Every time.</small>
          </div>
          <div className="visual-orbit orbit-one" />
          <div className="visual-orbit orbit-two" />
          <div className="hero-shield">
            <div className="shield-ring">
              <ShieldAlert size={42} strokeWidth={1.15} />
            </div>
            <div className="orbit-label orbit-label-top">TIME-LOCKED WINDOW</div>
            <div className="orbit-label orbit-label-bottom">GUARDIAN KEY ONLY</div>
          </div>
          <div className="visual-index">
            01 — 04
            <br />
            <small>THE FLAG IS ENCRYPTED</small>
          </div>
          <div className="hero-annotation">
            <span className="annotation-line" />
            <span>Only the guardian knows.</span>
          </div>
        </div>
      </section>

      <section className="steps-section">
        <div className="steps-intro">
          <p className="section-label">A QUIET SAFETY NET</p>
          <h2>
            Built around a<br />
            <em>simple truth.</em>
          </h2>
          <p>If someone is watching, your phone must look ordinary. Protection happens in the delay, and in the hands of someone you trust.</p>
          <TrustStamp />
        </div>
        <div className="steps-list">
          {STEPS.map(({ n, icon: Icon, title, text }) => (
            <article className="step-row" key={n}>
              <span className="step-number">{n}</span>
              <span className="step-icon">
                <Icon size={19} strokeWidth={1.5} />
              </span>
              <div>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
              <ArrowUpRight className="step-arrow" size={16} />
            </article>
          ))}
        </div>
      </section>

      <section className="entry-section">
        <div className="entry-heading">
          <div>
            <p className="section-label">CHOOSE YOUR WAY IN</p>
            <h2>
              Understand it.
              <br />
              <em>Then make it yours.</em>
            </h2>
          </div>
          <p>Set up both roles yourself, use the vault on chain, or see how the evidence holds up.</p>
        </div>
        <div className="entry-grid">
          {DOORS.map((d) => (
            <Link to={d.href} className={`entry-card entry-${d.visual}`} key={d.tag}>
              <div className="entry-card-top">
                <span>{d.tag}</span>
                <ArrowUpRight size={16} />
              </div>
              <div className="entry-illustration">
                {d.visual === 'demo' ? (
                  <MiniPhone />
                ) : d.visual === 'guardian' ? (
                  <div className="entry-guardian-mark">
                    <ShieldAlert size={34} />
                    <span>
                      GUARDIAN
                      <br />
                      CONSOLE
                    </span>
                    <i>01 / 04</i>
                  </div>
                ) : d.visual === 'owner' ? (
                  <div className="entry-owner-mark">
                    <LockKeyhole size={28} />
                    <strong>24 h</strong>
                    <small>TIME-LOCKED</small>
                  </div>
                ) : (
                  <div className="entry-evidence-mark">
                    <span>45.8</span>
                    <i>—</i>
                    <span>54.2</span>
                    <small>PASS BAND</small>
                  </div>
                )}
              </div>
              <div className="entry-card-bottom">
                <div>
                  <h3>{d.title}</h3>
                  <p>{d.text}</p>
                </div>
                <span className="entry-link">
                  {d.label}
                  <ArrowRight size={14} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="closing-band">
        <div>
          <p className="section-label">FOR THE PEOPLE WHO SHOW UP</p>
          <h2>
            Safety should be
            <br />
            felt, not seen.
          </h2>
        </div>
        <div className="closing-copy">
          <p>A small, deliberate layer between a forced decision and a permanent loss.</p>
          <ArrowLink to="/guardian/setup">Set up a guardian and a vault</ArrowLink>
        </div>
      </section>
    </main>
  );
}
