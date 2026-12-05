import { useEffect, useState } from 'react';
import { api, friendly, fmtDate } from '../api.js';
import { Alert, CopyButton } from '../components/ui.jsx';
import { SERVICE_LIST } from '../services.js';
import { PasswordRequestList } from '../components/passwordRequests.jsx';

const USER_RE = /^[a-zA-Z0-9._-]{3,30}$/;

// What a sub user may see and use, besides the verifications
const PERMS = [
  ['canViewWallet', 'View wallet', 'Balance and transactions (only if the wallet is shown to this account).'],
  ['canViewAllHistory', 'See all account history', 'Off: they see only the checks they ran themselves.'],
  ['canManageKeys', 'Manage API keys', 'Create and revoke the account\'s developer API keys.'],
];

function Toggle({ on, onChange, label, hint, disabled }) {
  return (
    <label className={`test-toggle pay-toggle svc-row${on ? ' on' : ''}`}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
      <span className="svc-label">{label}{hint && <div className="muted small" style={{ fontWeight: 400 }}>{hint}</div>}</span>
      <span className={`pill ${on ? 'verified' : 'failed'}`}>{on ? 'On' : 'Off'}</span>
    </label>
  );
}

/** Permission + verification switches for one sub user. value = { canViewWallet, canViewAllHistory, canManageKeys, disabledProducts: Set } */
function PermissionEditor({ value, onChange, ownerDisabled }) {
  const services = SERVICE_LIST.filter(([p]) => !ownerDisabled.includes(p)); // only what the account itself can use
  const off = value.disabledProducts;
  const setOff = (next) => onChange({ ...value, disabledProducts: next });
  const toggleSvc = (p) => { const n = new Set(off); if (n.has(p)) n.delete(p); else n.add(p); setOff(n); };
  const onCount = services.filter(([p]) => !off.has(p)).length;
  return (
    <>
      <h3 style={{ margin: '14px 0 6px' }}>Access</h3>
      <div className="svc-list">
        {PERMS.map(([k, label, hint]) => <Toggle key={k} on={!!value[k]} label={label} hint={hint} onChange={(v) => onChange({ ...value, [k]: v })} />)}
      </div>
      <h3 style={{ margin: '14px 0 6px' }}>Verifications</h3>
      <div className="svc-bulk">
        <span className="small strong">{onCount} of {services.length} enabled</span>
        <button type="button" className="secondary sm" onClick={() => setOff(new Set([...off].filter((p) => !services.some(([s]) => s === p))))}>Enable all</button>
        <button type="button" className="secondary sm" onClick={() => setOff(new Set([...off, ...services.map(([p]) => p)]))}>Disable all</button>
      </div>
      {services.length === 0 ? <p className="muted small">No verifications are enabled for this account.</p> : (
        <div className="svc-list">
          {services.map(([p, label]) => <Toggle key={p} on={!off.has(p)} label={label} onChange={() => toggleSvc(p)} />)}
        </div>
      )}
    </>
  );
}

const toPayload = (v) => ({ canViewWallet: !!v.canViewWallet, canViewAllHistory: !!v.canViewAllHistory, canManageKeys: !!v.canManageKeys, disabledProducts: [...v.disabledProducts] });
const fromSub = (s) => ({ canViewWallet: s.canViewWallet, canViewAllHistory: s.canViewAllHistory, canManageKeys: s.canManageKeys, disabledProducts: new Set(s.disabledProducts || []) });

function CreateSubUser({ base, ownerDisabled, full, onCreated }) {
  const empty = { name: '', username: '', password: '' };
  const emptyPerms = { canViewWallet: false, canViewAllHistory: false, canManageKeys: false, disabledProducts: new Set() };
  const [f, setF] = useState(empty);
  const [perms, setPerms] = useState(emptyPerms);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const ok = f.name.trim().length >= 2 && USER_RE.test(f.username) && f.password.length >= 8 && f.password.length <= 128;

  async function submit(e) {
    e.preventDefault();
    if (!ok || busy || full) return;
    setBusy(true); setError(''); setDone(null);
    try {
      const s = await api(base, { ...f, name: f.name.trim(), ...toPayload(perms) });
      setDone({ name: s.name, username: s.username, password: f.password });
      setF(empty); setPerms(emptyPerms);
      onCreated();
    } catch (err) { setError(friendly(err)); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <form onSubmit={submit}>
        <div className="grid3">
          <div><label htmlFor="sn">Name <span className="req">*</span></label><input id="sn" maxLength={60} value={f.name} onChange={set('name')} placeholder="e.g. Priya (Operations)" /></div>
          <div><label htmlFor="su">Username <span className="req">*</span></label><input id="su" autoComplete="off" value={f.username} onChange={set('username')} placeholder="e.g. priya.ops" /></div>
          <div><label htmlFor="sp">Password <span className="req">*</span></label><input id="sp" type="text" autoComplete="new-password" maxLength={128} value={f.password} onChange={set('password')} placeholder="At least 8 characters" /></div>
        </div>
        {f.username && !USER_RE.test(f.username) && <div className="hint err">Username: 3–30 letters, numbers, . _ -</div>}
        <PermissionEditor value={perms} onChange={setPerms} ownerDisabled={ownerDisabled} />
        <div className="form-actions"><button disabled={!ok || busy || full}>{busy ? 'Creating…' : 'Create sub user'}</button></div>
      </form>
      {error && <Alert>{error}</Alert>}
      {done && (() => {
        const details = `Name: ${done.name}\nLogin: ${window.location.origin}/login\nUsername: ${done.username}\nPassword: ${done.password}`;
        return (
          <div className="alert ok">
            <strong>Sub user created.</strong> Send these login details to them:
            <pre className="creds">{details}</pre>
            <CopyButton text={details} label="Copy login details" />
          </div>
        );
      })()}
    </div>
  );
}

function EditSubUser({ base, sub, ownerDisabled, onClose, onSaved }) {
  const [perms, setPerms] = useState(() => fromSub(sub));
  const [name, setName] = useState(sub.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  async function save() {
    setBusy(true); setError('');
    try { await api(`${base}/${sub._id}`, { name: name.trim(), ...toPayload(perms) }, 'PATCH'); onSaved(`Access saved for ${sub.username}.`); }
    catch (e) { setError(friendly(e)); setBusy(false); }
  }
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="se-title" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h2 id="se-title">Access · {sub.username}</h2>
          <button className="ghost" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <label htmlFor="se-name">Name</label>
        <input id="se-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <PermissionEditor value={perms} onChange={setPerms} ownerDisabled={ownerDisabled} />
        {error && <Alert>{error}</Alert>}
        <div className="form-actions">
          <button onClick={save} disabled={busy || name.trim().length < 2}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function ResetSubPassword({ base, sub, onDone, onCancel }) {
  const [p, setP] = useState('');
  const [error, setError] = useState('');
  async function save(e) {
    e.preventDefault();
    try { await api(`${base}/${sub._id}`, { password: p }, 'PATCH'); onDone(`Password changed for ${sub.username}`); }
    catch (err) { setError(friendly(err)); }
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <input autoFocus type="text" placeholder="New password (8+ chars)" maxLength={128} value={p} onChange={(e) => setP(e.target.value)} />
      <button className="sm" disabled={p.length < 8}>Save</button>
      <button type="button" className="secondary sm" onClick={onCancel}>Cancel</button>
      {error && <span className="hint err">{error}</span>}
    </form>
  );
}

/** Short summary of what a sub user may do, for the table. */
function accessSummary(s, ownerDisabled) {
  const total = SERVICE_LIST.filter(([p]) => !ownerDisabled.includes(p)).length;
  const on = SERVICE_LIST.filter(([p]) => !ownerDisabled.includes(p) && !(s.disabledProducts || []).includes(p)).length;
  return [
    `${on}/${total} verifications`,
    s.canViewWallet ? 'Wallet' : null,
    s.canViewAllHistory ? 'All history' : 'Own history',
    s.canManageKeys ? 'API keys' : null,
  ].filter(Boolean);
}

/**
 * Lists, creates and edits the sub users of one client account.
 * base = '/sub-users' (client owner) or '/users/:id/sub-users' (super admin).
 */
export function SubUserManager({ base, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [editing, setEditing] = useState(null);
  const [resetId, setResetId] = useState(null);

  const load = () => api(base).then(setData).catch((e) => setError(friendly(e)));
  useEffect(() => { load(); }, [base]);
  const changed = (m) => { if (m) setMsg(m); setError(''); load(); onChanged?.(); };

  async function toggle(s) {
    setMsg(''); setError('');
    try { await api(`${base}/${s._id}`, { active: !s.active }, 'PATCH'); changed(`${s.username} ${s.active ? 'disabled' : 'enabled'}`); }
    catch (e) { setError(friendly(e)); }
  }
  async function remove(s) {
    if (!window.confirm(`Delete sub user "${s.username}"? The checks they ran stay in the account's history.`)) return;
    setMsg(''); setError('');
    try { await api(`${base}/${s._id}`, undefined, 'DELETE'); changed(`${s.username} deleted`); }
    catch (e) { setError(friendly(e)); }
  }

  if (!data) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  const ownerDisabled = data.ownerDisabledProducts || [];
  const full = data.items.length >= data.limit;

  return (
    <>
      <section className="card">
        <h2>Create sub user</h2>
        <p className="muted small">A sub user logs in with their own username and password and works on this account: checks are charged to this account's wallet. Choose what they can see and use. ({data.items.length} of {data.limit} used)</p>
        {full && <Alert>The limit of {data.limit} sub users is reached. Delete one to add another.</Alert>}
        <CreateSubUser base={base} ownerDisabled={ownerDisabled} full={full} onCreated={() => changed()} />
      </section>
      <section className="card" style={{ marginTop: 16 }}>
        <h2>Sub users</h2>
        {error && <Alert>{error}</Alert>}
        {msg && <Alert kind="ok">{msg}</Alert>}
        {data.items.length === 0 ? <p className="muted">No sub users yet. Create one above.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Username</th><th>Status</th><th>Access</th><th className="num">Checks</th><th></th></tr></thead>
              <tbody>
                {data.items.map((s) => (
                  <tr key={s._id}>
                    <td><div className="strong">{s.name || '—'}</div><div className="small muted">Last login: {s.lastLoginAt ? fmtDate(s.lastLoginAt) : 'never'}</div></td>
                    <td className="mono small nowrap">{s.username}</td>
                    <td><span className={`pill ${s.active ? 'verified' : 'failed'}`}>{s.active ? 'Active' : 'Disabled'}</span></td>
                    <td className="small">{accessSummary(s, ownerDisabled).map((t) => <div key={t}>{t}</div>)}</td>
                    <td className="num">{s.checks}</td>
                    <td>
                      {resetId === s._id ? (
                        <ResetSubPassword base={base} sub={s} onCancel={() => setResetId(null)} onDone={(m) => { setResetId(null); setMsg(m); }} />
                      ) : (
                        <div className="row-actions">
                          <button className="sm" onClick={() => setEditing(s)}>Access</button>
                          <button className="secondary sm" onClick={() => setResetId(s._id)}>Password</button>
                          <button className="secondary sm" onClick={() => toggle(s)}>{s.active ? 'Disable' : 'Enable'}</button>
                          <button className="secondary sm danger" onClick={() => remove(s)}>Delete</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editing && <EditSubUser base={base} sub={editing} ownerDisabled={ownerDisabled} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); changed(m); }} />}
    </>
  );
}

/** Client owner: manage their own sub users (shown when the super admin has switched sub users on). */
export default function SubUsers() {
  const [enabled, setEnabled] = useState(null);
  useEffect(() => { api('/sub-users').then((d) => setEnabled(d.enabled)).catch(() => setEnabled(false)); }, []);
  return (
    <>
      <div className="page-head"><h1>Sub users</h1></div>
      {enabled === null && <p className="muted">Loading…</p>}
      {enabled === false && (
        <section className="card">
          <h2>Add team members to your account</h2>
          <p className="muted">Sub users let your team log in with their own username and password. You choose what each one can use: which verifications, whether they see the wallet, the full history and the API keys.</p>
          <div className="alert err">Sub users are not enabled for your account yet. Contact your administrator to switch them on.</div>
        </section>
      )}
      <section className="card" style={{ marginBottom: 16 }}>
        <h2>Password requests</h2>
        <p className="muted small">Sub users who clicked "Forgot password" on the login page. Set a new password and share it with them.</p>
        <PasswordRequestList base="/password-requests" minLength={8} emptyText="No password requests from your sub users." />
      </section>
      {enabled && <SubUserManager base="/sub-users" />}
    </>
  );
}
