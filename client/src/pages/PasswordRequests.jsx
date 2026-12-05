import { PasswordRequestList } from '../components/passwordRequests.jsx';

/** Super admin: client owners who used "Forgot password" on the login page. */
export default function PasswordRequests() {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Password requests</h1>
          <p className="muted page-sub">Client owners who clicked "Forgot password" on the login page. Set a new password and share it with them. (Sub users' requests go to their account owner.)</p>
        </div>
      </div>
      <section className="card">
        <PasswordRequestList base="/admin/password-requests" minLength={6} emptyText="No password requests waiting." />
      </section>
    </>
  );
}
