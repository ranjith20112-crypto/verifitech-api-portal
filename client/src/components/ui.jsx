import { useState } from 'react';

// Sanctions results read differently: VERIFIED = clear, NOT_VERIFIED = possible match
const SANCTION_LABEL = { VERIFIED: ['verified', 'CLEAR'], NOT_VERIFIED: ['failed', 'POSSIBLE MATCH'] };
// CIBIL: VERIFIED = report with a score, NOT_VERIFIED = no credit history
const CIBIL_LABEL = { VERIFIED: ['verified', 'REPORT'], NOT_VERIFIED: ['pending', 'NO HISTORY'] };
// GST: VERIFIED = active GSTIN, NOT_VERIFIED = cancelled / suspended / not found
const GST_LABEL = { VERIFIED: ['verified', 'ACTIVE'], NOT_VERIFIED: ['failed', 'NOT ACTIVE'] };
// BANK: VERIFIED = valid account, NOT_VERIFIED = invalid account
const BANK_LABEL = { VERIFIED: ['verified', 'VALID'], NOT_VERIFIED: ['failed', 'INVALID'] };
// DL: VERIFIED = active licence, NOT_VERIFIED = expired / suspended / not found
const DL_LABEL = { VERIFIED: ['verified', 'ACTIVE'], NOT_VERIFIED: ['failed', 'NOT ACTIVE'] };
// COURT_SEARCH / LEGAL_CHECK: VERIFIED = clear, NOT_VERIFIED = cases / matches found, PENDING = legal check running
const COURT_LABEL = { VERIFIED: ['verified', 'CLEAR'], NOT_VERIFIED: ['pending', 'CASES FOUND'], PENDING: ['pending', 'IN PROGRESS'] };
// AADHAAR_VAL also uses FOUND / NOT FOUND
// VOTER: VERIFIED = on the electoral roll, NOT_VERIFIED = not found
const VOTER_LABEL = { VERIFIED: ['verified', 'FOUND'], NOT_VERIFIED: ['failed', 'NOT FOUND'] };
export function StatusPill({ status, type }) {
  const [cls, label] = (type === 'SANCTIONS' && SANCTION_LABEL[status]) || ((type === 'COURT_SEARCH' || type === 'LEGAL_CHECK') && COURT_LABEL[status]) || ((type === 'CIBIL' || type === 'CIBIL_PDF') && CIBIL_LABEL[status]) || (type === 'GST' && GST_LABEL[status]) || (type === 'BANK' && BANK_LABEL[status]) || (type === 'DL' && DL_LABEL[status]) || ((type === 'VOTER' || type === 'PASSPORT' || type === 'AADHAAR_VAL') && VOTER_LABEL[status]) || [String(status).toLowerCase(), String(status).replace('_', ' ')];
  return <span className={`pill ${cls}`}>{label}</span>;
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

/** Full Aadhaar details (Aadhaar DigiLocker module). */
export function AadhaarResult({ d, nameMatch }) {
  const photo = d.photo_base64
    ? (d.photo_base64.startsWith('data:') ? d.photo_base64 : `data:image/jpeg;base64,${d.photo_base64}`)
    : null;
  const addr = d.address && typeof d.address === 'object' ? Object.values(d.address).filter(Boolean).join(', ') : d.address;
  const nm = nameMatch && NAME_MATCH[nameMatch];
  return (
    <div className="result ok">
      <div className="badge">✔ Aadhaar verified {nm && <span className={`pill ${nm.tone}`} style={{ marginLeft: 8 }}>{nm.label}</span>}</div>
      <div className="profile">
        {photo && <img alt="Photo from Aadhaar" src={photo} />}
        <dl>
          <Field label="Name">{d.name}</Field>
          <Field label="Aadhaar">{d.masked_aadhaar}</Field>
          <Field label="Date of birth">{d.dob}</Field>
          <Field label="Gender">{d.gender}</Field>
          {d.care_of && <Field label="Care of">{d.care_of}</Field>}
          <Field label="Address">{addr}</Field>
        </dl>
      </div>
    </div>
  );
}

/** Picks the card for a verified result: full details, or status only. r = response from /aadhaar/fetch */
export function AadhaarOutcome({ r }) {
  if (r?.view !== 'status' && r?.data) return <AadhaarResult d={r.data} nameMatch={r.summary?.name_match} />;
  return <AadhaarVerified s={r?.summary} />;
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
      <img src="/veverify-logo.png" alt="VeVerify" />
      <span className="portal-tag">API Portal</span>
    </div>
  );
}

/** "VeVerify · A product of Verifitech" credit line. */
export function ProductOf({ className = '' }) {
  return (
    <p className={`product-of ${className}`}>
      <strong>VeVerify</strong> · A product of{' '}
      <a href="https://verifitech.com" target="_blank" rel="noopener noreferrer">Verifitech</a> © {new Date().getFullYear()}
      <span className="legal-links"> · <a href="/terms">Terms &amp; Conditions</a> · <a href="/privacy">Privacy Policy</a></span>
    </p>
  );
}

/** "₹6 per check" badge for a verification page. Free in test mode; hidden until the price is known. */
export function PriceTag({ wallet, type, testMode }) {
  if (testMode) return <span className="price-tag test">Free in test mode</span>;
  const p = wallet?.prices?.[type];
  if (p == null) return null;
  return (
    <span className="price-tag" title="Charged from your account for each completed check. Failed checks are refunded.">
      <strong>{p === 0 ? 'Free' : `₹${p.toLocaleString('en-IN', { minimumFractionDigits: p % 1 ? 2 : 0, maximumFractionDigits: 2 })}`}</strong>{p === 0 ? '' : ' per check'}
    </span>
  );
}

/** DD-MM-YYYY typed by the user → 'YYYY-MM-DD', or '' when it isn't a real past date. */
export function dobToIso(v) {
  const m = String(v || '').match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return '';
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso && t < Date.now() && +m[3] >= 1900 ? iso : '';
}

/** Date of birth as a text box: digits only, dashes added as you type (DD-MM-YYYY). */
export function DobInput({ id, value, onChange }) {
  const format = (raw) => {
    const d = raw.replace(/\D/g, '').slice(0, 8);
    return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('-');
  };
  return (
    <>
      <input id={id} type="text" inputMode="numeric" autoComplete="off" maxLength={10} placeholder="DD-MM-YYYY" value={value} onChange={(e) => onChange(format(e.target.value))} />
      {value.length === 10 && !dobToIso(value) && <div className="hint err">Enter a real date of birth as DD-MM-YYYY, e.g. 15-01-1990</div>}
    </>
  );
}
