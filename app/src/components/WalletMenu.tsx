// The header wallet: a Connect wallet button for 1AM, then the connected account
// (address, DUST, key store) at the top right. The dashboard's gate card sends the
// user here too, so connect and unlock happen in one place.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, KeyRound, LogOut, RefreshCw, Wallet } from 'lucide-react';
import type { ConnectedAPI } from '@midnightntwrk/dapp-connector-api';
import { dustPercent, errorMessage } from '../lib/format';
import { bump, getState, setChain, setWalletUi, toast, useStore, walletDropped } from '../store';
import type { ChainContext } from '../vault/chain';
import { proofServerUrl } from '../vault/prover';
import type { VaultClient } from '../vault/types';
import { CHAIN_LABEL, DEFAULT_NETWORK, ONE_AM, type WalletChoice, connectHint, find1AM, isDisconnected, openSession, refreshDust } from '../vault/wallet';

/** 1AM's connector: undefined while still looking (extensions inject after the page starts), then found or null. */
export function use1AM(): WalletChoice | null | undefined {
  const [found, setFound] = useState<WalletChoice | null | undefined>(() => find1AM() ?? undefined);
  useEffect(() => {
    if (found !== undefined) return;
    let tries = 0;
    const t = setInterval(() => {
      const w = find1AM();
      if (w || ++tries >= 10) {
        clearInterval(t);
        setFound(w);
      }
    }, 300);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return found;
}

/** `d948mq…s4882`: the data part of a bech32m address, shortened. */
export function shortAddr(a: string): string {
  const sep = a.lastIndexOf('1');
  return sep > 0 && a.length > sep + 14 ? `${a.slice(sep + 1, sep + 7)}…${a.slice(-5)}` : a;
}

let attempt = 0; // a cancelled or superseded connect or unlock is ignored when it settles

function connectError(e: unknown): string {
  const m = errorMessage(e);
  if (!isDisconnected(e)) {
    const hint = connectHint(m);
    return hint ? `${m} ${hint}` : m;
  }
  return (
    `1AM refused the connection: ${m} Its active account or network changed while it was asking, ` +
    'often because two 1AM windows (popup and side panel) are open on different accounts. ' +
    `Close every 1AM window, open one, select the funded account on ${DEFAULT_NETWORK}, then connect again.`
  );
}

/**
 * Starts connecting 1AM and opens the wallet menu to follow it. Call it straight from a
 * click handler: `connect()` must run before any await or 1AM's approval window is blocked.
 */
export function connect1AM() {
  const w = find1AM();
  if (!w) {
    setWalletUi({ open: true, step: 'idle', error: null });
    return;
  }
  const mine = ++attempt;
  let pending: Promise<ConnectedAPI>;
  try {
    pending = w.api.connect(DEFAULT_NETWORK);
  } catch (e) {
    setWalletUi({ open: true, step: 'idle', error: connectError(e) });
    return;
  }
  setWalletUi({ open: true, step: 'connecting', error: null });
  openSession(w, pending, DEFAULT_NETWORK).then(
    (session) => {
      if (attempt !== mine) return;
      setChain(session, null);
      setWalletUi({ open: true, step: 'idle', error: null }); // next: the passphrase
    },
    (e) => {
      if (attempt !== mine) return;
      console.error('[silent-alarm] connect failed', e);
      setWalletUi({ open: true, step: 'idle', error: connectError(e) });
    },
  );
}

/** Opens the wallet menu (for the passphrase) from anywhere on the page. */
export function openWalletMenu() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
  setWalletUi({ open: true });
}

function cancelConnect() {
  attempt += 1;
  setWalletUi({ step: 'idle', error: null });
}

function disconnect() {
  attempt += 1;
  setChain(null, null, []);
  setWalletUi({ open: false, step: 'idle', error: null });
  toast('info', '1AM disconnected', 'Your vault keys stay encrypted in this browser.');
}

/** `again` is the second typing, asked for only when this account has no key store in this browser yet. */
async function unlockKeys(pass: string, again?: string) {
  const mine = ++attempt;
  setWalletUi({ step: 'opening', error: null });
  try {
    const chain = await import('../vault/chain');
    const wallet = getState().wallet!;
    chain.checkPassphrase(pass);
    // Settles the passphrase before any vault key is written or read with it.
    const step = await chain.unlockKeyStore(wallet.unshieldedAddress, pass, again);
    if (attempt !== mine) return;
    if (step === 'confirm') {
      setWalletUi({ step: 'confirm', error: null });
      return;
    }
    const ctx = await chain.openChain(wallet, pass);
    const vaults: VaultClient[] = [];
    for (const saved of chain.savedVaults(ctx.session)) {
      try {
        vaults.push(await chain.openVault(ctx, saved));
      } catch (x) {
        toast('fail', `Could not load ${saved.name}`, errorMessage(x));
      }
    }
    if (attempt !== mine) return;
    setChain(getState().wallet, ctx, vaults);
    setWalletUi({ open: false, step: 'idle', error: null });
    toast('ok', 'Vault keys unlocked', vaults.length ? `${vaults.length} vault${vaults.length > 1 ? 's' : ''} loaded for this account.` : 'No vaults on this account yet.');
  } catch (x) {
    if (attempt !== mine) return;
    console.error('[silent-alarm] unlock failed', x);
    if (!walletDropped(x)) setWalletUi({ step: again === undefined ? 'idle' : 'confirm', error: errorMessage(x) });
  }
}

function WalletIcon({ wallet, size = 18 }: { wallet: WalletChoice | null | undefined; size?: number }) {
  return wallet?.icon ? <img src={wallet.icon} alt="" width={size} height={size} /> : <Wallet size={size - 2} />;
}

function Dust() {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const dust = s.wallet?.dust ?? null;
  const pct = dust ? dustPercent(dust) : null;
  const refresh = async () => {
    setBusy(true);
    try {
      const w = getState().wallet;
      if (w) setChain(await refreshDust(w), getState().chainCtx, getState().chain);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wm-row">
      <div className="wm-row-head">
        <span className="section-label">DUST · PAYS EVERY CALL</span>
        <button type="button" className="wm-icon-btn" onClick={refresh} disabled={busy} aria-label="Refresh DUST">
          <RefreshCw size={12} className={busy ? 'wm-spin' : ''} />
        </button>
      </div>
      <div className={`wm-meter${dust && dust.balance === 0n ? ' wm-meter-empty' : ''}`}>
        <i style={{ width: `${pct ?? (dust && dust.balance > 0n ? 100 : 0)}%` }} />
      </div>
      <p className="wm-note">
        {dust === null
          ? '1AM did not report DUST.'
          : dust.balance === 0n
            ? 'Empty. Turn on DUST generation for this account in 1AM, then wait for it to fill.'
            : pct !== null
              ? `${pct}% of cap. It refills from the NIGHT this account holds.`
              : 'Available.'}
      </p>
    </div>
  );
}

/**
 * Where proofs are made. A withdrawal's proof has the PIN and the owner secret as inputs,
 * so whoever proves sees them: 1AM's server by default, or a proof server the user runs.
 */
function Prover() {
  const s = useStore();
  const ctx = s.chainCtx as ChainContext | null;
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(ctx?.proofServer ?? 'http://localhost:6300');
  const [err, setErr] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  if (!ctx) return null;
  const walletName = s.wallet?.name ?? 'the wallet';
  const apply = async (next: string | null) => {
    setWorking(true);
    setErr(null);
    try {
      await ctx.setProofServer(next === null ? null : proofServerUrl(next));
      setEditing(false);
      toast('ok', next === null ? `Proving with ${walletName}` : 'Proving on your proof server', next ?? undefined);
      bump();
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setWorking(false);
    }
  };
  return (
    <div className="wm-row">
      <div className="wm-row-head">
        <span className="section-label">PROOFS ARE MADE BY</span>
        <button type="button" className="wm-link" onClick={() => setEditing(!editing)}>
          {editing ? 'Cancel' : 'Change'}
        </button>
      </div>
      <p className="wm-note">
        {ctx.proofServer
          ? `Your proof server, ${ctx.proofServer}. The PIN and keys stay on your machine.`
          : `${walletName}'s server. It sees each proof's inputs, the PIN included. For real funds, run your own proof server.`}
      </p>
      {editing && (
        <div className="wm-prover">
          <input value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Proof server URL" spellCheck={false} />
          <button type="button" className="button button-secondary" disabled={working} onClick={() => void apply(url)}>
            {working ? 'Checking…' : 'Use this proof server'}
          </button>
          {ctx.proofServer && (
            <button type="button" className="wm-link" disabled={working} onClick={() => void apply(null)}>
              Prove with {walletName} instead
            </button>
          )}
          <p className="wm-note">Start one with: docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2</p>
        </div>
      )}
      {err && (
        <p className="wm-error" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/** The header's top-right wallet control. */
export function WalletButton() {
  const s = useStore();
  const one = use1AM();
  const ui = s.walletUi;
  const wrap = useRef<HTMLDivElement>(null);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [copied, setCopied] = useState(false);
  const wallet = s.wallet;
  const unlocked = !!wallet && !!s.chainCtx;

  useEffect(() => {
    if (!ui.open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setWalletUi({ open: false });
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWalletUi({ open: false });
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [ui.open]);

  useEffect(() => {
    setPass('');
    setAgain('');
  }, [wallet]);

  const copy = async () => {
    if (!wallet) return;
    await navigator.clipboard.writeText(wallet.unshieldedAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const toggle = () => setWalletUi({ open: !ui.open });

  const trigger = !wallet ? (
    <button
      type="button"
      className={`wallet-btn${ui.step === 'connecting' ? ' wallet-btn-wait' : ''}`}
      onClick={ui.step === 'connecting' || one === null ? toggle : connect1AM}
      disabled={one === undefined && ui.step !== 'connecting'}
      aria-expanded={ui.open}
    >
      <Wallet size={14} />
      {ui.step === 'connecting' ? 'Approve in 1AM…' : 'Connect wallet'}
    </button>
  ) : (
    <button type="button" className={`wallet-chip${unlocked ? '' : ' wallet-chip-locked'}`} onClick={toggle} aria-expanded={ui.open} aria-label="Wallet menu">
      <span className="wallet-chip-icon">
        <WalletIcon wallet={one} size={18} />
        <i />
      </span>
      <span className="wallet-chip-text">
        <small>
          {wallet.name} · {CHAIN_LABEL}
          {unlocked ? '' : ' · LOCKED'}
        </small>
        <code>{shortAddr(wallet.unshieldedAddress)}</code>
      </span>
      <ChevronDown size={13} />
    </button>
  );

  const account = wallet && (
    <div className="wm-account">
      <span className="wm-account-icon">
        <WalletIcon wallet={one} size={22} />
      </span>
      <div>
        <strong>
          {wallet.name} <span className="wm-badge">{CHAIN_LABEL}</span>
        </strong>
        <code>{wallet.unshieldedAddress}</code>
      </div>
      <button type="button" className="wm-icon-btn" onClick={copy} aria-label="Copy address">
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </div>
  );

  let body: React.ReactNode;
  if (!wallet) {
    if (ui.step === 'connecting') {
      body = (
        <>
          <h4>Approve in 1AM</h4>
          <p className="wm-note">
            1AM opened an approval window. It may sit behind this browser window, or show as a badge on the 1AM icon. Keep one 1AM window open and
            stay on the account you want to use.
          </p>
          <button type="button" className="wm-link" onClick={cancelConnect}>
            Cancel: 1AM did not answer
          </button>
        </>
      );
    } else if (one === null) {
      body = (
        <>
          <h4>1AM is not installed</h4>
          <p className="wm-note">
            Silent Alarm signs and pays every call through the 1AM wallet. Install it, switch it to {CHAIN_LABEL}, then reload this page.
          </p>
          <a className="button button-primary wm-wide" href={ONE_AM.install} target="_blank" rel="noreferrer">
            Install 1AM <ExternalLink size={13} />
          </a>
        </>
      );
    } else {
      body = (
        <>
          <h4>Connect 1AM</h4>
          <p className="wm-note">Each call is proved by 1AM and paid with DUST on Midnight {CHAIN_LABEL}.</p>
          <button type="button" className="button button-primary wm-wide" onClick={connect1AM} disabled={!one}>
            <Wallet size={14} /> Connect 1AM
          </button>
        </>
      );
    }
  } else if (!unlocked) {
    const confirming = ui.step === 'confirm';
    body = (
      <>
        {account}
        <form
          className="wm-unlock"
          onSubmit={(e) => {
            e.preventDefault();
            void unlockKeys(pass, confirming ? again : undefined);
          }}
        >
          <label>
            <span className="section-label">
              <KeyRound size={11} /> KEY-STORE PASSPHRASE
            </span>
            <input
              type="password"
              value={pass}
              onChange={(e) => {
                setPass(e.target.value);
                if (confirming) {
                  setAgain('');
                  setWalletUi({ step: 'idle', error: null });
                }
              }}
              autoFocus
              autoComplete="current-password"
            />
          </label>
          {confirming && (
            <label>
              <span className="section-label">TYPE IT AGAIN</span>
              <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoFocus autoComplete="off" />
            </label>
          )}
          <p className="wm-note">
            {confirming
              ? 'No vault keys for this account in this browser yet, so this passphrase becomes theirs. Type it again: it cannot be recovered or changed here.'
              : 'Vault keys live in this browser, encrypted with this passphrase. First time on this account? Choose one now: 16+ characters, 3 kinds of character. You will type it twice.'}
          </p>
          <button className="button button-primary wm-wide" disabled={ui.step === 'opening' || pass.length < 16 || (confirming && again.length < 16)}>
            {ui.step === 'opening' ? 'Unlocking…' : confirming ? 'Set passphrase and unlock' : 'Unlock vault keys'}
          </button>
        </form>
      </>
    );
  } else {
    const n = s.chain.length;
    body = (
      <>
        {account}
        <Dust />
        <div className="wm-row wm-row-inline">
          <span className="section-label">KEY STORE</span>
          <span className="wm-value">
            Unlocked · {n} vault{n === 1 ? '' : 's'}
          </span>
        </div>
        <Prover />
      </>
    );
  }

  return (
    <div className="wallet-wrap" ref={wrap}>
      {trigger}
      {ui.open && (
        <div className="wallet-menu" role="dialog" aria-label="Wallet">
          {body}
          {ui.error && (
            <p className="wm-error" role="alert">
              {ui.error}
            </p>
          )}
          {wallet && (
            <button type="button" className="wm-disconnect" onClick={disconnect} disabled={ui.step === 'opening'}>
              <LogOut size={13} /> Disconnect
            </button>
          )}
        </div>
      )}
    </div>
  );
}
