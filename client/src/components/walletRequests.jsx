export const REQ_STATUS = {
  pending: { label: 'Waiting', pill: 'pending' },
  approved: { label: 'Added', pill: 'verified' },
  rejected: { label: 'Rejected', pill: 'failed' },
};

export function RequestStatus({ status, postpaid }) {
  if (postpaid && status === 'approved') return <span className="pill live-pill" title="Added instantly (old Postpaid mode)">Added (postpaid)</span>;
  const s = REQ_STATUS[status] || REQ_STATUS.pending;
  return <span className={`pill ${s.pill}`}>{s.label}</span>;
}
