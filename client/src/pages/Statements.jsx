import { useEffect, useState } from 'react';
import { api, friendly } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { PartyFields } from '../components/invoices.jsx';
import { StatementList, UsageView } from '../components/statements.jsx';

// Client: usage statements shared by the administrator (number of checks per service) + billing details
export default function Statements() {
  const [items, setItems] = useState(null);
  const [billing, setBilling] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/statements').then(setItems).catch((e) => setError(friendly(e)));
    api('/invoices/billing/me').then(setBilling).catch(() => setBilling({}));
  }, []);

  async function save(e) {
    e.preventDefault(); setBusy(true); setError(''); setMsg('');
    try { setBilling(await api('/invoices/billing/me', billing, 'PUT')); setMsg('Billing details saved.'); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Usage statements</h1>
          <p className="muted page-sub">How many checks you ran for each service in a period, with the full list of checks.</p>
        </div>
      </div>
      <section className="card" style={{ marginBottom: 16 }}>
        <h2>My usage</h2>
        <p className="muted small">Your checks for today, this week or any period, updated live. Failed checks (refunded) are not counted.</p>
        <UsageView />
      </section>
      <section className="card">
        <h2>Statements from your administrator</h2>
        {!items && !error && <p className="muted">Loading…</p>}
        {items && <StatementList items={items} />}
      </section>
      <section className="card" style={{ marginTop: 16 }}>
        <h2>Billing details</h2>
        <p className="muted small">Your company details for your administrator's records. Add your GSTIN if you have one.</p>
        {billing && (
          <form onSubmit={save}>
            <PartyFields v={billing} set={setBilling} nameLabel="Billing name / company" />
            <div className="form-actions"><button disabled={busy}>{busy ? 'Saving…' : 'Save billing details'}</button></div>
          </form>
        )}
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
      </section>
    </>
  );
}
