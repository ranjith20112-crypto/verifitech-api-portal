
import { useEffect, useState } from 'react';
import { api, friendly } from '../api.js';
import { Alert } from '../components/ui.jsx';
import { TYPE_NAMES } from './AdminDashboard.jsx';

const VENDOR_TYPE_NAMES = { ...TYPE_NAMES, BANK_BULK: 'Bulk bank verification' };

/** Super admin: which outside API (vendor) runs each verification, and whether its keys are set. */
function ApiVendors({ report }) {
  if (!report) return null;
  return (
    <>
    <section className="card" id="vendors">
      <h2>Verification → vendor</h2>
      <div className="table-wrap">
        <table className="compact vendor-table">
          <thead><tr><th>Verification</th><th>Vendor</th><th>API called</th></tr></thead>
          <tbody>
            {Object.entries(report.byType).map(([t, x]) => (
              <tr key={t}>
                <td className="strong">{VENDOR_TYPE_NAMES[t] || t}</td>
                <td><span className="vendor-chip">{x.vendorName}</span>{x.also.length > 0 && <span className="muted small"> + {x.also.join(', ')}</span>}</td>
                <td className="mono small">{x.api}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
    <section className="card" style={{ marginTop: 16 }}>
      <h2>Vendor status</h2>
      <div className="table-wrap">
        <table className="compact vendor-table">
          <thead><tr><th>Vendor</th><th>Status</th><th>Environment</th><th>Server</th><th>Settings (environment variables)</th></tr></thead>
          <tbody>
            {report.vendors.map((v) => (
              <tr key={v.key}>
                <td><a href={v.website} target="_blank" rel="noreferrer" className="strong">{v.name}</a><div className="muted small">{v.types.map((t) => VENDOR_TYPE_NAMES[t] || t).join(', ')}</div></td>
                <td>{v.configured ? <span className="pill verified">Configured</span> : <span className="pill failed">Keys missing</span>}</td>
                <td>{v.environment === 'Live' ? <span className="pill live-pill">Live</span> : <span className="pill pending">{v.environment}</span>}</td>
                <td className="mono small">{v.host || '—'}</td>
                <td className="small">{v.env.map((e) => <span key={e.name} className={`env-chip ${e.set ? 'set' : ''}`} title={e.set ? 'Set' : 'Not set (default used)'}>{e.name}</span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
    </>
  );
}

/** Super admin page: which outside API (vendor) each verification runs on, and whether its keys are set. */
export default function Vendors() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/admin/stats/vendors').then(setReport).catch((e) => setError(friendly(e))); }, []);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>API vendors</h1>
          <p className="muted page-sub">The outside API each verification runs on. Only you see this; clients never see vendor names. Keys are never shown, only whether they are set.</p>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {!report && !error && <p className="muted">Loading…</p>}
      <ApiVendors report={report} />
    </>
  );
}
