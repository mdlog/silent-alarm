// Shared visual pieces: the header, page titles, buttons, badges.
import { ArrowDownRight, ArrowRight, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from '../router';
import { CHAIN_LABEL } from '../vault/wallet';
import { WalletButton } from './WalletMenu';

export function Brand({ inverse = false }: { inverse?: boolean }) {
  return (
    <Link to="/" className={`brand ${inverse ? 'inverse' : ''}`}>
      <span className="brand-mark" aria-hidden>
        <span />
        <span />
        <span />
      </span>
      <span className="brand-word">
        silent<span>alarm</span>
      </span>
    </Link>
  );
}

const NAV: [string, string][] = [
  ['/owner', 'Owner'],
  ['/guardian', 'Guardian'],
  ['/guardian/setup', 'Setup'],
  ['/judges', 'Evidence'],
];

export function Header({ path, dark = false }: { path: string; dark?: boolean }) {
  return (
    <header className={`site-header ${dark ? 'header-dark' : ''}`}>
      <Brand inverse={dark} />
      <nav className="top-nav" aria-label="Main navigation">
        {NAV.map(([to, label]) => (
          <Link key={to} to={to} className={path === to ? 'active' : ''} current={path === to}>
            {label}
          </Link>
        ))}
      </nav>
      <div className="header-right">
        <span className="network-switch" title="Every call goes on chain through 1AM">
          <span>Network</span>
          <strong>Midnight {CHAIN_LABEL}</strong>
        </span>
        <Link to="/owner/setup" className="header-cta">
          Set up a vault <ArrowRight size={14} />
        </Link>
        <WalletButton />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <span>SILENT ALARM · MIDNIGHT BUILDATHON WAVE 3</span>
      <span>VAULT.COMPACT · COMPACTC 0.36.1 · MIDNIGHT.JS 5.0.1 · {CHAIN_LABEL.toUpperCase()}</span>
      <span className="footer-status" />
      <Link to="/judges">
        Evidence <ArrowRight size={13} />
      </Link>
    </footer>
  );
}

export function Button({
  children,
  onClick,
  variant = 'primary',
  className = '',
  type = 'button',
  disabled = false,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'text' | 'danger';
  className?: string;
  type?: 'button' | 'submit';
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button type={type} disabled={disabled} onClick={onClick} title={title} className={`button button-${variant} ${className}`}>
      {children}
    </button>
  );
}

export function Eyebrow({ children, inverse = false }: { children: ReactNode; inverse?: boolean }) {
  return (
    <div className={`eyebrow ${inverse ? 'eyebrow-inverse' : ''}`}>
      <span className="eyebrow-dot" />
      {children}
    </div>
  );
}

export function ArrowLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="arrow-link">
      {children}
      <ArrowDownRight size={16} />
    </Link>
  );
}

export function Badge({ children, kind = 'neutral' }: { children: ReactNode; kind?: string }) {
  return <span className={`badge badge-${kind}`}>{children}</span>;
}

export function PageTitle({
  kicker,
  title,
  description,
  inverse = false,
  action,
}: {
  kicker: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  inverse?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className={`page-title ${inverse ? 'page-title-inverse' : ''}`}>
      <div>
        <Eyebrow inverse={inverse}>{kicker}</Eyebrow>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="page-title-action">{action}</div>}
    </div>
  );
}

/** Illustration only (landing page): what the owner's phone looks like mid-withdrawal. */
export function MiniPhone() {
  return (
    <div className="mini-phone" aria-hidden>
      <div className="phone-speaker" />
      <div className="phone-micro">
        SILENT ALARM <span>● ARMED</span>
      </div>
      <div className="phone-balance-label">AVAILABLE BALANCE</div>
      <div className="phone-balance">
        4,500 <small>NIGHT</small>
      </div>
      <div className="phone-send-preview">
        <div className="send-symbol">↓</div>
        <div>
          <strong>Withdrawal sent</strong>
          <small>To 4242…4242</small>
        </div>
        <span className="send-state">Queued</span>
      </div>
      <div className="phone-timer">
        <div className="timer-head">
          <span>TIME LOCK</span>
          <span>15 min</span>
        </div>
        <div className="timer-track">
          <i />
        </div>
        <div className="timer-foot">
          <span>Requested just now</span>
          <span>500 NIGHT</span>
        </div>
      </div>
      <div className="phone-tabbar">
        <span>
          ◌<small>Home</small>
        </span>
        <span>
          ↗<small>Activity</small>
        </span>
        <span>
          ⌑<small>Settings</small>
        </span>
      </div>
    </div>
  );
}

export function TrustStamp() {
  return (
    <span className="trust-stamp">
      <ShieldCheck size={14} /> Built for ordinary days
    </span>
  );
}
