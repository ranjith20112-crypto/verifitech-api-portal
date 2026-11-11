import { useState } from 'react';
import { downloadFile, fmtDay, inr, friendly } from '../api.js';
import { Alert } from './ui.jsx';

export const INDIAN_STATES = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'], ['05', 'Uttarakhand'],
  ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'], ['10', 'Bihar'], ['11', 'Sikkim'],
  ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'], ['15', 'Mizoram'], ['16', 'Tripura'],
  ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'], ['20', 'Jharkhand'], ['21', 'Odisha'],
  ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'], ['26', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'], ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'],
  ['34', 'Puducherry'], ['35', 'Andaman and Nicobar Islands'], ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'],
];

/** Name / address / GSTIN / state form used for client billing details and seller settings. */
export function PartyFields({ v, set, nameLabel = 'Name' }) {
  const f = (k) => (e) => set({ ...v, [k]: e.target.value });
  return (
    <>
      <div className="grid2">
        <div><label>{nameLabel}</label><input value={v.name || ''} maxLength={120} onChange={f('name')} /></div>
        <div><label>GSTIN <span className="muted small">(optional)</span></label>
          <input className="mono" value={v.gstin || ''} maxLength={15} placeholder="29ABCDE1234F1Z5"
            onChange={(e) => {
              const g = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '');
              const st = INDIAN_STATES.find(([c]) => c === g.slice(0, 2));
              set({ ...v, gstin: g, ...(g.length >= 2 && st ? { stateCode: st[0], state: st[1] } : {}) });
            }} />
        </div>
      </div>
      <label>Address</label>
      <textarea rows={2} value={v.address || ''} maxLength={300} onChange={f('address')} />
      <div className="grid3">
        <div><label>State</label>
          <select value={v.stateCode || ''} onChange={(e) => { const st = INDIAN_STATES.find(([c]) => c === e.target.value); set({ ...v, stateCode: st?.[0] || '', state: st?.[1] || '' }); }}>
            <option value="">Select state</option>
            {INDIAN_STATES.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}
          </select>
        </div>
        <div><label>Email</label><input type="email" value={v.email || ''} maxLength={120} onChange={f('email')} /></div>
        <div><label>Phone</label><input value={v.phone || ''} maxLength={20} onChange={f('phone')} /></div>
      </div>
    </>
  );
}

export function InvoiceTable({ items, showClient }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  async function dl(inv) {
    setBusy(inv._id); setError('');
    try { await downloadFile(`/invoices/${inv._id}/pdf`, `${inv.number.replace(/\//g, '-')}.pdf`); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(null); }
  }
  if (!items.length) return <p className="muted">No invoices yet. An invoice is created automatically each time funds are added to a wallet.</p>;
  return (
    <>
      {error && <Alert>{error}</Alert>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Invoice no.</th><th>Date</th>{showClient && <th>Client</th>}<th className="num">Taxable</th><th className="num">GST</th><th className="num">Total</th><th></th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i._id}>
                <td className="mono small nowrap strong">{i.number}</td>
                <td className="small nowrap">{fmtDay(i.issuedAt)}</td>
                {showClient && <td><div className="strong">{i.buyerName}</div><div className="small muted mono">{i.owner}</div></td>}
                <td className="num nowrap">{inr(i.taxable)}</td>
                <td className="num nowrap"><div>{inr(i.gst)}</div><div className="small muted">{i.gstType}</div></td>
                <td className="num nowrap strong">{inr(i.total)}</td>
                <td className="row-actions"><button className="secondary sm" disabled={busy === i._id} onClick={() => dl(i)}>{busy === i._id ? 'Preparing…' : '⬇ PDF'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
