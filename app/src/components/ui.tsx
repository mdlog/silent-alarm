// Shared visual pieces: the brand, page titles, buttons, badges.
import type { ReactNode } from 'react';
import { Link } from '../router';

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
