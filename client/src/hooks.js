import { useCallback, useEffect, useRef, useState } from 'react';
import { api, friendly } from './api.js';

/** Polls /aadhaar/fetch for a transaction until VERIFIED / FAILED or it gives up. */
export function useAadhaarStatus(txn, { auto = true, intervalMs = 5000, maxTries = 36, fallbackId, view } = {}) {
  const [state, setState] = useState(txn ? 'PENDING' : 'IDLE');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [polling, setPolling] = useState(false);
  const timer = useRef();
  const tries = useRef(0);
  const alive = useRef(true);

  const stop = () => { clearTimeout(timer.current); setPolling(false); };

  const check = useCallback(async () => {
    if (!txn) return;
    tries.current += 1;
    setPolling(true);
    try {
      const body = { transaction_id: txn, ...(fallbackId && fallbackId !== txn && { fallback_id: fallbackId }), ...(view && { view }) };
      const r = await api('/aadhaar/fetch', body);
      if (!alive.current) return;
      if (r.state === 'VERIFIED') { setState('VERIFIED'); setData(r); stop(); return; }
      if (r.state === 'FAILED') { setState('FAILED'); setError(friendly(r.error)); stop(); return; }
    } catch (err) {
      if (!alive.current) return;
      setState('FAILED'); setError(friendly(err)); stop(); return;
    }
    if (tries.current >= maxTries) { setState('WAITING'); stop(); return; }
    timer.current = setTimeout(check, intervalMs);
  }, [txn, intervalMs, maxTries, fallbackId, view]);

  const restart = useCallback(() => { clearTimeout(timer.current); tries.current = 0; setState('PENDING'); setError(''); check(); }, [check]);

  useEffect(() => {
    alive.current = true;
    if (txn && auto) check();
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, [txn, auto, check]);

  return { state, data, error, polling, restart };
}

/** Client wallet summary; refreshes whenever notifyWallet() is called. */
export function useWallet(enabled = true) {
  const [wallet, setWallet] = useState(null);
  const load = useCallback(() => { api('/wallet?summary=1').then(setWallet).catch(() => {}); }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    const timer = setInterval(onVisible, 30000);
    window.addEventListener('wallet:changed', load);
    window.addEventListener('focus', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('wallet:changed', load);
      window.removeEventListener('focus', load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, load]);
  return wallet;
}
