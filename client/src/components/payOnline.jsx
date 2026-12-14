import { useEffect, useRef, useState } from 'react';
import { api, friendly, inr, notifyWallet } from '../api.js';

// Online wallet recharge with Zoho Payments (UPI, card, net banking). The server confirms every payment with
// Zoho before adding money, so a closed tab or a refresh never loses or doubles a payment.
const SCRIPT = 'https://static.zohocdn.com/zpay/zpay-js/v1/zpayments.js';
let scriptLoad = null;
const loadScript = () => {
  if (window.ZPayments) return Promise.resolve();
  if (!scriptLoad) {
    scriptLoad = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SCRIPT; s.async = true;
      s.onload = resolve;
      s.onerror = () => { scriptLoad = null; reject(new Error('Could not load the payment window. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
  }
  return scriptLoad;
};

// Cached per login (cleared on logout, so the next user gets their own answer)
let configCache = null;
window.addEventListener('kyc:logout', () => { configCache = null; });
/** Online payment settings for this client login. enabled = false skips the call (e.g. super admin). */
export function usePayConfig(enabled = true) {
  const [cfg, setCfg] = useState(configCache);
  useEffect(() => {
    if (!enabled) return;
    if (configCache) { setCfg(configCache); return; }
    api('/wallet/pay/config').then((c) => { configCache = c; setCfg(c); }).catch(() => setCfg({ enabled: false }));
  }, [enabled]);
  return enabled ? cfg : null;
}

const QUICK = [1000, 5000, 10000, 25000];

/** Amount box + "Pay online" button. Renders nothing when online payment isn't set up. */
export function PayOnline({ compact = false }) {
  const cfg = usePayConfig();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { tone: 'ok' | 'err' | 'info', text }
  const inst = useRef(null);
  if (!cfg?.canPay) return null;

  const n = Number(amount);
  const valid = Number.isFinite(n) && n >= cfg.min && n <= cfg.max && /^\d+(\.\d{1,2})?$/.test(amount);

  async function confirm(topupId, paymentId) {
    // Ask our server (which asks Zoho); retry a few times, as the bank can take a moment
    for (let i = 0; i < 4; i++) {
      try {
        const { topup } = await api(`/wallet/pay/${topupId}/confirm`, { payment_id: paymentId || undefined });
        if (topup.status === 'paid') return topup;
        if (topup.status === 'failed') return topup;
      } catch { /* try again */ }
      await new Promise((r) => setTimeout(r, 2500));
    }
    return null;
  }

  async function pay(e) {
    e.preventDefault();
    if (!valid || busy) return;
    if (!cfg.enabled) {
      setMsg({ tone: 'info', text: 'Online payment is being set up and will be available soon. For now, use "Request recharge" and your administrator will add the amount.' });
      return;
    }
    setMsg(null); setBusy('Starting payment…');
    let topupId = null;
    try {
      await loadScript();
      const start = await api('/wallet/pay', { amount });
      topupId = start.topup.id;
      if (!inst.current) {
        inst.current = new window.ZPayments({ account_id: cfg.account_id, domain: 'IN', otherOptions: { api_key: cfg.api_key, ...(cfg.sandbox && { is_test_mode: true }) } });
      }
      setBusy('Complete the payment in the Zoho window…');
      let result;
      try {
        result = await inst.current.requestPaymentMethod({
          amount: String(start.topup.amount), currency_code: 'INR', currency_symbol: '₹',
          payments_session_id: start.payments_session_id,
          description: 'Tech eVerify wallet recharge', business: 'Tech eVerify',
        });
      } finally {
        try { await inst.current.close(); } catch { /* already closed */ }
      }
      setBusy('Confirming your payment…');
      const t = await confirm(topupId, result?.payment_id);
      if (t?.status === 'paid') {
        setMsg({ tone: 'ok', text: `✔ ${inr(t.amount)} added to your wallet${t.sandbox ? ' (sandbox test payment)' : ''}. Payment ID ${t.payment_id}.` });
        setAmount('');
        notifyWallet();
      } else if (t?.status === 'failed') {
        setMsg({ tone: 'err', text: 'The payment did not go through. No money was added. You can try again.' });
      } else {
        setMsg({ tone: 'info', text: 'Payment received by the bank but not confirmed yet. It is added to your wallet automatically within a few minutes.' });
      }
    } catch (err) {
      if (err?.code === 'widget_closed') {
        // Closed the window: maybe after paying, so check once quietly
        const t = topupId ? await confirm(topupId) : null;
        if (t?.status === 'paid') { setMsg({ tone: 'ok', text: `✔ ${inr(t.amount)} added to your wallet.` }); setAmount(''); notifyWallet(); }
        else setMsg({ tone: 'info', text: 'Payment window closed. No money was taken.' });
      } else if (err?.code === 'session_expired') {
        setMsg({ tone: 'err', text: 'The payment took too long and expired. Please start again.' });
      } else {
        setMsg({ tone: 'err', text: err?.message && !err.status ? err.message : friendly(err) });
      }
    } finally {
      setBusy('');
    }
  }

  return (
    <div className={`pay-online${compact ? ' compact' : ''}`}>
      <div className="strong">Add money to wallet {cfg.sandbox && <span className="test-chip">SANDBOX</span>}</div>
      <p className="muted small" style={{ margin: '2px 0 8px' }}>UPI, card or net banking. Added to your wallet as soon as the payment is confirmed.</p>
      <label className="small strong" htmlFor="pay-amt" style={{ display: 'block', marginBottom: 4 }}>Amount (₹)</label>
      <form className="pay-form" onSubmit={pay}>
        <div className="pay-amount">
          <span aria-hidden>₹</span>
          <input inputMode="decimal" placeholder={`Enter amount in rupees (${cfg.min} to ${cfg.max})`} value={amount} disabled={!!busy} id="pay-amt"
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
        </div>
        <button disabled={!valid || !!busy}>{busy ? 'Please wait…' : valid ? `Pay ${inr(n)} with Zoho Pay` : 'Pay with Zoho Pay'}</button>
      </form>
      <div className="pay-quick">
        {QUICK.filter((q) => q >= cfg.min && q <= cfg.max).map((q) => (
          <button type="button" key={q} className="chip" disabled={!!busy} onClick={() => setAmount(String(q))}>{inr(q)}</button>
        ))}
      </div>
      {amount && !valid && <div className="hint err">Enter an amount from {inr(cfg.min)} to {inr(cfg.max)} (up to 2 decimals).</div>}
      {busy && <div className="small muted" style={{ marginTop: 6 }}>{busy}</div>}
      {msg && <div className={`alert ${msg.tone === 'ok' ? 'ok' : msg.tone === 'err' ? 'err' : 'info'} small`} style={{ marginTop: 8 }}>{msg.text}</div>}
    </div>
  );
}
