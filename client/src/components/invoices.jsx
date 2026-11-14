import { useState } from 'react';
import { api, downloadFile, fmtDay, fmtDate, inr, friendly } from '../api.js';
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

const enc = encodeURIComponent;
/** Compose links that open the user's own mail service with everything filled in. */
function composeLinks({ to, cc, subject, body }) {
  return {
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${enc(to)}${cc ? `&cc=${enc(cc)}` : ''}&su=${enc(subject)}&body=${enc(body)}`,
    outlook: `https://outlook.office.com/mail/deeplink/compose?to=${enc(to)}${cc ? `&cc=${enc(cc)}` : ''}&subject=${enc(subject)}&body=${enc(body)}`,
    mailto: `mailto:${to.split(/[,;\s]+/).filter(Boolean).map(enc).join(',')}?${cc ? `cc=${enc(cc)}&` : ''}subject=${enc(subject)}&body=${enc(body)}`,
  };
}

function EmailInvoice({ inv, onClose, onSent, mailReady }) {
  const [to, setTo] = useState(inv.buyerEmail || '');
  const [cc, setCc] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState('');
  const subject = `Invoice ${inv.number}`;
  const body = `Dear ${inv.buyerName || 'Customer'},\n\n${message.trim() || `Please find attached invoice ${inv.number} dated ${fmtDay(inv.issuedAt)} for ${inr(inv.total)}.`}\n\nInvoice: ${inv.number}\nDate: ${fmtDay(inv.issuedAt)}\nAmount: ${inr(inv.total)}\n\nThank you.`;
  const fileName = `${inv.number.replace(/\//g, '-')}.pdf`;

  // Download the PDF (to attach by hand) and open the chosen mail service with everything filled in
  async function openIn(kind) {
    setError(''); setOpened('');
    const links = composeLinks({ to: to.trim(), cc: cc.trim(), subject, body });
    const win = kind === 'mailto' ? null : window.open('about:blank', '_blank'); // open now so pop-up blockers allow it
    try { await downloadFile(`/invoices/${inv._id}/pdf`, fileName); }
    catch (e) { setError(friendly(e)); }
    if (kind === 'mailto') window.location.href = links.mailto;
    else if (win) win.location.href = links[kind];
    else window.open(links[kind], '_blank');
    setOpened(kind);
  }

  async function send(e) {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await api(`/invoices/${inv._id}/email`, { to, cc, message }); onSent(r.invoice, to); }
    catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="em-title" onClick={(e) => e.stopPropagation()}>
        <div className="card-head"><h2 id="em-title">Email invoice {inv.number}</h2><button className="ghost" aria-label="Close" onClick={onClose}>✕</button></div>
        <p className="muted small">{inv.buyerName} · {inr(inv.total)}</p>
        <form onSubmit={send}>
          <label htmlFor="em-to">To</label>
          <input id="em-to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@example.com (separate several with commas)" autoFocus />
          {!inv.buyerEmail && <div className="hint muted">This client has no billing email saved. Type one, or ask them to add it under Usage statements → Billing details.</div>}
          <label htmlFor="em-cc">CC <span className="muted small">(optional)</span></label>
          <input id="em-cc" value={cc} onChange={(e) => setCc(e.target.value)} placeholder="accounts@yourcompany.com" />
          <label htmlFor="em-msg">Message <span className="muted small">(optional)</span></label>
          <textarea id="em-msg" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)}
            placeholder={`Please find attached invoice ${inv.number} for ${inr(inv.total)}.`} />
          <div className="open-in">
            <div className="small strong">Open in your email</div>
            <div className="open-in-row">
              <button type="button" className="secondary" disabled={!to.trim()} onClick={() => openIn('gmail')}><span className="oi-logo gmail" aria-hidden>M</span> Gmail</button>
              <button type="button" className="secondary" disabled={!to.trim()} onClick={() => openIn('outlook')}><span className="oi-logo outlook" aria-hidden>O</span> Outlook</button>
              <button type="button" className="secondary" disabled={!to.trim()} onClick={() => openIn('mailto')}>✉ Email app</button>
            </div>
            <div className="hint muted">Opens a new email with To, subject and message filled in, and downloads <strong>{fileName}</strong>. Attach that file (📎) before sending.</div>
          </div>
          {opened && <Alert kind="ok">{opened === 'gmail' ? 'Gmail' : opened === 'outlook' ? 'Outlook' : 'Your email app'} opened and the PDF was downloaded. Attach <strong>{fileName}</strong> from your Downloads folder, then click Send there.</Alert>}
          <div className="form-actions">
            <button disabled={busy || !to.trim() || !mailReady} title={mailReady ? '' : 'Automatic sending needs email (SMTP) settings on the server'}>{busy ? 'Sending…' : '✉ Send automatically (PDF attached)'}</button>
            <button type="button" className="secondary" onClick={onClose}>Close</button>
          </div>
          {!mailReady && <div className="hint muted">Automatic sending isn't set up yet. Use Gmail / Outlook above, or add the SMTP settings to enable it.</div>}
        </form>
        {error && <Alert>{error}</Alert>}
      </div>
    </div>
  );
}

export function InvoiceTable({ items, showClient, canEmail, mailReady, onChanged }) {
  const [emailing, setEmailing] = useState(null);
  const [sentMsg, setSentMsg] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  async function dl(inv) {
    setBusy(inv._id); setError('');
    try { await downloadFile(`/invoices/${inv._id}/pdf`, `${inv.number.replace(/\//g, '-')}.pdf`); }
    catch (e) { setError(friendly(e)); }
    finally { setBusy(null); }
  }
  const sent = (inv, to) => { setEmailing(null); setSentMsg(`Invoice ${inv.number} emailed to ${to}.`); onChanged?.(); };
  if (!items.length) return <p className="muted">No invoices yet. An invoice is created automatically each time funds are added to a wallet.</p>;
  return (
    <>
      {error && <Alert>{error}</Alert>}
      {sentMsg && <Alert kind="ok">{sentMsg}</Alert>}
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
                <td className="row-actions">
                  <button className="secondary sm" disabled={busy === i._id} onClick={() => dl(i)}>{busy === i._id ? 'Preparing…' : '⬇ PDF'}</button>
                  {canEmail && <button className="secondary sm" onClick={() => { setSentMsg(''); setEmailing(i); }}
                    title={i.lastEmail ? `Last sent to ${i.lastEmail.to} on ${fmtDate(i.lastEmail.at)}` : 'Not emailed yet'}>✉ Email{i.emailCount ? ' ✓' : ''}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {emailing && <EmailInvoice inv={emailing} mailReady={mailReady} onClose={() => setEmailing(null)} onSent={sent} />}
    </>
  );
}
