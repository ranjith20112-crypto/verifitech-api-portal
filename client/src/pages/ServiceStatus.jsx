import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { STATUS_INFO, LEVEL_INFO, fmtWhen, serviceMessage } from '../serviceStatus.jsx';

// <input type="datetime-local"> works in local time without a zone
const toLocalInput = (d) => {
  if (!d) return '';
  const x = new Date(d);
  const pad = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
const isPast = (d) => !!d && new Date(d).getTime() <= Date.now();

const TEMPLATES = [
  { level: 'maintenance', title: 'Scheduled maintenance', message: 'Some verifications will be unavailable during scheduled maintenance. We will be back shortly. Thank you for your patience.' },
  { level: 'warning', title: 'Service disruption', message: 'Some verifications are facing issues from the government / partner source. Our team is working on it. Checks that fail are not charged.' },
  { level: 'resolved', title: 'All services restored', message: 'The earlier issue has been fixed and all verifications are working normally again.' },
];

/** Super admin: announcement for all clients + status of each verification (slow / down / maintenance). */
export default function ServiceStatus() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('/admin/service-status').then(setData).catch((e) => setError(e.message)); }, []);

  const a = data?.announcement;
  const setA = (patch) => setData((d) => ({ ...d, announcement: { ...d.announcement, ...patch } }));
  const setSvc = (product, patch) => setData((d) => ({ ...d, services: d.services.map((s) => (s.product === product ? { ...s, ...patch } : s)) }));

  const save = async (override) => {
    const body = override || data;
    setError(''); setMsg('');
    const past = body.services.filter((s) => s.status !== 'ok' && isPast(s.until));
    if (past.length) return setError(`"Expected back by" time has already passed for: ${past.map((s) => s.label).join(', ')}. Pick a future time, or clear it to keep the notice on until you change it.`);
    if (body.announcement.active && isPast(body.announcement.endsAt)) return setError('Announcement "Hide automatically after" time has already passed, so it would not show. Pick a future time or clear it.');
    setBusy(true);
    try {
      const r = await api('/admin/service-status', {
        announcement: { ...body.announcement, endsAt: body.announcement.endsAt || null },
        services: body.services.map(({ product, status, note, until, block }) => ({ product, status, note, until: until || null, block })),
      }, 'PUT');
      setData(r);
      setMsg('Saved. Clients see the change within a minute.');
      window.dispatchEvent(new Event('status:changed'));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const allOk = () => save({ ...data, services: data.services.map((s) => ({ ...s, status: 'ok', note: '', until: null, block: false })) });

  if (!data) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  const issues = data.services.filter((s) => s.status !== 'ok' && !isPast(s.until));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Service status &amp; announcements</h1>
          <p className="muted page-sub">Tell clients when a verification is slow, not working or under maintenance. It shows as a banner in their portal and in the API at <code>GET /v1/status</code>.</p>
        </div>
        <div className="actions">
          {issues.length > 0 && <button className="secondary" onClick={allOk} disabled={busy}>Mark all as working</button>}
          <button onClick={() => save()} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {msg && <Alert kind="ok">{msg}</Alert>}

      <section className="card">
        <div className="card-head">
          <h2>Announcement banner</h2>
          <label className={`test-toggle pay-toggle${a.active ? ' on' : ''}`} style={{ margin: 0 }}>
            <input type="checkbox" checked={a.active} onChange={(e) => setA({ active: e.target.checked })} />
            <span className="switch" aria-hidden="true" />
            {a.active ? 'Showing to clients' : 'Hidden'}
          </label>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>Shown at the top of every client's portal. Clients can close it; it shows again if you change the message.</p>
        <div className="status-templates">
          <span className="muted small">Quick fill:</span>
          {TEMPLATES.map((t) => <button key={t.title} type="button" className="secondary sm" onClick={() => setA({ ...t })}>{t.title}</button>)}
        </div>
        <div className="grid3">
          <div>
            <label htmlFor="an-level">Type</label>
            <select id="an-level" value={a.level} onChange={(e) => setA({ level: e.target.value })}>
              {Object.entries(LEVEL_INFO).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="an-title">Title <span className="muted">(optional)</span></label>
            <input id="an-title" maxLength={120} value={a.title} onChange={(e) => setA({ title: e.target.value })} placeholder="Scheduled maintenance" />
          </div>
          <div>
            <label htmlFor="an-ends">Hide automatically after <span className="muted">(optional)</span></label>
            <input id="an-ends" type="datetime-local" min={toLocalInput(new Date())} value={toLocalInput(a.endsAt)} onChange={(e) => setA({ endsAt: fromLocalInput(e.target.value) })} />
            {isPast(a.endsAt) && <div className="small st-past">⚠ This time has passed. The banner is hidden.</div>}
          </div>
        </div>
        <label htmlFor="an-msg">Message</label>
        <textarea id="an-msg" className="status-textarea" rows={3} maxLength={1000} value={a.message} onChange={(e) => setA({ message: e.target.value })}
          placeholder="e.g. PAN verification will be under maintenance on 5 Dec from 11 pm to 1 am." />
        <div className="muted small" style={{ textAlign: 'right' }}>{a.message.length}/1000</div>
        {a.message && (
          <>
            <div className="nav-label" style={{ padding: '8px 0 6px' }}>Preview</div>
            <div className={`announce-banner ${a.level}`} style={{ borderRadius: 'var(--radius-sm)' }}>
              <span className="announce-icon" aria-hidden>{LEVEL_INFO[a.level]?.icon}</span>
              <div className="announce-text">{a.title && <strong>{a.title}. </strong>}{a.message}</div>
            </div>
          </>
        )}
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <h2>Verification status</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          Any service not set to <strong>Working</strong> shows a notice on its page and a tag in the client's menu. <strong>Block new checks</strong> (for Not working or Under maintenance) refuses new <em>live</em> checks with a clear message and HTTP 503, and nothing is charged. Test mode keeps returning sample data. When the "back by" time passes, the service goes back to Working on its own.
        </p>
        <div className="table-wrap">
          <table className="status-table">
            <thead><tr><th>Verification</th><th>Status</th><th>Note for clients</th><th>Expected back by</th><th>Block new checks</th></tr></thead>
            <tbody>
              {data.services.map((s) => {
                const canBlock = s.status === 'down' || s.status === 'maintenance';
                return (
                  <tr key={s.product} className={s.status !== 'ok' && !isPast(s.until) ? `st-row ${s.status}` : ''}>
                    <td><div className="strong">{s.label}</div>
                      {s.status !== 'ok' && isPast(s.until) && <div className="small st-past">⚠ Back-by time has passed, so clients see Working. Pick a future time or clear it.</div>}</td>
                    <td>
                      <select value={s.status} aria-label={`${s.label} status`} onChange={(e) => setSvc(s.product, { status: e.target.value, ...(e.target.value === 'ok' ? { note: '', until: null, block: false } : {}), ...(e.target.value === 'slow' ? { block: false } : {}) })}>
                        {Object.entries(STATUS_INFO).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                      </select>
                    </td>
                    <td><input value={s.note} maxLength={300} disabled={s.status === 'ok'} aria-label={`${s.label} note`} placeholder={s.status === 'ok' ? '' : 'e.g. Source website is down'} onChange={(e) => setSvc(s.product, { note: e.target.value })} /></td>
                    <td><div className="st-when">
                      <input type="datetime-local" min={toLocalInput(new Date())} value={toLocalInput(s.until)} disabled={s.status === 'ok'} aria-label={`${s.label} expected back by`} onChange={(e) => setSvc(s.product, { until: fromLocalInput(e.target.value) })} />
                      {s.until && s.status !== 'ok' && <button type="button" className="ghost sm" title="No end time: notice stays until you change it" onClick={() => setSvc(s.product, { until: null })}>Clear</button>}
                    </div></td>
                    <td className="nowrap">
                      <label className="check-row" style={{ margin: 0, opacity: canBlock ? 1 : 0.45 }}>
                        <input type="checkbox" checked={canBlock && s.block} disabled={!canBlock} onChange={(e) => setSvc(s.product, { block: e.target.checked })} />
                        Block
                      </label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {issues.length > 0 && (
          <>
            <div className="nav-label" style={{ padding: '14px 0 6px' }}>What clients see now</div>
            {issues.map((s) => <div key={s.product} className={`svc-banner ${s.status}`}>{serviceMessage(s.label, s)}</div>)}
          </>
        )}
        <div className="form-actions">
          <button onClick={() => save()} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          {data.updatedAt && <span className="muted small" style={{ alignSelf: 'center' }}>Last saved {fmtWhen(data.updatedAt)}{data.updatedBy ? ` by ${data.updatedBy}` : ''}</span>}
        </div>
      </section>
    </>
  );
}
