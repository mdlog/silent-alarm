// Small pieces every dashboard section uses.
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Check, Copy, Download, Plus } from 'lucide-react';
import { navigate } from '../router';
import { OpenByAddress } from '../shell/VaultPicker';
import { toast } from '../store';
import type { VaultClient, VaultView } from '../vault/types';

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="app-page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  );
}

/** Copies text and says so on the button for a moment. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="app-btn"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast('fail', 'Could not copy', 'Select the text and copy it by hand.');
        }
      }}
    >
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </button>
  );
}

/** The vault's view, or null while it is still loading from the indexer. */
export function viewOf(vault: VaultClient): VaultView | null {
  try {
    return vault.view();
  } catch {
    return null;
  }
}

export function Loading() {
  return (
    <div className="app-card" role="status">
      <p className="app-muted">Loading vault…</p>
    </div>
  );
}

/** For a section that needs a vault when none is selected. */
export function NoVault() {
  return (
    <div className="app-card app-empty">
      <h2 className="app-card-title">No vault yet</h2>
      <p className="app-muted">Create a vault, or open one by its contract address (a guardian opens the vault the owner deployed).</p>
      <div className="app-actions">
        <button type="button" className="app-btn app-btn-primary" onClick={() => navigate('/app/new')}>
          <Plus size={15} /> Create a vault
        </button>
      </div>
      <OpenByAddress />
    </div>
  );
}

/** The owner slot bundle (no secrets): read-only text, Copy, and Download as a file. */
export function BundleBox({ text }: { text: string }) {
  const href = useMemo(() => URL.createObjectURL(new Blob([text], { type: 'application/json' })), [text]);
  return (
    <div className="app-bundle">
      <textarea className="app-bundle-text" readOnly value={text} aria-label="Owner slot bundle" />
      <div className="app-actions">
        <CopyButton text={text} label="Copy bundle" />
        <a className="app-btn" download="silent-alarm-owner-bundle.json" href={href}>
          <Download size={14} /> Download
        </a>
      </div>
    </div>
  );
}
