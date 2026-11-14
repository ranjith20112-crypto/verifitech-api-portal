import { fmtDate, inr } from '../api.js';

const TYPE = {
  credit: { label: 'Added', sign: '+', tone: 'pos' },
  refund: { label: 'Refund', sign: '+', tone: 'pos' },
  charge: { label: 'Charge', sign: '−', tone: 'neg' },
  debit: { label: 'Deducted', sign: '−', tone: 'neg' },
};

/** Super admin: a client's wallet transactions. */
export function TxnTable({ txns, showBy }) {
  if (!txns.length) return <p className="muted">No transactions yet.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Date</th><th>Type</th><th>Description</th><th className="num">Amount</th><th className="num">Balance</th>{showBy && <th>By</th>}</tr></thead>
        <tbody>
          {txns.map((t) => {
            const m = TYPE[t.type] || TYPE.charge;
            return (
              <tr key={t._id}>
                <td className="small nowrap">{fmtDate(t.createdAt)}</td>
                <td><span className={`txn-type ${m.tone}`}>{m.label}</span></td>
                <td>{t.description || '—'}</td>
                <td className={`num nowrap amt ${m.tone}`}>{m.sign}{inr(t.amount)}</td>
                <td className="num nowrap">{inr(t.balanceAfter)}</td>
                {showBy && <td className="small">{t.by || '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
