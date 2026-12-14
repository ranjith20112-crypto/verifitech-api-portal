import { usePayConfig } from './payOnline.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, inr } from '../api.js';
import { useTestMode } from '../testmode.jsx';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { Brand, ProductOf } from './ui.jsx';
import { useInstallPrompt, usePush, unsubscribeOnLogout, installHelp } from '../pwa.js';
import { playCoin, soundOn, setSoundOn } from '../sound.js';
import { useServiceStatus, serviceMessage } from '../serviceStatus.jsx';
import { usePendingCount } from './passwordRequests.jsx';

const I = {
  dash: <svg viewBox="0 0 24 24"><path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"/></svg>,
  pan: <svg viewBox="0 0 24 24"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM8 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm4 8H4v-.6C4 14 6.7 13 8 13s4 1 4 2.4V16zm8-1h-6v-2h6v2zm0-4h-6V9h6v2z"/></svg>,
  aadhaar: <svg viewBox="0 0 24 24"><path d="M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5l-9-4zm-1.5 15.5-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7z"/></svg>,
  cibil: <svg viewBox="0 0 24 24"><path d="M12 4a10 10 0 0 0-10 10c0 1.7.4 3.3 1.2 4.7l.3.3h17l.3-.3A10 10 0 0 0 12 4zm0 2a8 8 0 0 1 7.9 9.4l-1.7-.5.5-1.9-1.9-.5-.5 1.9-3.4-1A2 2 0 0 0 11 12.2L8.2 7.7A8 8 0 0 1 12 6zM5 13h2v2H4.1L4 14c0-.3 0-.7.1-1H5z"/></svg>,
  gst: <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 7V3.5L18.5 9H13zm-2.6 9.4-3.5-3.5 1.4-1.4 2.1 2.1 4.6-4.6 1.4 1.4-6 6z"/></svg>,
  bank: <svg viewBox="0 0 24 24"><path d="M12 2 2 7v2h20V7L12 2zM4 11v7h3v-7H4zm6.5 0v7h3v-7h-3zM17 11v7h3v-7h-3zM2 20v2h20v-2H2z"/></svg>,
  dl: <svg viewBox="0 0 24 24"><path d="M5 11l1.5-4.5h11L19 11H5zm12.5 5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm-11 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zM18.9 6A1.5 1.5 0 0 0 17.5 5h-11a1.5 1.5 0 0 0-1.4 1L3 12v8a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h12v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-8l-2.1-6z"/></svg>,
  voter: <svg viewBox="0 0 24 24"><path d="M18 13h-.7l-2 2h1.9L19 17H5l1.8-2h2l-2-2H6l-3 3v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4l-3-3zm-1-5.1-4.9 4.9-3.5-3.5 4.9-4.9 3.5 3.5zm-4.3-6.2L6.4 8a1 1 0 0 0 0 1.4l4.9 4.9a1 1 0 0 0 1.4 0l6.4-6.4a1 1 0 0 0 0-1.4l-4.9-4.9a1 1 0 0 0-1.5.1z"/></svg>,
  passport: <svg viewBox="0 0 24 24"><path d="M18 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm-6 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm4 13H8v-2h8v2zm-4-11.5c-.3.6-.5 1.4-.6 2.3h1.2c-.1-.9-.3-1.7-.6-2.3zm-1.6.4a3 3 0 0 0-1.3 1.9h1.2c.1-.7.2-1.3.1-1.9zm3.2 0c-.1.6 0 1.2.1 1.9h1.2a3 3 0 0 0-1.3-1.9z"/></svg>,
  sanctions: <svg viewBox="0 0 24 24"><path d="M12 1 3 5v6c0 5.5 3.8 10.7 9 12 1.1-.3 2.2-.7 3.2-1.3l-2.3-2.3A6 6 0 1 1 18 11c0 1.2-.4 2.4-1 3.3l2.4 2.4C20.5 15 21 13 21 11V5l-9-4zm0 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/></svg>,
  court: <svg viewBox="0 0 24 24"><path d="M12 2 2 7v2h20V7L12 2zM5 11v6h2v-6H5zm4 0v6h2v-6H9zm4 0v6h2v-6h-2zm4 0v6h2v-6h-2zM3 19v2h18v-2H3z"/></svg>,
  legal: <svg viewBox="0 0 24 24"><path d="M12 3c-.6 0-1 .4-1 1v1.1L6.6 6.5 4 12.5c0 1.9 1.6 3.5 3.5 3.5s3.5-1.6 3.5-3.5L8.6 7l2.4-.8V19H7v2h10v-2h-4V6.2l2.4.8L13 12.5c0 1.9 1.6 3.5 3.5 3.5S20 14.4 20 12.5l-2.6-6L13 5.1V4c0-.6-.4-1-1-1zM7.5 9.3 9.2 13H5.8l1.7-3.7zm9 0 1.7 3.7h-3.4l1.7-3.7z"/></svg>,
  history: <svg viewBox="0 0 24 24"><path d="M13 3a9 9 0 0 0-9 9H1l3.9 3.9L9 12H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8H12z"/></svg>,
  users: <svg viewBox="0 0 24 24"><path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0h-1.1c1.3.9 2.1 2.1 2.1 3.5V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z"/></svg>,
  key: <svg viewBox="0 0 24 24"><path d="M12.6 10A6 6 0 1 0 7 18a6 6 0 0 0 5.6-4H17v4h4v-4h2v-4H12.6zM7 14a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"/></svg>,
  book: <svg viewBox="0 0 24 24"><path d="M18 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM9 4h2v5l-1-.8L9 9V4zm9 16H6V4h1v9l3-2.3 3 2.3V4h5v16z"/></svg>,
  wallet: <svg viewBox="0 0 24 24"><path d="M21 7h-1V5a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h16a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zM5 5h13v2H5a1 1 0 0 1 0-2zm15 14H5a1 1 0 0 1-1-1V8.8c.3.1.6.2 1 .2h15v3h-4a2 2 0 0 0 0 4h4v3zm0-5h-4v-0h4v0z"/></svg>,
  invoice: <svg viewBox="0 0 24 24"><path d="M19 3H5a2 2 0 0 0-2 2v16l3-2 3 2 3-2 3 2 3-2 3 2V5a2 2 0 0 0-2-2zm-3 12H8v-2h8v2zm0-4H8V9h8v2z"/></svg>,
  vendor: <svg viewBox="0 0 24 24"><path d="M4 4h7v7H4V4zm9 0h7v7h-7V4zM4 13h7v7H4v-7zm12.5 0a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM6 6v3h3V6H6zm9 0v3h3V6h-3zM6 15v3h3v-3H6z"/></svg>,
  bell: <svg viewBox="0 0 24 24"><path d="M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11a6 6 0 0 0-5-5.9V4a1 1 0 1 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>,
  bellOff: <svg viewBox="0 0 24 24"><path d="M20 18.7 5.3 4 4 5.3l2.4 2.4A6 6 0 0 0 6 10v6l-2 2v1h13.7l2 2 1.3-1.3-1-1zM12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-7.2V10a6 6 0 0 0-5-5.9V3a1 1 0 1 0-2 0v1.1c-.6.1-1.2.4-1.7.7L18 14.8z"/></svg>,
  install: <svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"/></svg>,
  lock: <svg viewBox="0 0 24 24"><path d="M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0v2z"/></svg>,
  out: <svg viewBox="0 0 24 24"><path d="M10 17l1.4-1.4L8.8 13H20v-2H8.8l2.6-2.6L10 7l-5 5 5 5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4V5z"/></svg>,
  megaphone: <svg viewBox="0 0 24 24"><path d="M18 11v2h4v-2h-4zm-2 6.6c1 .7 2.2 1.6 3.2 2.4l1.2-1.6c-1-.8-2.2-1.6-3.2-2.4L16 17.6zM20.4 5.6 19.2 4c-1 .8-2.2 1.6-3.2 2.4L17.2 8c1-.8 2.2-1.6 3.2-2.4zM4 9a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h1v4h2v-4h1l5 3V6L8 9H4zm11.5 3c0-1.3-.6-2.5-1.5-3.4v6.8c.9-.9 1.5-2.1 1.5-3.4z"/></svg>,
};

const CLIENT_NAV = [
  { label: 'Verification APIs', links: [
    { to: '/', label: 'Dashboard', icon: I.dash, end: true },
    { to: '/pan', label: 'PAN Verification', icon: I.pan, product: 'PAN' },
    { to: '/aadhaar', label: 'Aadhaar (DigiLocker)', icon: I.aadhaar, end: true, product: 'AADHAAR' },
    { to: '/aadhaar-validation', label: 'Aadhaar Validation', icon: I.aadhaar, product: 'AADHAAR_VAL' },
    { to: '/aadhaar-pan', label: 'Aadhaar → PAN check', icon: I.pan, product: 'AADHAAR_PAN' },
    { to: '/sanctions', label: 'Sanctions: Name Screening', icon: I.sanctions, end: true, product: 'SANCTIONS' },
    { to: '/sanctions/bulk', label: 'Sanctions: Bulk Name Screening', icon: I.sanctions, product: 'SANCTIONS' },
    { to: '/sanctions/id', label: 'Sanctions: ID Screening', icon: I.sanctions, product: 'SANCTIONS' },
    { to: '/court-search', label: 'Court Case Search', icon: I.court, product: 'COURT_SEARCH' },
    { to: '/legal-check', label: 'Legal Check', icon: I.legal, product: 'LEGAL_CHECK' },
    { to: '/cibil', label: 'Cibil Credit Report', icon: I.cibil, product: 'CIBIL' },
    { to: '/gst', label: 'GST Verification', icon: I.gst, product: 'GST' },
    { to: '/bank', label: 'Bank Account Verification', icon: I.bank, product: 'BANK' },
    { to: '/dl', label: 'Driving License', icon: I.dl, product: 'DL' },
    { to: '/voter', label: "Voter's ID", icon: I.voter, product: 'VOTER' },
    { to: '/passport', label: 'Passport Verification', icon: I.passport, product: 'PASSPORT' },
    { to: '/history', label: 'History', icon: I.history },
    { to: '/statements', label: 'Usage statements', icon: I.invoice },
    { to: '/wallet', label: 'Wallet', icon: I.wallet, walletOnly: true },
  ] },
  { label: 'Developers', links: [
    { to: '/keys', label: 'API Keys', icon: I.key, subNeeds: 'canManageKeys' },
    { to: '/docs', label: 'Integration guide', icon: I.book },
  ] },
  { label: 'Account', links: [
    { to: '/sub-users', label: 'Sub users', icon: I.users, ownerSubUsers: true, badge: 'subPasswordRequests' },
  ] },
];
const SUPER_NAV = [{ label: 'Administration', links: [
  { to: '/dashboard', label: 'Dashboard', icon: I.dash },
  { to: '/users', label: 'Client accounts', icon: I.users },
  { to: '/history', label: 'Verifications', icon: I.history },
  { to: '/admin-keys', label: 'API keys', icon: I.key },
  { to: '/wallet-requests', label: 'Recharge requests', icon: I.wallet, badge: 'walletRequests' },
  { to: '/password-requests', label: 'Password requests', icon: I.lock, badge: 'passwordRequests' },
  { to: '/admin-invoices', label: 'Statements & invoices', icon: I.invoice },
  { to: '/vendors', label: 'API vendors', icon: I.vendor },
  { to: '/service-status', label: 'Service status', icon: I.megaphone, badge: 'issues' },
] }];

const SVC_TAG = { slow: 'Slow', down: 'Down', maintenance: 'Maint.' };

/** Announcement from the super admin. Clients can close it; it comes back when the message changes. */
function AnnouncementBanner({ a, preview }) {
  const key = `vt_announce_${a.updatedAt}_${a.message.length}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('vt_announce_closed') === key; } catch { return false; } });
  useEffect(() => { try { setHidden(localStorage.getItem('vt_announce_closed') === key); } catch { /* private mode */ } }, [key]);
  if (hidden) return null;
  const close = () => { try { localStorage.setItem('vt_announce_closed', key); } catch { /* private mode */ } setHidden(true); };
  const icon = { info: 'ℹ', warning: '⚠', maintenance: '🛠', resolved: '✓' }[a.level] || 'ℹ';
  return (
    <div className={`announce-banner ${a.level}`} role={a.level === 'warning' ? 'alert' : 'status'}>
      <span className="announce-icon" aria-hidden>{icon}</span>
      <div className="announce-text">
        {preview && <span className="announce-preview">Clients see:</span>}
        {a.title && <strong>{a.title}. </strong>}{a.message}
        {a.endsAt && <span className="announce-until"> (until {new Date(a.endsAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })})</span>}
      </div>
      {preview ? <Link to="/service-status" className="announce-edit">Edit</Link>
        : <button className="ghost sm announce-close" onClick={close} aria-label="Close announcement">✕</button>}
    </div>
  );
}

/** One-time hint for the admin to switch notifications on (dismissible, remembered on this device). */
function PushNudge({ onEnable, busy }) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('vt_push_nudge') === 'off'; } catch { return false; } });
  if (hidden) return null;
  const close = () => { try { localStorage.setItem('vt_push_nudge', 'off'); } catch { /* private mode */ } setHidden(true); };
  return (
    <div className="push-nudge" role="status">
      <span className="ico" aria-hidden>{I.bell}</span>
      <span>Get a notification on this device when a client requests a recharge or their wallet runs low, even when the portal is closed.</span>
      <button className="sm" onClick={onEnable} disabled={busy}>Turn on</button>
      <button className="ghost sm" onClick={close} aria-label="Dismiss">Not now</button>
    </div>
  );
}

/** Super admin: number of pending recharge requests, refreshed every 30 s and after a review. */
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
  const { logout: doLogout, user, isSuper, isSub } = useAuth();
  const logout = async () => { await unsubscribeOnLogout(); doLogout(); };
  const { canInstall, installed, install } = useInstallPrompt();
  const [help, setHelp] = useState(null);
  const [installing, setInstalling] = useState(false);
  const onInstall = async () => {
    setInstalling(true);
    const shown = await install(canInstall ? 0 : 3000); // one click: the browser's own Install prompt
    setInstalling(false);
    if (!shown) setHelp(installHelp()); // browser can't (Safari, Firefox) or won't yet: show the steps
  };
  const push = usePush(isSuper); // notifications are for the super admin
  const [pushErr, setPushErr] = useState('');
  const [bellOpen, setBellOpen] = useState(false);
  const [test, setTest] = useState(null); // { sending } | { devices, results } | { error }
  const sendTest = async () => {
    setTest({ sending: true });
    try { setTest(await api('/push/test', {})); } catch (e) { setTest({ error: e.message }); }
  };
  const togglePush = async () => { // turn on (then send a test) / turn off
    setPushErr('');
    try {
      if (push.on) { await push.disable(); setBellOpen(false); setTest(null); }
      else { await push.enable(); setBellOpen(true); await sendTest(); }
    } catch (e) { setPushErr(e.message); }
  };
  // Close the notifications panel on outside click or Esc
  const bellRef = useRef(null);
  const closeBell = useCallback(() => { setBellOpen(false); setTest(null); }, []);
  useEffect(() => {
    if (!bellOpen) return undefined;
    const onDown = (e) => { if (bellRef.current && !bellRef.current.contains(e.target)) closeBell(); };
    const onKey = (e) => { if (e.key === 'Escape') closeBell(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [bellOpen, closeBell]);
  const [coin, setCoin] = useState(soundOn);
  // A push arrived while the portal is open: coin sound + refresh the wallet-request badge
  useEffect(() => {
    if (!isSuper || !('serviceWorker' in navigator)) return undefined;
    const onMsg = (e) => {
      if (e.data?.type === 'vt-push') { playCoin(); window.dispatchEvent(new Event('walletreq:changed')); }
      if (e.data?.type === 'vt-notification-click') closeBell(); // clicked the system notification: hide the panel
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [isSuper, closeBell]);
  const os = /Windows/.test(navigator.userAgent) ? 'win' : /Mac/.test(navigator.userAgent) ? 'mac' : /Android|iPhone|iPad/.test(navigator.userAgent) ? 'mobile' : 'linux';
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null);
  const pendingRequests = usePendingRequests(isSuper);
  const status = useServiceStatus();
  // Forgot-password requests: client owners' go to the super admin, sub users' to their account owner
  const passwordRequests = usePendingCount('/admin/password-requests/count', isSuper);
  const subPasswordRequests = usePendingCount('/password-requests/count', !isSuper && !isSub);
  const badges = { walletRequests: pendingRequests, issues: Object.keys(status.services || {}).length, passwordRequests, subPasswordRequests };
  const { testMode, ready: modeReady, wallet } = useTestMode();
  const payCfg = usePayConfig(!isSuper);
  useEffect(() => { api('/health').then((h) => setMode(h.mode)).catch(() => {}); }, []);
  const loc = useLocation();
  // Verifications the super admin switched off are hidden from the menu.
  // The Wallet link shows when the super admin has switched on "Show wallet" for this client, or when
  // the client can add money online (Zoho Payments): then the page offers "Add money" even with the balance hidden
  const payOnline = !isSuper && !!payCfg?.canPay;
  // Sub users: pages the account owner didn't allow are hidden (the server refuses them too). Sub users page: owner only, when switched on
  const linkShown = (l) => (!l.walletOnly || wallet?.walletVisible || payOnline) && !(l.product && wallet?.disabledProducts?.includes(l.product))
    && !(l.subNeeds && (isSub || wallet?.sub) && !wallet?.sub?.[l.subNeeds]) && (!l.ownerSubUsers || !isSub); // owners always see Sub users (the page explains when the admin hasn't switched it on)
  const sections = isSuper ? SUPER_NAV : CLIENT_NAV.map((sec) => ({ ...sec, links: sec.links.filter(linkShown) })).filter((sec) => sec.links.length);
  const links = sections.flatMap((s) => s.links);
  const current = links.find((l) => (l.end ? loc.pathname === l.to : loc.pathname.startsWith(l.to)))?.label || '';
  const display = user?.name || user?.username || '';
  // Notice for the verification page the client is on, if the super admin marked it slow / down / maintenance
  const currentLink = links.find((l) => (l.end ? loc.pathname === l.to : loc.pathname.startsWith(l.to)));
  const currentIssue = !isSuper && currentLink?.product && status.services?.[currentLink.product];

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
                  {l.product && status.services?.[l.product] && <span className={`svc-tag ${status.services[l.product].status}`} title={serviceMessage(l.label, status.services[l.product])}>{SVC_TAG[status.services[l.product].status]}</span>}
                  {l.badge && badges[l.badge] > 0 && <span className="nav-badge" aria-label={`${badges[l.badge]} pending`}>{badges[l.badge]}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        {isSuper && !installed && (
          <button className="install-btn" onClick={onInstall} disabled={installing} title="Install the portal as an app on this device">
            <span className="ico" aria-hidden>{I.install}</span>{installing ? 'Preparing…' : 'Install app'}
          </button>
        )}
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      {help && (
        <div className="modal-scrim" onClick={() => setHelp(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ih-title" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="card-head"><h2 id="ih-title">Install as an app</h2><button className="ghost" aria-label="Close" onClick={() => setHelp(null)}>✕</button></div>
            <p className="muted small">Your browser ({help.browser}) doesn't show a one-click install here. Do this instead:</p>
            <ol className="flow">{help.steps.map((s) => <li key={s}>{s}</li>)}</ol>
            <p className="muted small">After installing, the portal opens in its own window with the Tech eVerify icon. If it's already installed, look for "Tech eVerify" in your apps.</p>
            <div className="form-actions"><button onClick={() => setHelp(null)}>OK</button></div>
          </div>
        </div>
      )}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu" aria-label="Open menu" onClick={() => setOpen(true)}>
            <svg viewBox="0 0 24 24"><path d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z"/></svg>
          </button>
          <div className="crumb"><span className="muted">API Portal</span><span className="sep">/</span>{current}</div>
          {!isSuper && modeReady && (
            <span className={`mode-badge ${testMode ? 'test' : 'live'}`} title={testMode ? 'Sample data, nothing is charged. Contact your administrator to go live.' : 'Real checks on official records'}>
              ● {testMode ? 'Test mode' : 'Live mode'}
            </span>
          )}
          {!isSuper && wallet?.walletVisible && wallet.balance != null && (
            <Link to="/wallet" className={`wallet-pill ${wallet.empty ? 'low' : ''}`} title="Wallet balance. Click to see transactions">
              <span className="ico" aria-hidden>{I.wallet}</span>{inr(wallet.balance)}
            </Link>
          )}
          {isSuper && pendingRequests > 0 && (
            <Link to="/wallet-requests" className="req-pill" title="Recharge requests waiting for you">
              <span className="ico" aria-hidden>{I.wallet}</span>{pendingRequests} recharge request{pendingRequests > 1 ? 's' : ''}
            </Link>
          )}
          {isSuper && push.supported && (
            <div className="bell-wrap" ref={bellRef}>
              <button className={`icon-btn bell ${push.on ? 'on' : ''}`} onClick={() => (push.on ? setBellOpen(!bellOpen) : togglePush())} disabled={push.busy}
                title={push.on ? 'Notifications are on for this device' : 'Get notified on this device when a client requests a recharge or runs low'}
                aria-label="Notifications" aria-expanded={bellOpen}>
                {push.on ? I.bell : I.bellOff}
              </button>
              {bellOpen && push.on && (
                <div className="bell-panel" role="dialog" aria-label="Notifications">
                  <div className="bell-head">
                    <div className="strong">Notifications are on for this device</div>
                    <button className="ghost sm bell-close" onClick={closeBell} aria-label="Close">✕</button>
                  </div>
                  <p className="muted small">You're alerted here when a client requests a recharge or their wallet runs low, even when the portal is closed.</p>
                  <div className="bell-actions">
                    <button className="sm" onClick={sendTest} disabled={test?.sending}>{test?.sending ? 'Sending…' : 'Send test notification'}</button>
                    <button className="secondary sm" onClick={togglePush} disabled={push.busy}>Turn off</button>
                  </div>
                  <div className="coin-row">
                    <label className={`test-toggle pay-toggle${coin ? ' on' : ''}`}>
                      <input type="checkbox" checked={coin} onChange={(e) => { setSoundOn(e.target.checked); setCoin(e.target.checked); if (e.target.checked) playCoin({ force: true }); }} />
                      <span className="switch" aria-hidden="true" />
                      Coin sound
                    </label>
                    <button className="ghost sm" onClick={() => playCoin({ force: true })}>▶ Test sound</button>
                  </div>
                  <p className="muted small" style={{ margin: '0 0 8px' }}>The coin sound plays while the portal is open. When it's closed, your computer's normal notification sound plays.</p>
                  {test && !test.sending && (
                    test.error ? <div className="alert err small">{test.error}</div>
                    : test.devices === 0 ? <div className="alert err small">This device isn't registered on the server. Click <strong>Turn off</strong>, then turn notifications on again.</div>
                    : test.results.some((r) => r.ok) ? (
                      <div className="small">
                        <div className="ok-text strong">✓ Sent to {test.results.filter((r) => r.ok).length} device{test.results.filter((r) => r.ok).length > 1 ? 's' : ''}.</div>
                        <p className="muted" style={{ margin: '6px 0' }}>Didn't see a popup within a few seconds? Your computer is hiding it:</p>
                        <ul className="bell-tips">
                          {os === 'win' && <><li>Windows Settings → System → Notifications: turn on <strong>Google Chrome</strong> (or Edge), and turn off <strong>Do not disturb / Focus</strong>.</li></>}
                          {os === 'mac' && <><li>System Settings → Notifications → <strong>Google Chrome</strong>: Allow notifications, style <strong>Banners</strong> or <strong>Alerts</strong>. Turn off <strong>Focus / Do Not Disturb</strong>.</li></>}
                          {os === 'linux' && <><li>Settings → Notifications: turn off <strong>Do Not Disturb</strong>, and make sure <strong>Google Chrome</strong> is allowed.</li></>}
                          {os === 'mobile' && <><li>Phone Settings → Notifications → your browser (or the installed Tech eVerify app): allow notifications.</li></>}
                          <li>Chrome: chrome://settings/content/notifications — this site must be under <strong>Allowed</strong>.</li>
                          <li>To get alerts with Chrome closed: chrome://settings/system → turn on <strong>Continue running background apps when Google Chrome is closed</strong>.</li>
                        </ul>
                      </div>
                    ) : (
                      <div className="alert err small">Not delivered: {test.results.map((r) => `${r.service}: ${r.status || ''} ${r.error || ''}`).join('; ')}{test.results.some((r) => r.removed) && ' The browser had cancelled this device: turn notifications off and on again.'}</div>
                    )
                  )}
                </div>
              )}
            </div>
          )}
          {isSuper && mode && <div className={`env-pill ${mode}`} title="Verification provider key mode">● {mode === 'live' ? 'Live' : 'Test'}</div>}
          <div className="me top-me" title={display}>
            <div className="avatar" aria-hidden>{display.slice(0, 1).toUpperCase()}</div>
            <div className="me-text">
              <div className="me-name">{display}</div>
              <div className="me-role">{isSuper ? 'Super admin' : isSub ? `Sub user · ${user?.ownerName || user?.owner || ''}` : 'Client'}</div>
            </div>
          </div>
          {!isSuper && !isSub && (
            <Link to="/password" className="logout-btn" title="Change password" aria-label="Change password">
              <span className="ico" aria-hidden>{I.lock}</span><span className="logout-text">Password</span>
            </Link>
          )}
          <button type="button" className="logout-btn" title="Log out" aria-label="Log out" onClick={logout}>
            <span className="ico" aria-hidden>{I.out}</span><span className="logout-text">Log out</span>
          </button>
        </header>
        {!isSuper && testMode && (
          <div className="test-banner" role="status">
            <strong>Your account is in Test mode.</strong> PAN and Aadhaar checks return sample data. Nothing is charged and no real records are checked. To go live, contact your administrator.
          </div>
        )}
        {status.announcement && <AnnouncementBanner a={status.announcement} preview={isSuper} />}
        {currentIssue && <div className={`svc-banner page ${currentIssue.status}`} role="status">{serviceMessage(currentLink.label, currentIssue)}</div>}
        {pushErr && <div className="push-err" role="alert">{pushErr} <button className="ghost sm" onClick={() => setPushErr('')}>✕</button></div>}
        {isSuper && push.supported && !push.on && push.permission !== 'denied' && <PushNudge onEnable={togglePush} busy={push.busy} />}
        <main className="content"><Outlet /></main>
        <footer className="app-footer"><ProductOf /></footer>
      </div>
    </div>
  );
}
