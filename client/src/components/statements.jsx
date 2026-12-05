import { useEffect, useState } from 'react';
import { api, downloadFile, fmtDate, fmtDay, friendly, inr } from '../api.js';
import { Alert } from './ui.jsx';

const n = (v) => (v || 0).toLocaleString('en-IN');
const period = (s) => (s.fromDay === s.toDay ? fmtDay(s.fromDay) : `${fmtDay(s.fromDay)} – ${fmtDay(s.toDay)}`);
const file = (s, ext) => `${s.number.replace(/\//g, '-')}.${ext}`;

// Saved statements download by id; live usage downloads by period
const fileUrl = (s, ext) => (s.live ? `/statements/usage/${ext}?from=${s.fromDay}&to=${s.toDay}${s.ownerParam ? `&owner=${encodeURIComponent(s.ownerParam)}` : ''}` : `/statements/${s._id}/${ext}`);
async function download(s, ext, setError) {
  setError('');
  try { await downloadFile(fileUrl(s, ext), file(s, ext)); } catch (e) { setError(e.message); }
}

// ---------- Periods (India time, YYYY-MM-DD) ----------
const ymd = (d) => d.toISOString().slice(0, 10);
export const istToday = () => ymd(new Date(Date.now() + 330 * 60_000));
const shift = (day, days) => ymd(new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000));
/** [from, to] for a named period. Weeks run Monday–Sunday; current periods end today. */
export function periodRange(key) {
  const today = istToday();
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const [y, m] = today.split('-').map(Number);
  switch (key) {
    case 'today': return [today, today];
    case 'yesterday': { const d = shift(today, -1); return [d, d]; }
    case 'week': return [shift(today, -dow), today];
    case 'lastweek': return [shift(today, -dow - 7), shift(today, -dow - 1)];
    case 'month': return [ymd(new Date(Date.UTC(y, m - 1, 1))), today];
    case 'lastmonth': return [ymd(new Date(Date.UTC(y, m - 2, 1))), ymd(new Date(Date.UTC(y, m - 1, 0)))];
    default: return [today, today];
  }
}
export const PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month']];
const periodKey = (from, to) => PERIODS.find(([k]) => { const [a, b] = periodRange(k); return a === from && b === to; })?.[0];

/** Preset buttons (Today, This week, …) plus From / To dates. value = { from, to }. */
export function PeriodPicker({ value, onChange, idPrefix = 'pp', hideDates }) {
  const active = periodKey(value.from, value.to);
  return (
    <>
      <div className="quick-amts period-presets" role="group" aria-label="Period">
        {PERIODS.map(([k, label]) => (
          <button key={k} type="button" className={`sm ${active === k ? '' : 'secondary'}`} aria-pressed={active === k}
            onClick={() => { const [from, to] = periodRange(k); onChange({ ...value, from, to }); }}>{label}</button>
        ))}
      </div>
      {!hideDates && (
        <div className="grid2" style={{ marginTop: 4 }}>
          <div><label htmlFor={`${idPrefix}-from`}>From</label><input id={`${idPrefix}-from`} type="date" value={value.from} max={value.to || istToday()} onChange={(e) => onChange({ ...value, from: e.target.value })} required /></div>
          <div><label htmlFor={`${idPrefix}-to`}>To</label><input id={`${idPrefix}-to`} type="date" value={value.to} min={value.from || undefined} max={istToday()} onChange={(e) => onChange({ ...value, to: e.target.value })} required /></div>
        </div>
      )}
    </>
  );
}

/** Per service: price per check, checks done and total deducted. Services with 0 checks are left out. */
export function CountsTable({ s }) {
  const rows = s.counts.filter((c) => c.total > 0);
  if (!rows.length) return <p className="muted">No checks in this period.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Service</th><th className="num">Price per check</th><th className="num">Checks done</th><th className="num">Total deducted</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.type}>
              <td className="strong">{c.name}</td>
              <td className="num">{c.perCheck == null ? '—' : inr(c.perCheck)}</td>
              <td className="num">{n(c.total)}</td>
              <td className="num strong">{inr(c.amount)}</td>
            </tr>
          ))}
          <tr className="total-row"><td className="strong">Total</td><td /><td className="num strong">{n(s.total)}</td><td className="num strong">{inr(s.amount)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

/** Counts + downloads + every check, for a saved statement or live usage. */
function StatementBody({ s, setError }) {
  const showBy = s.items.some((it) => it.by); // who ran each check, when sub users ran some
  return (
    <>
      <p className="muted small" style={{ marginTop: 0 }}>{s.clientName} · {period(s)}{s.note && <> · {s.note}</>}</p>
      <CountsTable s={s} />
      <div className="form-actions">
        <button className="sm" onClick={() => download(s, 'pdf', setError)}>Download PDF</button>
        <button className="secondary sm" onClick={() => download(s, 'csv', setError)}>Download Excel (CSV)</button>
      </div>
      <h3 style={{ marginTop: 20 }}>All checks ({n(s.total)})</h3>
      {s.truncated && <p className="muted small">Showing the first {n(s.items.length)}. Download the PDF or CSV for the full list.</p>}
      {s.items.length === 0 ? <p className="muted">No checks in this period.</p> : (
        <div className="table-wrap st-items">
          <table>
            <thead><tr><th className="num">#</th><th>Date &amp; time</th><th>Service</th><th>Reference</th><th>Result</th><th>Via</th>{showBy && <th>By</th>}<th className="num">Amount</th></tr></thead>
            <tbody>
              {s.items.map((it, i) => (
                <tr key={it._id}>
                  <td className="num muted small">{i + 1}</td>
                  <td className="small nowrap">{fmtDate(it.at)}</td>
                  <td>{it.service}</td>
                  <td className="mono small">{it.reference}</td>
                  <td className="small">{it.result}</td>
                  <td className="small muted">{it.source}</td>
                  {showBy && <td className="small">{it.by || <span className="muted">Owner</span>}</td>}
                  <td className="num small">{inr(it.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Full statement: counts + every check. */
function StatementModal({ id, onClose }) {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api(`/statements/${id}`).then(setS).catch((e) => setError(friendly(e))); }, [id]);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-labelledby="st-title" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h2 id="st-title">{s ? `Statement ${s.number}` : 'Statement'}</h2>
          <button className="ghost" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {error && <Alert>{error}</Alert>}
        {!s && !error && <p className="muted">Loading…</p>}
        {s && <StatementBody s={s} setError={setError} />}
      </div>
    </div>
  );
}

/** List of statements. onDelete is passed on the admin page only. */
export function StatementList({ items, showClient, onDelete }) {
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  if (!items.length) return <p className="muted">No statements yet.{showClient ? '' : ' Your administrator will share your usage statements here.'}</p>;
  return (
    <>
      {error && <Alert>{error}</Alert>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Statement</th>{showClient && <th>Client</th>}<th>Period</th><th>Checks</th><th className="num">Total</th><th className="num">Amount</th><th></th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s._id}>
                <td><div className="strong mono small">{s.number}</div><div className="muted small">{fmtDay(s.createdAt)}</div></td>
                {showClient && <td><div className="strong">{s.clientName}</div><div className="muted small">{s.owner}</div></td>}
                <td className="small nowrap">{period(s)}</td>
                <td className="small">{s.counts.filter((c) => c.total).map((c) => `${c.name.replace(' verification', '').replace(' screening', '')} ${n(c.total)}`).join(' · ') || <span className="muted">None</span>}</td>
                <td className="num strong">{n(s.total)}</td>
                <td className="num strong">{inr(s.amount)}</td>
                <td className="nowrap">
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <button className="sm" onClick={() => setOpen(s._id)}>View</button>
                    <button className="secondary sm" onClick={() => download(s, 'pdf', setError)}>PDF</button>
                    {onDelete && <button className="secondary sm danger" onClick={() => onDelete(s)} aria-label={`Delete ${s.number}`}>Delete</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && <StatementModal id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Live usage for any period (not saved). Clients see their own; the admin passes owner. */
export function UsageView({ owner, initial = 'today' }) {
  const [p, setP] = useState(() => { const [from, to] = periodRange(initial); return { from, to }; });
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!p.from || !p.to || p.from > p.to) return;
    let gone = false;
    setLoading(true); setError('');
    api(`/statements/usage?from=${p.from}&to=${p.to}${owner ? `&owner=${encodeURIComponent(owner)}` : ''}`)
      .then((d) => { if (!gone) setS({ ...d, ownerParam: owner }); })
      .catch((e) => { if (!gone) { setS(null); setError(friendly(e)); } })
      .finally(() => { if (!gone) setLoading(false); });
    return () => { gone = true; };
  }, [p.from, p.to, owner]);
  return (
    <>
      <PeriodPicker value={p} onChange={setP} idPrefix={`uv-${owner || 'me'}`} />
      {error && <Alert>{error}</Alert>}
      {!s && loading && <p className="muted">Loading…</p>}
      {s && (
        <div style={{ marginTop: 12, opacity: loading ? 0.6 : 1 }}>
          <div className="usage-total"><span className="muted small">{period(s)}</span><strong>{n(s.total)}</strong><span className="muted small">check{s.total === 1 ? '' : 's'} · {inr(s.amount)} deducted</span></div>
          <StatementBody s={s} setError={setError} />
        </div>
      )}
    </>
  );
}
