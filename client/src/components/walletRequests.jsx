import { fmtDate, inr } from '../api.js';

export const REQ_STATUS = {
  pending: { label: 'Pending review', pill: 'pending' },
  approved: { label: 'Approved', pill: 'verified' },
  rejected: { label: 'Rejected', pill: 'failed' },
};

export function RequestStatus({ status, postpaid }) {
  if (postpaid && status === 'approved') return <span className="pill live-pill" title="Added instantly because Postpaid is on">Added (postpaid)</span>;
  const s = REQ_STATUS[status] || REQ_STATUS.pending;
  return <span className={`pill ${s.pill}`}>{s.label}</span>;
}

/** Client view: their own top-up requests. */
export function MyRequests({ items }) {
  if (!items.length) return <p className="muted">No top-up requests yet.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Requested</th><th className="num">Amount</th><th>Reference</th><th>Status</th><th>Details</th></tr></thead>
        <tbody>
          {items.map((r) => (
            <tr key={r._id}>
              <td className="small nowrap">{fmtDate(r.createdAt)}</td>
              <td className="num nowrap">{inr(r.amount)}</td>
              <td className="small">{r.reference || '—'}</td>
              <td><RequestStatus status={r.status} postpaid={r.postpaid} /></td>
              <td className="small">
                {r.status === 'pending' && <span className="muted">Waiting for administrator</span>}
                {r.status === 'approved' && <>Added to wallet on {fmtDate(r.reviewedAt)}{r.postpaid && <span className="muted"> · to be billed</span>}</>}
                {r.status === 'rejected' && <>Reason: {r.reason || '—'}</>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
