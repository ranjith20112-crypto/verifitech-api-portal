import { useEffect, useState } from 'react';
import { api, friendly, fmtDate, getToken, inr } from '../api.js';
import { TxnTable } from '../components/walletTxns.jsx';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, CopyButton } from '../components/ui.jsx';
import { SERVICE_LIST } from '../services.js';
import { SubUserManager } from './SubUsers.jsx';

async function send(method, path, body) {
  // small helper for PATCH/DELETE (api() only does GET/POST)
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error?.message || 'Request failed'); e.code = data.error?.code; throw e; }
  return data;
}

function CreateUser({ onCreated }) {
  const empty = { name: '', username: '', password: '', address: '' };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ok = f.name.trim().length >= 2 && /^[a-zA-Z0-9._-]{3,30}$/.test(f.username) && f.password.length >= 6;

  async function submit(e) {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setError(''); setDone(null);
    try {
      const u = await api('/users', { ...f, name: f.name.trim(), address: f.address.trim() });
      setDone({ name: u.name, username: u.username, password: f.password });
      setF(empty);
      onCreated();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <section className="card">
      <h2>Create client account</h2>
      <p className="muted small">Enter the client's name and choose a username and password for them. Address is optional and is printed on their invoices.</p>
      <form onSubmit={submit}>
        <div className="grid3">
          <div><label htmlFor="cn">Client name <span className="req">*</span></label><input id="cn" required maxLength={60} value={f.name} onChange={set('name')} placeholder="e.g. Acme Finance Pvt Ltd" /></div>
          <div><label htmlFor="cu">Username <span className="req">*</span></label><input id="cu" value={f.username} autoComplete="off" onChange={set('username')} placeholder="e.g. ravi" /></div>
          <div><label htmlFor="cp">Password <span className="req">*</span></label><input id="cp" type="text" value={f.password} autoComplete="new-password" onChange={set('password')} placeholder="At least 6 characters" /></div>
        </div>
        <div style={{ marginTop: 12 }}>
          <label htmlFor="ca">Address</label>
          <textarea id="ca" rows={2} maxLength={300} value={f.address} onChange={set('address')} placeholder="e.g. 12 MG Road, Bengaluru, Karnataka 560001" />
        </div>
        {f.username && !/^[a-zA-Z0-9._-]{3,30}$/.test(f.username) && <div className="hint err">Username: 3–30 letters, numbers, . _ -</div>}
        <div className="form-actions"><button disabled={!ok || busy}>{busy ? 'Creating…' : 'Create account'}</button></div>
      </form>
      {error && <Alert>{error}</Alert>}
      {done && (() => {
        const details = `Client: ${done.name}\nLogin: ${window.location.origin}/login\nUsername: ${done.username}\nPassword: ${done.password}`;
        return (
          <div className="alert ok">
            <strong>Client account created.</strong> Send these login details to your client:
            <pre className="creds">{details}</pre>
            <CopyButton text={details} label="Copy login details" />
          </div>
        );
      })()}
    </section>
  );
}

function ResetPassword({ user, onDone, onCancel }) {
  const [p, setP] = useState('');
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    try { await send('PATCH', `/users/${user._id}`, { password: p }); onDone(`Password changed for ${user.username}`); }
    catch (err) { setError(friendly(err)); }
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <input autoFocus type="text" placeholder="New password (6+ chars)" value={p} onChange={(e) => setP(e.target.value)} />
      <button className="sm" disabled={p.length < 6}>Save</button>
      <button type="button" className="secondary sm" onClick={onCancel}>Cancel</button>
      {error && <span className="hint err">{error}</span>}
    </form>
  );
}

function PricingForm({ user, w, onSaved }) {
  const [pan, setPan] = useState(w.customPrice.PAN ?? '');
  const [aad, setAad] = useState(w.customPrice.AADHAAR ?? '');
  const [ap, setAp] = useState(w.customPrice.AADHAAR_PAN ?? '');
  const [sc, setSc] = useState(w.customPrice.SANCTIONS ?? '');
  const [cb, setCb] = useState(w.customPrice.CIBIL ?? '');
  const [cp, setCp] = useState(w.customPrice.CIBIL_PDF ?? '');
  const [gs, setGs] = useState(w.customPrice.GST ?? '');
  const [bk, setBk] = useState(w.customPrice.BANK ?? '');
  const [bb, setBb] = useState(w.customPrice.BANK_BULK ?? '');
  const [dl, setDl] = useState(w.customPrice.DL ?? '');
  const [vt, setVt] = useState(w.customPrice.VOTER ?? '');
  const [pp, setPp] = useState(w.customPrice.PASSPORT ?? '');
  const [av, setAv] = useState(w.customPrice.AADHAAR_VAL ?? '');
  const [cs, setCs] = useState(w.customPrice.COURT_SEARCH ?? '');
  const [cc, setCc] = useState(w.customPrice.COURT_CASE ?? '');
  const [lc, setLc] = useState(w.customPrice.LEGAL_CHECK ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = (v) => v === '' || /^\d+(\.\d{1,2})?$/.test(String(v));
  const clean = (v) => (v === '' ? null : Number(v));

  async function save(body) {
    setBusy(true); setError('');
    try { await api(`/users/${user._id}/pricing`, body, 'PUT'); onSaved(); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="pricing-box">
      <div className="card-head">
        <h3 style={{ margin: 0 }}>Price per check for this client</h3>
        {Object.values(w.customPrice).some((v) => v != null) && <span className="pill pending">Custom</span>}
      </div>
      <p className="muted small">Amount deducted from this client's wallet for each check. Leave empty to use the default (PAN {inr(w.defaultPrices.PAN)}, Aadhaar {inr(w.defaultPrices.AADHAAR)}, Aadhaar → PAN {inr(w.defaultPrices.AADHAAR_PAN)}, Sanctions {inr(w.defaultPrices.SANCTIONS)}, CIBIL report {inr(w.defaultPrices.CIBIL)}, CIBIL PDF {inr(w.defaultPrices.CIBIL_PDF)}, GST {inr(w.defaultPrices.GST)}, Bank account {inr(w.defaultPrices.BANK)}, Bulk bank verification {inr(w.defaultPrices.BANK_BULK)} per account, Driving licence {inr(w.defaultPrices.DL)}, Voter ID {inr(w.defaultPrices.VOTER)}, Passport {inr(w.defaultPrices.PASSPORT)}, Aadhaar validation {inr(w.defaultPrices.AADHAAR_VAL)}, Court case search {inr(w.defaultPrices.COURT_SEARCH)}, Court case detail {inr(w.defaultPrices.COURT_CASE)}, Legal check {inr(w.defaultPrices.LEGAL_CHECK)}).</p>
      <form className="pricing-form" onSubmit={(e) => { e.preventDefault(); if (ok(pan) && ok(aad) && ok(ap) && ok(sc) && ok(cb) && ok(cp) && ok(gs) && ok(bk) && ok(bb) && ok(dl) && ok(vt) && ok(pp) && ok(av) && ok(cs) && ok(cc) && ok(lc)) save({ PAN: clean(pan), AADHAAR: clean(aad), AADHAAR_PAN: clean(ap), SANCTIONS: clean(sc), CIBIL: clean(cb), CIBIL_PDF: clean(cp), GST: clean(gs), BANK: clean(bk), BANK_BULK: clean(bb), DL: clean(dl), VOTER: clean(vt), PASSPORT: clean(pp), AADHAAR_VAL: clean(av), COURT_SEARCH: clean(cs), COURT_CASE: clean(cc), LEGAL_CHECK: clean(lc) }); }}>
        <div>
          <label htmlFor="pp">PAN verification</label>
          <div className="amount-input"><span>₹</span><input id="pp" inputMode="decimal" placeholder={String(w.defaultPrices.PAN)} value={pan} onChange={(e) => setPan(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pa">Aadhaar verification</label>
          <div className="amount-input"><span>₹</span><input id="pa" inputMode="decimal" placeholder={String(w.defaultPrices.AADHAAR)} value={aad} onChange={(e) => setAad(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pap">Aadhaar → PAN check</label>
          <div className="amount-input"><span>₹</span><input id="pap" inputMode="decimal" placeholder={String(w.defaultPrices.AADHAAR_PAN)} value={ap} onChange={(e) => setAp(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="psc">Sanctions screening</label>
          <div className="amount-input"><span>₹</span><input id="psc" inputMode="decimal" placeholder={String(w.defaultPrices.SANCTIONS)} value={sc} onChange={(e) => setSc(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pcb">CIBIL credit report</label>
          <div className="amount-input"><span>₹</span><input id="pcb" inputMode="decimal" placeholder={String(w.defaultPrices.CIBIL)} value={cb} onChange={(e) => setCb(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pcp">CIBIL report (PDF)</label>
          <div className="amount-input"><span>₹</span><input id="pcp" inputMode="decimal" placeholder={String(w.defaultPrices.CIBIL_PDF)} value={cp} onChange={(e) => setCp(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pgs">GST verification</label>
          <div className="amount-input"><span>₹</span><input id="pgs" inputMode="decimal" placeholder={String(w.defaultPrices.GST)} value={gs} onChange={(e) => setGs(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pbk">Bank account verification</label>
          <div className="amount-input"><span>₹</span><input id="pbk" inputMode="decimal" placeholder={String(w.defaultPrices.BANK)} value={bk} onChange={(e) => setBk(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pbb">Bulk bank verification <span className="muted">(per account)</span></label>
          <div className="amount-input"><span>₹</span><input id="pbb" inputMode="decimal" placeholder={String(w.defaultPrices.BANK_BULK)} value={bb} onChange={(e) => setBb(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pdl">Driving licence verification</label>
          <div className="amount-input"><span>₹</span><input id="pdl" inputMode="decimal" placeholder={String(w.defaultPrices.DL)} value={dl} onChange={(e) => setDl(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pvt">Voter ID verification</label>
          <div className="amount-input"><span>₹</span><input id="pvt" inputMode="decimal" placeholder={String(w.defaultPrices.VOTER)} value={vt} onChange={(e) => setVt(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="ppp">Passport verification</label>
          <div className="amount-input"><span>₹</span><input id="ppp" inputMode="decimal" placeholder={String(w.defaultPrices.PASSPORT)} value={pp} onChange={(e) => setPp(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pav">Aadhaar validation</label>
          <div className="amount-input"><span>₹</span><input id="pav" inputMode="decimal" placeholder={String(w.defaultPrices.AADHAAR_VAL)} value={av} onChange={(e) => setAv(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pcs">Court case search</label>
          <div className="amount-input"><span>₹</span><input id="pcs" inputMode="decimal" placeholder={String(w.defaultPrices.COURT_SEARCH)} value={cs} onChange={(e) => setCs(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="pcc">Court case detail</label>
          <div className="amount-input"><span>₹</span><input id="pcc" inputMode="decimal" placeholder={String(w.defaultPrices.COURT_CASE)} value={cc} onChange={(e) => setCc(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <div>
          <label htmlFor="plc">Legal check</label>
          <div className="amount-input"><span>₹</span><input id="plc" inputMode="decimal" placeholder={String(w.defaultPrices.LEGAL_CHECK)} value={lc} onChange={(e) => setLc(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
        </div>
        <button disabled={busy || !ok(pan) || !ok(aad) || !ok(ap) || !ok(sc) || !ok(cb) || !ok(cp) || !ok(gs) || !ok(bk) || !ok(bb) || !ok(dl) || !ok(vt) || !ok(pp) || !ok(av) || !ok(cs) || !ok(lc)}>{busy ? 'Saving…' : 'Save prices'}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => { setPan(''); setAad(''); setAp(''); setSc(''); setCb(''); setCp(''); setGs(''); setBk(''); setBb(''); setDl(''); setVt(''); setPp(''); setAv(''); setCs(''); setCc(''); setLc(''); save({ PAN: null, AADHAAR: null, AADHAAR_PAN: null, SANCTIONS: null, CIBIL: null, CIBIL_PDF: null, GST: null, BANK: null, BANK_BULK: null, DL: null, VOTER: null, PASSPORT: null, AADHAAR_VAL: null, COURT_SEARCH: null, LEGAL_CHECK: null }); }}>Use default</button>
      </form>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

// Default API rate limit for every client (requests per minute per API key, all endpoints together)
function DefaultRateLimit({ onSaved }) {
  const [cfg, setCfg] = useState(null);
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api('/admin/api-settings').then((c) => { setCfg(c); setV(String(c.rateLimitPerMin)); }).catch((e) => setError(friendly(e))); }, []);
  const n = Number(v);
  const valid = cfg && /^\d+$/.test(v) && n >= cfg.min && n <= cfg.max;

  async function save(e) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError(''); setMsg('');
    try { const c = await api('/admin/api-settings', { rateLimitPerMin: n }, 'PUT'); setCfg(c); setMsg(`Saved. Clients without their own limit can now make ${c.rateLimitPerMin} API requests per minute per key.`); onSaved?.(); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h2>API rate limit</h2>
      <p className="muted small">How many developer-API requests each API key can make per minute, across all verifications together. Applies to every client unless you set a different limit for them (Manage → Rate limit). Extra requests get HTTP 429 and are not charged. Takes effect within a few seconds.</p>
      <form className="rate-form" onSubmit={save}>
        <div className="amount-input rate-input"><input aria-label="Requests per minute" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 4))} /><span>/ min</span></div>
        <button disabled={!valid || busy || n === cfg?.rateLimitPerMin}>{busy ? 'Saving…' : 'Save default'}</button>
        {cfg && v !== '' && !valid && <span className="hint err">Enter {cfg.min} to {cfg.max}</span>}
      </form>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}
    </section>
  );
}

// This client's own API rate limit (overrides the default)
function RateLimitForm({ user, rl, onSaved }) {
  const [v, setV] = useState(rl.custom == null ? '' : String(rl.custom));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const valid = v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000);

  async function save(perMin) {
    setBusy(true); setError('');
    try { await api(`/users/${user._id}/rate-limit`, { perMin }, 'PUT'); onSaved(); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="pricing-box">
      <div className="card-head">
        <h3 style={{ margin: 0 }}>API rate limit for this client</h3>
        {rl.custom != null && <span className="pill pending">Custom</span>}
      </div>
      <p className="muted small">Requests per minute per API key, all verifications together. Now: <strong>{rl.effective}/min</strong>{rl.custom == null ? ' (default)' : ''}. Leave empty to use the default ({rl.default}/min).</p>
      <form className="rate-form" onSubmit={(e) => { e.preventDefault(); if (valid) save(v === '' ? null : Number(v)); }}>
        <div className="amount-input rate-input"><input aria-label="Requests per minute" inputMode="numeric" placeholder={String(rl.default)} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, '').slice(0, 4))} /><span>/ min</span></div>
        <button disabled={busy || !valid}>{busy ? 'Saving…' : 'Save limit'}</button>
        <button type="button" className="secondary" disabled={busy || rl.custom == null} onClick={() => { setV(''); save(null); }}>Use default</button>
        {!valid && <span className="hint err">Enter 1 to 1000</span>}
      </form>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

export function WalletModal({ user, onClose, onChanged }) {
  const [w, setW] = useState(null);
  const [type, setType] = useState('credit');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => api(`/users/${user._id}/wallet`).then(setW).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function setMode(live) {
    setBusy(true); setError(''); setMsg('');
    try {
      await send('PATCH', `/users/${user._id}`, { liveEnabled: live });
      setMsg(live ? 'Live mode enabled. This client can now run real checks and use live API keys.' : 'Switched to Test mode. Checks now use sample data and live API keys stop working.');
      load(); onChanged();
    } catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  async function setVisible(visible) {
    setBusy(true); setError(''); setMsg('');
    try {
      await send('PATCH', `/users/${user._id}`, { walletVisible: visible });
      setMsg(visible ? 'Wallet shown to this client. They now see their balance and transactions when they log in.' : 'Wallet hidden from this client.');
      load(); onChanged();
    } catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  const n = Number(amount);
  const valid = amount !== '' && Number.isFinite(n) && n > 0 && /^\d+(\.\d{1,2})?$/.test(amount);

  async function submit(e) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError(''); setMsg('');
    try {
      const r = await api(`/users/${user._id}/wallet`, { type, amount: n, note });
      setMsg(`${type === 'credit' ? 'Added' : 'Deducted'} ${inr(n)}. New balance ${inr(r.balance)}.${r.invoice ? ` Invoice ${r.invoice.number} created.` : ''}${r.switchedToLive ? ' The account was switched to Live mode automatically (first top-up).' : ''}${r.closedRequests ? ' The client\'s recharge request was marked as done.' : ''}`);
      setAmount(''); setNote('');
      if (r.closedRequests) window.dispatchEvent(new Event('walletreq:changed')); // open recharge requests were closed
      load(); onChanged();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="wm-title" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h2 id="wm-title">Wallet · {user.name || user.username}</h2>
          <button className="ghost" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {w && (
          <div className="wm-balance">
            <div><div className="wb-label">Current balance</div><div className="wb-value">{inr(w.balance)}</div></div>
            <div className="muted small">Charges PAN {inr(w.prices.PAN)} · Aadhaar {inr(w.prices.AADHAAR)} per check<br />≈ {Math.floor(w.balance / (Math.max(w.prices.PAN, w.prices.AADHAAR) || 1))} checks</div>
          </div>
        )}
        {w && (
          <div className="mode-box">
            <div>
              <div className="strong">Account mode: <span className={`pill ${w.liveEnabled ? 'live-pill' : 'pending'}`}>{w.liveEnabled ? 'Live' : 'Test'}</span></div>
              <div className="muted small">{w.liveEnabled
                ? 'Real checks, charged to this wallet. Live API keys work.'
                : w.balance > 0 ? 'Sample data only, nothing charged. You can enable Live mode now.' : 'Sample data only. The first top-up switches this account to Live automatically.'}</div>
            </div>
            <div className="segmented" role="radiogroup" aria-label="Account mode">
              <button type="button" role="radio" aria-checked={!w.liveEnabled} className={!w.liveEnabled ? 'on test' : ''} disabled={busy}
                onClick={() => w.liveEnabled && setMode(false)}>Test</button>
              <button type="button" role="radio" aria-checked={w.liveEnabled} className={w.liveEnabled ? 'on live' : ''} disabled={busy || (!w.liveEnabled && !(w.balance > 0))}
                title={!(w.balance > 0) ? 'Add funds first' : ''} onClick={() => !w.liveEnabled && setMode(true)}>Live</button>
            </div>
          </div>
        )}
        {w && (
          <div className="mode-box">
            <div>
              <div className="strong">Show wallet to client: <span className={`pill ${w.walletVisible ? 'verified' : 'pending'}`}>{w.walletVisible ? 'On' : 'Off'}</span></div>
              <div className="muted small">{w.walletVisible
                ? 'The client sees their balance and transactions when they log in.'
                : 'Hidden. The client does not see their balance or transactions.'}</div>
            </div>
            <div className="segmented" role="radiogroup" aria-label="Show wallet to client">
              <button type="button" role="radio" aria-checked={!w.walletVisible} className={!w.walletVisible ? 'on test' : ''} disabled={busy}
                onClick={() => w.walletVisible && setVisible(false)}>Off</button>
              <button type="button" role="radio" aria-checked={w.walletVisible} className={w.walletVisible ? 'on live' : ''} disabled={busy}
                onClick={() => !w.walletVisible && setVisible(true)}>On</button>
            </div>
          </div>
        )}
        {w && <PricingForm key={JSON.stringify(w.customPrice)} user={user} w={w} onSaved={() => { setMsg('Prices saved. They apply to this client\'s next check.'); load(); onChanged(); }} />}
        {w?.rateLimit && <RateLimitForm key={String(w.rateLimit.custom)} user={user} rl={w.rateLimit} onSaved={() => { setMsg('Rate limit saved. It applies to this client\'s API keys within a few seconds.'); load(); onChanged(); }} />}
        <h3>Add or deduct funds</h3>
        <form onSubmit={submit} className="wm-form">
          <div className="segmented" role="radiogroup" aria-label="Type">
            <button type="button" role="radio" aria-checked={type === 'credit'} className={type === 'credit' ? 'on live' : ''} onClick={() => setType('credit')}>＋ Add</button>
            <button type="button" role="radio" aria-checked={type === 'debit'} className={type === 'debit' ? 'on debit' : ''} onClick={() => setType('debit')}>− Deduct</button>
          </div>
          <div className="amount-input">
            <span>₹</span>
            <input aria-label="Amount in rupees" inputMode="decimal" placeholder="500" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
          </div>
          <input aria-label="Note" placeholder="Note (optional), e.g. UPI ref 12345" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="submit" disabled={!valid || busy}>{busy ? 'Saving…' : `${type === 'credit' ? 'Add' : 'Deduct'} ${valid ? inr(n) : 'funds'}`}</button>
        </form>
        <div className="quick-amts">
          <span className="muted small">Quick amount:</span>
          {[100, 500, 1000, 5000].map((v) => <button type="button" key={v} className="secondary sm" onClick={() => setAmount(String(v))}>{inr(v).replace('.00', '')}</button>)}
        </div>
        <p className="muted small" style={{ margin: '6px 0 0' }}>Enter an amount, then click the green <strong>{type === 'credit' ? 'Add' : 'Deduct'}</strong> button to save.</p>
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        <h3>History</h3>
        {w ? <TxnTable txns={w.txns} showBy /> : <p className="muted">Loading…</p>}
      </div>
    </div>
  );
}

export { SERVICE_LIST };

/** Super admin: sub users for one client: switch the feature on/off, set the limit, and manage their sub users. */
function SubUsersModal({ user, onClose, onChanged }) {
  const [enabled, setEnabled] = useState(user.subUsersEnabled);
  const [limit, setLimit] = useState(String(user.subUserLimit || 5));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const n = Number(limit);
  const limitOk = /^\d+$/.test(limit) && n >= 1 && n <= 100;

  async function save(body, done) {
    setBusy(true); setError(''); setMsg('');
    try { const u = await send('PATCH', `/users/${user._id}`, body); setEnabled(u.subUsersEnabled); setLimit(String(u.subUserLimit)); setMsg(done); onChanged(); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="su-title" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h2 id="su-title">Sub users · {user.name || user.username}</h2>
          <button className="ghost" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <div className="mode-box">
          <div>
            <div className="strong">Sub users for this client: <span className={`pill ${enabled ? 'verified' : 'pending'}`}>{enabled ? 'On' : 'Off'}</span></div>
            <div className="muted small">{enabled
              ? 'The client can create sub users (team logins) and choose what each one can see and use.'
              : 'Off. The client cannot manage sub users, and existing sub users cannot log in.'}</div>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Sub users">
            <button type="button" role="radio" aria-checked={!enabled} className={!enabled ? 'on test' : ''} disabled={busy}
              onClick={() => enabled && save({ subUsersEnabled: false }, 'Sub users switched off. Their logins stop working.')}>Off</button>
            <button type="button" role="radio" aria-checked={enabled} className={enabled ? 'on live' : ''} disabled={busy}
              onClick={() => !enabled && save({ subUsersEnabled: true }, 'Sub users switched on. The client now sees a "Sub users" page.')}>On</button>
          </div>
        </div>
        <form className="rate-form" onSubmit={(e) => { e.preventDefault(); if (limitOk) save({ subUserLimit: n }, `Limit saved: up to ${n} sub users.`); }}>
          <label htmlFor="su-limit" className="strong" style={{ margin: 0 }}>Most sub users</label>
          <div className="amount-input rate-input"><input id="su-limit" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value.replace(/\D/g, '').slice(0, 3))} /></div>
          <button disabled={busy || !limitOk}>{busy ? 'Saving…' : 'Save limit'}</button>
          {!limitOk && <span className="hint err">Enter 1 to 100</span>}
        </form>
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        <div style={{ marginTop: 16 }}>
          <SubUserManager base={`/users/${user._id}/sub-users`} onChanged={onChanged} />
        </div>
      </div>
    </div>
  );
}

/** Super admin: switch individual verifications on or off for one client (portal and API). */
function ServicesModal({ user, onClose, onSaved }) {
  const [off, setOff] = useState(() => new Set(user.disabledProducts || []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const toggle = (p) => setOff((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  const onCount = SERVICE_LIST.length - off.size;
  async function save() {
    setBusy(true); setError('');
    try {
      await send('PATCH', `/users/${user._id}`, { disabledProducts: [...off] });
      onSaved(`Verifications saved for ${user.name || user.username}: ${onCount} of ${SERVICE_LIST.length} enabled.`);
    } catch (e) { setError(friendly(e)); setBusy(false); }
  }
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="sv-title" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h2 id="sv-title">Verifications · {user.name || user.username}</h2>
          <button className="ghost" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <p className="muted small">Choose which verifications this client can use. A switched-off verification is hidden from their menu and refused on the portal and the API (error <code>SERVICE_DISABLED</code>).</p>
        <div className="svc-bulk">
          <span className="small strong">{onCount} of {SERVICE_LIST.length} enabled</span>
          <button type="button" className="secondary sm" onClick={() => setOff(new Set())}>Enable all</button>
          <button type="button" className="secondary sm" onClick={() => setOff(new Set(SERVICE_LIST.map(([p]) => p)))}>Disable all</button>
        </div>
        <div className="svc-list">
          {SERVICE_LIST.map(([p, label]) => (
            <label key={p} className={`test-toggle pay-toggle svc-row${off.has(p) ? '' : ' on'}`}>
              <input type="checkbox" checked={!off.has(p)} onChange={() => toggle(p)} />
              <span className="switch" aria-hidden="true" />
              <span className="svc-label">{label}</span>
              <span className={`pill ${off.has(p) ? 'failed' : 'verified'}`}>{off.has(p) ? 'Off' : 'On'}</span>
            </label>
          ))}
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="form-actions">
          <button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

export default function Users() {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [resetId, setResetId] = useState(null);
  const [walletUser, setWalletUser] = useState(null);
  const [svcUser, setSvcUser] = useState(null);
  const [subUser, setSubUser] = useState(null);

  const load = () => api('/users').then(setUsers).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, []);
  // Opened from the dashboard (?client=username): scroll to that client and highlight the row
  const [params] = useSearchParams();
  const focus = params.get('client');
  useEffect(() => { if (focus && users) document.getElementById(`client-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [focus, users]);

  async function toggle(u) {
    setMsg(''); setError('');
    try { await send('PATCH', `/users/${u._id}`, { active: !u.active }); setMsg(`${u.username} ${u.active ? 'disabled' : 'enabled'}`); load(); }
    catch (e) { setError(friendly(e)); }
  }
  async function remove(u) {
    if (!window.confirm(`Delete account "${u.username}"? Their verification history will be kept.`)) return;
    setMsg(''); setError('');
    try { await send('DELETE', `/users/${u._id}`); setMsg(`${u.username} deleted`); load(); }
    catch (e) { setError(friendly(e)); }
  }

  return (
    <>
      <div className="page-head"><h1>Client accounts</h1></div>
      <CreateUser onCreated={load} />
      <DefaultRateLimit onSaved={load} />
      <section className="card" style={{ marginTop: 16 }}>
        <h2>All clients</h2>
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        {!users && !error && <p className="muted">Loading…</p>}
        {users?.length === 0 && <p className="muted">No client accounts yet. Create one above.</p>}
        {users?.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Client name</th><th>Username</th><th>Status</th><th className="num">Wallet</th><th>Price / check</th><th>API keys</th><th>Checks</th><th></th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u._id} id={`client-${u.username}`} className={focus === u.username ? 'row-focus' : ''}>
                    <td><div className="strong">{u.name || '—'}</div>{u.billing?.address && <div className="small muted client-addr">{u.billing.address}</div>}<div className="small muted">Last login: {u.lastLoginAt ? fmtDate(u.lastLoginAt) : 'never'}</div></td>
                    <td className="mono small nowrap">{u.username}</td>
                    <td><span className={`pill ${u.active ? 'verified' : 'failed'}`}>{u.active ? 'Active' : 'Disabled'}</span>
                      <div style={{ marginTop: 4 }}><span className={`pill ${u.liveEnabled ? 'live-pill' : 'pending'}`}>{u.liveEnabled ? 'Live' : 'Test'}</span></div>
                      <div className="small muted nowrap" style={{ marginTop: 4 }} title="Verifications enabled for this client">{SERVICE_LIST.length - (u.disabledProducts?.length || 0)}/{SERVICE_LIST.length} verifications</div>
                      <div className="small muted nowrap" title="Sub users (team logins) for this client">{u.subUsersEnabled ? `${u.subUserCount}/${u.subUserLimit} sub users` : 'Sub users off'}</div></td>
                    <td className="num nowrap"><span className={`bal ${u.wallet < Math.max(u.prices.PAN, u.prices.AADHAAR) ? 'low' : ''}`}>{inr(u.wallet)}</span>
                      <div className="small muted" title="Whether the client sees their wallet">{u.walletVisible ? 'Shown to client' : 'Hidden'}</div></td>
                    <td className="small nowrap">PAN {inr(u.prices.PAN)}<br />Aadhaar {inr(u.prices.AADHAAR)}<br />Aadhaar → PAN {inr(u.prices.AADHAAR_PAN)}<br />Sanctions {inr(u.prices.SANCTIONS)}<br />CIBIL {inr(u.prices.CIBIL)}<br />CIBIL PDF {inr(u.prices.CIBIL_PDF)}<br />GST {inr(u.prices.GST)}<br />Bank {inr(u.prices.BANK)}<br />Bulk bank {inr(u.prices.BANK_BULK)}<br />DL {inr(u.prices.DL)}<br />Voter ID {inr(u.prices.VOTER)}<br />Passport {inr(u.prices.PASSPORT)}<br />Aadhaar validation {inr(u.prices.AADHAAR_VAL)}<br />Court search {inr(u.prices.COURT_SEARCH)}<br />Case detail {inr(u.prices.COURT_CASE)}<br />Legal check {inr(u.prices.LEGAL_CHECK)}{Object.values(u.customPrice || {}).some((v) => v != null) && <span className="src-tag">CUSTOM</span>}</td>
                    <td className="small nowrap">
                      <Link to={`/admin-keys?owner=${encodeURIComponent(u.username)}`} title="View this client's API keys">
                        {u.keys.live} live · {u.keys.test} test
                      </Link>
                      {u.rateLimit && <div className="muted" title="API requests per minute per key">{u.rateLimit.effective}/min{u.rateLimit.custom != null && <span className="src-tag">CUSTOM</span>}</div>}
                    </td>
                    <td className="small nowrap">
                      {u.checks?.total ? (
                        <>{[['PAN', 'PAN'], ['AADHAAR', 'Aadhaar'], ['AADHAAR_PAN', 'Aadhaar → PAN'], ['SANCTIONS', 'Sanctions'], ['CIBIL', 'CIBIL'], ['CIBIL_PDF', 'CIBIL PDF'], ['GST', 'GST'], ['BANK', 'Bank account'], ['DL', 'Driving licence'], ['VOTER', 'Voter ID'], ['PASSPORT', 'Passport'], ['AADHAAR_VAL', 'Aadhaar validation'], ['COURT_SEARCH', 'Court search'], ['COURT_CASE', 'Case detail'], ['LEGAL_CHECK', 'Legal check']].map(([t, label]) => (
                          <div key={t}>{u.checks[t] ? <Link to={`/history?owner=${encodeURIComponent(u.username)}&type=${t}`} title={`View ${label} checks`}>{label} {u.checks[t]}</Link> : <span className="muted">{label} 0</span>}</div>
                        ))}<div className="strong" style={{ marginTop: 2 }}><Link to={`/history?owner=${encodeURIComponent(u.username)}`}>Total {u.checks.total} →</Link></div></>
                      ) : <span className="muted">None yet</span>}
                    </td>
                    <td>
                      {resetId === u._id ? (
                        <ResetPassword user={u} onCancel={() => setResetId(null)} onDone={(m) => { setResetId(null); setMsg(m); }} />
                      ) : (
                        <div className="row-actions client-actions">
                          <button className="sm" onClick={() => setWalletUser(u)}>Wallet</button>
                          <button className="secondary sm" title="Choose which verifications this client can use" onClick={() => setSvcUser(u)}>Verifications</button>
                          <button className="secondary sm" title="Sub users (team logins) for this client" onClick={() => setSubUser(u)}>Sub users</button>
                          <button className="secondary sm" title="Reset password" onClick={() => setResetId(u._id)}>Password</button>
                          <button className="secondary sm" onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</button>
                          <button className="secondary sm danger" onClick={() => remove(u)}>Delete</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    {svcUser && <ServicesModal user={svcUser} onClose={() => setSvcUser(null)} onSaved={(m) => { setSvcUser(null); setError(''); setMsg(m); load(); }} />}
    {subUser && <SubUsersModal user={subUser} onClose={() => setSubUser(null)} onChanged={load} />}
    {walletUser && <WalletModal user={walletUser} onClose={() => setWalletUser(null)} onChanged={load} />}
    </>
  );
}
