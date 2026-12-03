import { useEffect, useState } from 'react';
import { api } from './api.js';

// Announcement + service status set by the super admin (Service status page), shown across the portal.

export const STATUS_INFO = {
  ok: { label: 'Working', short: 'OK' },
  slow: { label: 'Slow / delays', short: 'Slow' },
  down: { label: 'Not working', short: 'Down' },
  maintenance: { label: 'Under maintenance', short: 'Maintenance' },
};
export const LEVEL_INFO = {
  info: { label: 'Information', icon: 'ℹ' },
  warning: { label: 'Warning / issue', icon: '⚠' },
  maintenance: { label: 'Scheduled maintenance', icon: '🛠' },
  resolved: { label: 'Resolved', icon: '✓' },
};

export const fmtWhen = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

/** Current status, refreshed every minute, on focus, and right after the admin saves. */
export function useServiceStatus() {
  const [s, setS] = useState({ announcement: null, services: {} });
  useEffect(() => {
    let alive = true;
    const load = () => api('/status').then((r) => alive && setS(r)).catch(() => {});
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    window.addEventListener('status:changed', load);
    window.addEventListener('focus', load);
    return () => { alive = false; clearInterval(t); window.removeEventListener('status:changed', load); window.removeEventListener('focus', load); };
  }, []);
  return s;
}

/** Banner text for one service that isn't working normally. */
export function serviceMessage(label, s, { forAdmin = false } = {}) {
  const what = s.status === 'maintenance' ? 'is under maintenance' : s.status === 'down' ? 'is not working right now' : 'is running slowly; checks may take longer than usual';
  const blocked = s.block ? (forAdmin ? ' New live checks are blocked.' : ' New checks are paused and you will not be charged.') : '';
  return `${label} ${what}.${s.note ? ` ${s.note}` : ''}${s.until ? ` Expected back by ${fmtWhen(s.until)}.` : ''}${blocked}`;
}
