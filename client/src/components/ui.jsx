import { useState } from 'react';

export function StatusPill({ status }) {
  return <span className={`pill ${String(status).toLowerCase()}`}>{String(status).replace('_', ' ')}</span>;
}

export function Alert({ kind = 'err', children }) {
  return <div className={`alert ${kind}`} role={kind === 'err' ? 'alert' : 'status'}>{children}</div>;
}

export function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ignore */ }
  };
  return <button type="button" className="secondary sm" onClick={copy}>{done ? 'Copied ✓' : label}</button>;
}

export function Spinner() { return <span className="spinner" aria-hidden />; }

export function Field({ label, children }) {
  return <><dt>{label}</dt><dd>{children || '—'}</dd></>;
}

export function PanResult({ r }) {
  return (
    <div className={`result ${r.verified ? 'ok' : 'bad'}`}>
      <div className="badge">{r.verified ? '✔ PAN verified' : '✘ No record found for this PAN'}</div>
      {r.verified && (
        <dl>
          <Field label="Name">{r.name}</Field>
          <Field label="Date of birth">{r.dob}</Field>
          <Field label="Category">{r.category}</Field>
          <Field label="Aadhaar linked">{r.aadhaar_linked == null ? '' : r.aadhaar_linked ? 'Yes' : 'No'}</Field>
          <Field label="Aadhaar">{r.aadhaar_number}</Field>
        </dl>
      )}
    </div>
  );
}

const NAME_MATCH = {
  match: { label: 'Name matches', tone: 'verified' },
  partial: { label: 'Name partly matches', tone: 'pending' },
  mismatch: { label: 'Name does not match', tone: 'failed' },
};

/** Verified Aadhaar: only the result, the masked number and a name check. No address, DOB or photo. */
export function AadhaarVerified({ s }) {
  const nm = s?.name_match && NAME_MATCH[s.name_match];
  return (
    <div className="aadhaar-card ok">
      <div className="ac-icon" aria-hidden>✔</div>
      <div className="ac-body">
        <div className="ac-title">Aadhaar card verified</div>
        <div className="ac-sub">Confirmed through DigiLocker (UIDAI).</div>
        <div className="ac-meta">
          {s?.masked_aadhaar && <span>Aadhaar <span className="mono">{s.masked_aadhaar}</span></span>}
          {nm && <span className={`pill ${nm.tone}`}>{nm.label}</span>}
        </div>
      </div>
    </div>
  );
}

export function AadhaarNotVerified({ reason }) {
  return (
    <div className="aadhaar-card bad">
      <div className="ac-icon" aria-hidden>✘</div>
      <div className="ac-body">
        <div className="ac-title">Aadhaar card not verified</div>
        {reason && <div className="ac-sub">{reason}</div>}
      </div>
    </div>
  );
}

export function Brand({ size = 'md' }) {
  return (
    <div className={`brandmark ${size}`}>
      <img src="/verifitech-logo.svg" alt="Verifitech" />
      <span className="portal-tag">API Portal</span>
    </div>
  );
}
