// Installable app (PWA) + push notifications.
import { useEffect, useState } from 'react';
import { api } from './api.js';

const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

export function registerServiceWorker() {
  if (!swSupported) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('Service worker not registered:', e.message));
  });
}

// ---------- "Install app" ----------
// Chrome / Edge / Android fire beforeinstallprompt, possibly before React has mounted, so catch it right away.
let deferred = null;
const installListeners = new Set();
const emit = () => installListeners.forEach((f) => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; emit(); });
}
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

/** Which manual steps to show when the browser can't open its own install prompt. */
export function installHelp() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return { browser: 'iPhone / iPad (Safari)', steps: ['Open this site in Safari.', 'Tap the Share button (square with an arrow).', 'Tap "Add to Home Screen", then "Add".'] };
  if (/Firefox\//.test(ua)) return { browser: 'Firefox', steps: ['Firefox can\'t install web apps on computers.', 'Open this site in Chrome or Edge, then click Install app again.'] };
  if (/Android/.test(ua)) return { browser: 'Android', steps: ['Tap the ⋮ menu at the top right of Chrome.', 'Tap "Add to Home screen" or "Install app".', 'Tap "Install".'] };
  if (/Edg\//.test(ua)) return { browser: 'Microsoft Edge', steps: ['Click the ⋯ menu at the top right.', 'Choose Apps → "Install this site as an app".', 'Click "Install".'] };
  if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return { browser: 'Safari (Mac)', steps: ['In the menu bar choose File → "Add to Dock".', 'Click "Add".'] };
  return { browser: 'Chrome', steps: ['Click the install icon at the right end of the address bar (a screen with a down arrow), or', 'open the ⋮ menu → "Cast, save and share" → "Install page as app".', 'Click "Install".'] };
}

/**
 * { canInstall, installed, install() }.
 * canInstall: the browser can show its own install prompt. installed: already running as an installed app.
 */
export function useInstallPrompt() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); installListeners.add(f); return () => installListeners.delete(f); }, []);
  return {
    installed: isStandalone(),
    canInstall: !!deferred && !isStandalone(),
    /**
     * Opens the browser's own install prompt. If the browser isn't ready yet, waits up to `waitMs`
     * (Chrome must open the prompt within ~5 s of the click). Returns false if no prompt could be shown.
     */
    install: async (waitMs = 3000) => {
      if (!deferred && waitMs > 0) {
        await new Promise((resolve) => {
          const t = setTimeout(done, waitMs);
          function done() { clearTimeout(t); installListeners.delete(done); resolve(); }
          installListeners.add(done);
        });
      }
      if (!deferred) return false;
      const e = deferred;
      deferred = null;
      try { await e.prompt(); await e.userChoice; } catch { return false; }
      emit();
      return true;
    },
  };
}

// ---------- Push notifications ----------
const pushSupported = swSupported && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;

const keyBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const send = (path, sub) => api(path, sub.toJSON ? sub.toJSON() : sub);

/**
 * { supported, permission, on, busy, enable(), disable() } for this browser.
 * When `enabled` (logged in), an existing subscription is re-sent to the server so it stays linked to this account.
 */
export function usePush(enabled) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState(pushSupported ? Notification.permission : 'unsupported');

  useEffect(() => {
    if (!pushSupported || !enabled) return;
    navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((sub) => {
      setOn(!!sub && Notification.permission === 'granted');
      if (sub && Notification.permission === 'granted') send('/push/subscribe', sub).catch(() => {});
    }).catch(() => {});
  }, [enabled]);

  async function enable() {
    setBusy(true);
    try {
      const p = await Notification.requestPermission();
      setPermission(p);
      if (p !== 'granted') throw new Error(p === 'denied'
        ? 'Notifications are blocked for this site. Allow them in the browser\'s site settings (the icon left of the address bar), then try again.'
        : 'Notifications were not allowed.');
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await api('/push/key');
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      await send('/push/subscribe', sub);
      setOn(true);
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await send('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
      setOn(false);
    } finally { setBusy(false); }
  }

  return { supported: pushSupported, permission, on, busy, enable, disable };
}

/** Before logging out: stop this device getting the account's notifications. */
export async function unsubscribeOnLogout() {
  if (!pushSupported) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await api('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  } catch { /* ignore */ }
}
