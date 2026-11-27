// Shared bits: toasts, the vault picker, the on-chain gate.
import { useState } from 'react';
import { KeyRound, Wallet, X } from 'lucide-react';
import { dismissToast, selectVault, selectedVault, setChain, toast, useStore, vaultsOf } from '../store';
import { errorMessage } from '../lib/format';
import { CHAIN_LABEL, DEFAULT_NETWORK, ONE_AM } from '../vault/wallet';
import { connect1AM, openWalletMenu, use1AM } from './WalletMenu';

export function Toasts() {
  const s = useStore();
  return (
    <div className="toasts" aria-live="polite">
      {s.toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'fail' || t.kind === 'alarm' ? 'alert' : 'status'}>
          <div>
            <b>{t.title}</b>
            {t.body && <span>{t.body}</span>}
          </div>
          <button aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function VaultTabs() {
  const s = useStore();
  const list = vaultsOf(s);
  const cur = selectedVault(s);
  if (list.length < 2) return null;
  return (
    <div className="vault-tabs" role="group" aria-label="Vault">
      {list.map((v) => (
        <button key={v.id} aria-pressed={v.id === cur?.id} className={v.id === cur?.id ? 'selected' : ''} onClick={() => selectVault(v.id)}>
          {v.name}
        </button>
      ))}
    </div>
  );
}

/**
 * On chain: the page behind it needs 1AM connected and the vault key store unlocked.
 * Both happen in the header wallet menu; this card points there and can start it.
 */
export function ChainGate({ children }: { children: React.ReactNode }) {
  const s = useStore();
  const one = use1AM();
  const [joinAddr, setJoinAddr] = useState('');

  if (s.wallet && s.chainCtx) {
    return (
      <>
        <div className="gate-bar">
          <div className="gate-bar-id">
            <span className="section-label">OPEN A VAULT · {CHAIN_LABEL.toUpperCase()}</span>
            <small>This account's vaults load when you unlock. Paste another vault's contract address to open it.</small>
          </div>
          <input
            className="gate-input"
            placeholder="Vault contract address"
            value={joinAddr}
            onChange={(e) => setJoinAddr(e.target.value)}
          />
          <button
            className="button button-secondary"
            disabled={!joinAddr.trim()}
            onClick={async () => {
              try {
                const chain = await import('../vault/chain');
                const ctx = s.chainCtx as import('../vault/chain').ChainContext;
                const address = joinAddr.trim();
                const known = chain.savedVaults(ctx.session).find((v) => v.address === address);
                if (!known?.roles.includes('guardian') && chain.stashedGuardianKey() !== null)
                  await chain.joinAsGuardian(ctx, address, known?.name ?? 'Guarded vault');
                const saved = chain.savedVaults(ctx.session).find((v) => v.address === address) ?? {
                  address,
                  name: 'Vault (read-only)',
                  roles: [],
                };
                const v = await chain.openVault(ctx, saved);
                setChain(s.wallet, s.chainCtx, [...s.chain.filter((x) => x.id !== v.id), v]);
                selectVault(v.id);
                setJoinAddr('');
              } catch (e) {
                toast('fail', 'Could not open vault', errorMessage(e));
              }
            }}
          >
            Open
          </button>
        </div>
        {children}
      </>
    );
  }

  const ui = s.walletUi;
  const locked = !!s.wallet;
  if (locked && ui.step === 'opening')
    return (
      <div className="gate-card" role="status">
        <div className="gate-card-head">
          <span className="gate-icon">
            <KeyRound size={18} />
          </span>
          <div>
            <span className="section-label">MIDNIGHT {CHAIN_LABEL.toUpperCase()}</span>
            <h3>Loading this account's vaults…</h3>
          </div>
        </div>
        <div className="gate-card-body">
          <p>Opening the key store and reading each vault from the indexer.</p>
        </div>
      </div>
    );
  return (
    <div className="gate-card">
      <div className="gate-card-head">
        <span className="gate-icon">{locked ? <KeyRound size={18} /> : <Wallet size={18} />}</span>
        <div>
          <span className="section-label">MIDNIGHT {CHAIN_LABEL.toUpperCase()} · REAL PROOFS, ON CHAIN</span>
          <h3>{locked ? 'Unlock your vault keys' : 'Connect your 1AM wallet'}</h3>
        </div>
      </div>
      <div className="gate-card-body">
        <p>
          {locked
            ? `${s.wallet!.name} is connected. Enter your key-store passphrase in the wallet menu at the top right to load this account's vaults.`
            : 'Each call is balanced, signed and paid with DUST through 1AM. Connect from the Connect wallet button at the top right, or here.'}
        </p>
        {!locked && one === null ? (
          <p className="gate-hint">
            1AM is not installed in this browser.{' '}
            <a href={ONE_AM.install} target="_blank" rel="noreferrer">
              Install 1AM
            </a>
            , switch it to {DEFAULT_NETWORK}, then reload.
          </p>
        ) : (
          <div className="gate-actions">
            <button
              type="button"
              className="button button-primary"
              disabled={!locked && (one === undefined || ui.step === 'connecting')}
              onClick={() => {
                if (locked) openWalletMenu();
                else {
                  connect1AM();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
            >
              {locked ? (
                <>
                  <KeyRound size={14} /> Enter passphrase
                </>
              ) : ui.step === 'connecting' ? (
                'Waiting for 1AM…'
              ) : (
                <>
                  <Wallet size={14} /> Connect 1AM
                </>
              )}
            </button>
          </div>
        )}
        {ui.error && !ui.open && (
          <p className="owner-error" role="alert">
            {ui.error}
          </p>
        )}
      </div>
    </div>
  );
}
