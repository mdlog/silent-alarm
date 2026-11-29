// The landing page at "/": what Silent Alarm is, the product in one animated scene (HeroScene: the owner's
// phone, the chain, the guardian's console), how it works, and the evidence in numbers. Launch App (top right)
// opens the dashboard at /app. Every number comes from judges/snapshot.json or the compiled contract.
import { useState } from 'react';
import { ArrowRight, ArrowUpRight, Github, Play } from 'lucide-react';
import snapshot from '@judges/snapshot.json';
import contractInfo from '@contract/managed/vault/compiler/contract-info.json';
import { Brand } from '../components/ui';
import { Link } from '../router';
import type { JudgeSnapshot } from '../types';
import { CHAIN_LABEL } from '../vault/wallet';
import { HeroScene } from './HeroScene';
import './landing.css';

const REPO = 'https://github.com/mdlog/silent-alarm';
const VIDEO_ID = '4aRcCdGucp4';
const VIDEO = `https://youtu.be/${VIDEO_ID}`;

const snap = snapshot as unknown as JudgeSnapshot;
// The same verdicts the evidence page shows (routes/Judges.tsx).
const chainRows = snap.harness.filter((h) => !h.control && h.exposure?.startsWith('chain'));
const chainPass = chainRows.filter((h) => h.pass ?? Math.abs(h.accuracy - 0.5) <= 0.042).length;
const circuits = contractInfo.circuits.filter((c) => !c.pure).map((c) => c.name);
const onChain = new Set(snap.txs.filter((t) => t.outcome === 'confirmed').map((t) => t.circuit));
const circuitsOnChain = circuits.filter((c) => onChain.has(c)).length;
const withdrawProof = (() => {
  const w = snap.provingBench.find((b) => b.circuit === 'withdraw');
  if (!w?.seconds.length) return null;
  return [...w.seconds].sort((a, b) => a - b)[Math.floor(w.seconds.length / 2)].toFixed(1);
})();

export function Landing() {
  return (
    <div className="lp">
      <LandingTop />
      <Hero />
      <Statement />
      <HowItWorks />
      <Evidence />
      <Demo />
      <Closing />
      <Footer />
    </div>
  );
}

function LaunchApp({ big = false }: { big?: boolean }) {
  return (
    <Link to="/app" className={`lp-launch ${big ? 'lp-launch-big' : ''}`}>
      Launch App <ArrowRight size={big ? 18 : 16} aria-hidden />
    </Link>
  );
}

function LandingTop() {
  return (
    <header className="lp-top">
      <Brand />
      <nav className="lp-nav" aria-label="Landing">
        <a href="#how">How it works</a>
        <Link to="/judges">Evidence</Link>
        <a href="#demo">Demo</a>
        <a href={REPO} target="_blank" rel="noreferrer">
          GitHub
        </a>
      </nav>
      <span className="lp-top-spacer" />
      <LaunchApp />
    </header>
  );
}

function Hero() {
  return (
    <section className="lp-hero">
      <div className="lp-hero-grain" aria-hidden />
      <div className="lp-hero-inner">
        <div className="lp-hero-copy">
          <p className="lp-kicker lp-rise" style={{ animationDelay: '40ms' }}>
            <span className="lp-kicker-dot" /> A duress signal for crypto vaults · Midnight {CHAIN_LABEL}
          </p>
          <h1 className="lp-rise" style={{ animationDelay: '120ms' }}>
            Four PINs.
            <em>One of them is a cry for&nbsp;help.</em>
          </h1>
          <p className="lp-lead lp-rise" style={{ animationDelay: '220ms' }}>
            Someone forces you to open your vault. You type a PIN and the screen says <strong>Sent</strong>, like always. But that PIN was a duress
            PIN: the withdrawal waits behind a time-lock, and only your guardian can tell it apart, in time to pull the money back.
          </p>
          <div className="lp-cta lp-rise" style={{ animationDelay: '320ms' }}>
            <LaunchApp big />
            <a className="lp-ghost" href="#demo">
              <Play size={15} aria-hidden /> Watch the 2:44 demo
            </a>
          </div>
          <p className="lp-fine lp-rise" style={{ animationDelay: '420ms' }}>
            Runs on Midnight {CHAIN_LABEL} with the 1AM wallet. Test tokens only.
          </p>
        </div>
        <HeroScene />
      </div>
    </section>
  );
}

function Statement() {
  return (
    <section className="lp-statement">
      <p className="lp-eyebrow">The problem</p>
      <blockquote>
        A seed phrase or a hardware wallet does exactly what the person holding it is told to do. Refuse under threat, and the threat gets worse.{' '}
        <em>Silent Alarm doesn’t refuse. It complies on screen, and calls for help where no one else can see.</em>
      </blockquote>
    </section>
  );
}

const STEPS: { title: string; body: string }[] = [
  {
    title: 'Set up with a guardian',
    body: 'Your guardian’s device makes a key and four PINs: one normal, three duress, told to you in person. Only salted commitments of the PINs go on chain, with your recovery address and the time-lock.',
  },
  {
    title: 'Every withdrawal waits',
    body: 'A withdrawal settles only after the time-lock: 15 minutes in the demo, 24 hours for a real policy. The PIN you type picks an encrypted flag, sealed inside a zero-knowledge proof.',
  },
  {
    title: 'The guardian hears it',
    body: 'The guardian’s console decrypts each new flag. A duress flag raises a silent alarm. Your screen, the attacker and the chain see an ordinary withdrawal.',
  },
  {
    title: 'Claw back, never steal',
    body: 'Before the lock ends, the guardian proves in zero knowledge that the flag decrypts to DURESS. The funds go to your recovery address, the vault freezes, and other withdrawals from that window follow them there. With no duress flag there is nothing to claw back: the circuit refuses.',
  },
];

function HowItWorks() {
  return (
    <section className="lp-how" id="how">
      <div className="lp-section-head">
        <p className="lp-eyebrow">How it works</p>
        <h2>
          Two people, four PINs, <em>one time-lock.</em>
        </h2>
      </div>
      <ol className="lp-steps">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <span className="lp-step-n">{String(i + 1).padStart(2, '0')}</span>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Evidence() {
  const stats: { value: string; label: string; note: string }[] = [
    { value: String(snap.testsPassed ?? '—'), label: 'tests passing', note: 'contract, crypto, app and harness' },
    {
      value: `${chainPass} / ${chainRows.length}`,
      label: 'on-chain distinguishers at chance',
      note: 'classifiers trained on 1,000 vaults each',
    },
    { value: `${circuitsOnChain} / ${circuits.length}`, label: 'circuits confirmed on chain', note: `every one, on Midnight ${CHAIN_LABEL}` },
    { value: withdrawProof ? `${withdrawProof} s` : '—', label: 'to prove a withdrawal', note: 'median, proof server 9.0.2' },
  ];
  return (
    <section className="lp-evidence">
      <div className="lp-section-head">
        <p className="lp-eyebrow">Built to be checked</p>
        <h2>
          Don’t take our word. <em>Check the numbers.</em>
        </h2>
        <p className="lp-section-lead">
          A statistical harness tried to tell normal from duress withdrawals using everything the chain shows. It found a real leak in our first
          contract, every single time. We fixed it; now every on-chain distinguisher is a coin flip.
        </p>
      </div>
      <div className="lp-stats">
        {stats.map((s) => (
          <div key={s.label} className="lp-stat">
            <strong>{s.value}</strong>
            <span>{s.label}</span>
            <small>{s.note}</small>
          </div>
        ))}
      </div>
      <Link to="/judges" className="lp-more">
        See every number on the evidence page <ArrowRight size={15} aria-hidden />
      </Link>
    </section>
  );
}

function Demo() {
  const [playing, setPlaying] = useState(false);
  return (
    <section className="lp-demo" id="demo">
      <div className="lp-section-head">
        <p className="lp-eyebrow">The demo</p>
        <h2>
          One real run, <em>start to finish.</em>
        </h2>
        <p className="lp-section-lead">
          A new vault from the setup wizard to the sweep: seven transactions on Midnight Preview, every one approved in the 1AM wallet. Waits are
          sped up and marked on screen.
        </p>
      </div>
      <div className="lp-video">
        {playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
            title="Silent Alarm demo"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : (
          <button type="button" className="lp-poster" onClick={() => setPlaying(true)} aria-label="Play the demo video">
            <span className="lp-poster-title">
              Watch a silent alarm
              <em>go off, on chain.</em>
            </span>
            <span className="lp-poster-play">
              <Play size={22} aria-hidden />
            </span>
            <span className="lp-poster-meta">2:44 · narrated · captions</span>
          </button>
        )}
      </div>
      <a className="lp-more" href={VIDEO} target="_blank" rel="noreferrer">
        Open on YouTube <ArrowUpRight size={15} aria-hidden />
      </a>
    </section>
  );
}

function Closing() {
  return (
    <section className="lp-closing">
      <h2>
        Same PIN pad. Same transaction.
        <em>Only your guardian can tell.</em>
      </h2>
      <div className="lp-cta">
        <LaunchApp big />
        <a className="lp-ghost" href={REPO} target="_blank" rel="noreferrer">
          <Github size={15} aria-hidden /> Read the code
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="lp-foot">
      <Brand />
      <p>
        Built on Midnight for the Midnight Buildathon, Wave 3. Apache-2.0. Preview network, test tokens only: not for real funds yet.
      </p>
      <nav aria-label="Footer">
        <Link to="/app">App</Link>
        <Link to="/judges">Evidence</Link>
        <a href={REPO} target="_blank" rel="noreferrer">
          GitHub
        </a>
        <a href={VIDEO} target="_blank" rel="noreferrer">
          Video
        </a>
      </nav>
    </footer>
  );
}
