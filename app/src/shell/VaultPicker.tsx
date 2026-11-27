// The vault picker in the top bar: every loaded vault (a red dot where this browser
// guards it and an alarm is open), + New vault, and Open by address.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { navigate } from '../router';
import { selectVault, selectedVault, toast, useStore, vaultsOf } from '../store';
import { errorMessage } from '../lib/format';
import { openByAddress } from './actions';

export function VaultPicker({ alarmVaults }: { alarmVaults: string[] }) {
  const s = useStore();
  const list = vaultsOf(s);
  const cur = selectedVault(s);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const alarmElsewhere = alarmVaults.some((id) => id !== cur?.id);
  return (
    <div className="app-picker" ref={wrap}>
      <button type="button" className="app-picker-btn" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
        <span className="app-picker-label">Vault</span>
        <span className="app-picker-name">{cur ? cur.name : 'No vault'}</span>
        {alarmElsewhere && <span className="app-dot" aria-label="Open alarm on another vault" />}
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="app-picker-menu">
          {list.length > 0 && (
            <ul className="app-picker-list">
              {list.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    className="app-picker-item"
                    aria-current={v.id === cur?.id}
                    onClick={() => {
                      selectVault(v.id);
                      setOpen(false);
                    }}
                  >
                    <span className="app-picker-check">{v.id === cur?.id && <Check size={14} />}</span>
                    <span className="app-picker-item-name">{v.name}</span>
                    {alarmVaults.includes(v.id) && <span className="app-dot" aria-label="Open alarm" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="app-picker-item app-picker-new"
            onClick={() => {
              setOpen(false);
              navigate('/app/new');
            }}
          >
            <span className="app-picker-check">
              <Plus size={14} />
            </span>
            New vault
          </button>
          <div className="app-picker-open">
            <OpenByAddress onOpened={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

/** A small form: paste a vault's contract address and open it. */
export function OpenByAddress({ onOpened }: { onOpened?: () => void }) {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="app-inline-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await openByAddress(address);
          setAddress('');
          onOpened?.();
        } catch (x) {
          toast('fail', 'Could not open vault', errorMessage(x));
        } finally {
          setBusy(false);
        }
      }}
    >
      <input className="app-input" placeholder="Vault contract address" value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Vault contract address" />
      <button type="submit" className="app-btn" disabled={!address.trim() || busy}>
        {busy ? 'Opening…' : 'Open by address'}
      </button>
    </form>
  );
}
