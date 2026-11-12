import { useEffect, useState } from 'react';
import { api, inr } from '../api.js';
import { useWallet } from '../hooks.js';
import { useTestMode } from '../testmode.jsx';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Brand } from './ui.jsx';

const I = {
  dash: <svg viewBox="0 0 24 24"><path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"/></svg>,
  pan: <svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM8 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm4 8H4v-.6C4 14 6.7 13 8 13s4 1 4 2.4V16zm8-1h-6v-2h6v2zm0-4h-6V9h6v2z"/></svg>,
  aadhaar: <svg viewBox="0 0 24 24"><path d="M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5l-9-4zm-1.5 15.5-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7z"/></svg>,
  history: <svg viewBox="0 0 24 24"><path d="M13 3a9 9 0 0 0-9 9H1l3.9 3.9L9 12H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8H12z"/></svg>,
  users: <svg viewBox="0 0 24 24"><path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0h-1.1c1.3.9 2.1 2.1 2.1 3.5V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z"/></svg>,
  key: <svg viewBox="0 0 24 24"><path d="M12.6 10A6 6 0 1 0 7 18a6 6 0 0 0 5.6-4H17v4h4v-4h2v-4H12.6zM7 14a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"/></svg>,
  book: <svg viewBox="0 0 24 24"><path d="M18 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM9 4h2v5l-1-.8L9 9V4zm9 16H6V4h1v9l3-2.3 3 2.3V4h5v16z"/></svg>,
  wallet: <svg viewBox="0 0 24 24"><path d="M21 7h-1V5a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zM5 5h13v2H5a1 1 0 0 1 0-2zm15 14H5a1 1 0 0 1-1-1V8.8c.3.1.6.2 1 .2h15v3h-4a2 2 0 0 0 0 4h4v3zm0-5h-4v-0h4v0z"/></svg>,
  invoice: <svg viewBox="0 0 24 24"><path d="M19 3H5a2 2 0 0 0-2 2v16l3-2 3 2 3-2 3 2 3-2 3 2V5a2 2 0 0 0-2-2zm-3 12H8v-2h8v2zm0-4H8V9h8v2z"/></svg>,
  out: <svg viewBox="0 0 24 24"><path d="M10 17l1.4-1.4L8.8 13H20v-2H8.8l2.6-2.6L10 7l-5 5 5 5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4V5z"/></svg>,
};

const CLIENT_NAV = [
  { label: 'Verification APIs', links: [
    { to: '/', label: 'Dashboard', icon: I.dash, end: true },
    { to: '/pan', label: 'PAN Verification', icon: I.pan },
    { to: '/aadhaar', label: 'Aadhaar (DigiLocker)', icon: I.aadhaar, end: true },
    { to: '/aadhaar-pan', label: 'Aadhaar → PAN check', icon: I.pan },
    { to: '/history', label: 'History', icon: I.history },
    { to: '/wallet', label: 'Wallet', icon: I.wallet },
    { to: '/invoices', label: 'Invoices', icon: I.invoice },
  ] },
  { label: 'Developers', links: [
    { to: '/keys', label: 'API Keys', icon: I.key },
    { to: '/docs', label: 'Integration guide', icon: I.book },
  ] },
];
const SUPER_NAV = [{ label: 'Administration', links: [
  { to: '/users', label: 'Client accounts', icon: I.users },
  { to: '/admin-keys', label: 'API keys', icon: I.key },
  { to: '/wallet-requests', label: 'Wallet requests', icon: I.wallet, badge: 'walletRequests' },
  { to: '/admin-invoices', label: 'Invoices', icon: I.invoice },
] }];

/** Super admin: number of pending wallet top-up requests, refreshed every 30 s and after a review. */
function usePendingRequests(enabled) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const load = () => api('/admin/wallet-requests/count').then((r) => setN(r.pending)).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30000);
    window.addEventListener('walletreq:changed', load);
    window.addEventListener('focus', load);
    return () => { clearInterval(t); window.removeEventListener('walletreq:changed', load); window.removeEventListener('focus', load); };
  }, [enabled]);
  return n;
}

export default function Layout() {
  const { logout, user, isSuper } = useAuth();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null);
  const wallet = useWallet(!isSuper);
  const pendingRequests = usePendingRequests(isSuper);
  const badges = { walletRequests: pendingRequests };
  const { testMode, ready: modeReady } = useTestMode();
  useEffect(() => { api('/health').then((h) => setMode(h.mode)).catch(() => {}); }, []);
  const loc = useLocation();
  const sections = isSuper ? SUPER_NAV : CLIENT_NAV;
  const links = sections.flatMap((s) => s.links);
  const current = links.find((l) => (l.end ? loc.pathname === l.to : loc.pathname.startsWith(l.to)))?.label || '';
  const display = user?.name || user?.username || '';

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand"><Brand /></div>
        <nav>
          {sections.map((sec) => (
            <div key={sec.label} className="nav-section">
              <div className="nav-label">{sec.label}</div>
              {sec.links.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} onClick={() => setOpen(false)}>
                  <span className="ico" aria-hidden>{l.icon}</span>{l.label}
                  {l.badge && badges[l.badge] > 0 && <span className="nav-badge" aria-label={`${badges[l.badge]} pending`}>{badges[l.badge]}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="me">
          <div className="avatar" aria-hidden>{display.slice(0, 1).toUpperCase()}</div>
          <div className="me-text">
            <div className="me-name">{display}</div>
            <div className="me-role">{isSuper ? 'Super admin' : 'Client'}</div>
          </div>
          <button className="icon-btn" title="Log out" aria-label="Log out" onClick={logout}>{I.out}</button>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu" aria-label="Open menu" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24"><path d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z"/></svg>
          </button>
          <div className="crumb"><span className="muted">API Portal</span><span className="sep">/</span>{current}</div>
          {!isSuper && modeReady && (
            <span className={`mode-badge ${testMode ? 'test' : 'live'}`} title={testMode ? 'Sample data, nothing is charged. Request a wallet top-up to go live.' : 'Real checks, charged to your wallet'}>
              ● {testMode ? 'Test mode' : 'Live mode'}
            </span>
          )}
          {wallet && (
            <Link to="/wallet" className={`wallet-pill ${wallet.balance < Math.max(wallet.prices.PAN, wallet.prices.AADHAAR) ? 'low' : ''}`} title="Wallet balance">
              <span className="ico" aria-hidden>{I.wallet}</span>{inr(wallet.balance)}
            </Link>
          )}
          {isSuper && pendingRequests > 0 && (
            <Link to="/wallet-requests" className="req-pill" title="Wallet top-up requests waiting for review">
              <span className="ico" aria-hidden>{I.wallet}</span>{pendingRequests} wallet request{pendingRequests > 1 ? 's' : ''}
            </Link>
          )}
          {isSuper && mode && <div className={`env-pill ${mode}`} title="Verification provider key mode">● {mode === 'live' ? 'Live' : 'Test'}</div>}
        </header>
        {!isSuper && testMode && (
          <div className="test-banner" role="status">
            <strong>Your account is in Test mode.</strong> PAN and Aadhaar checks return sample data. Nothing is charged and no real records are checked. To go live, <Link to="/wallet">request a wallet top-up</Link> or contact your administrator.
          </div>
        )}
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
