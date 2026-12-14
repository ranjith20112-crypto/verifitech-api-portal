import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Brand, ProductOf } from '../components/ui.jsx';

// Public pages (no login): Terms & Conditions and Privacy Policy.
// Company name, address, email and phone come from the invoice seller settings (GET /api/legal).
const UPDATED = '2 December 2026';

function useCompany() {
  const [c, setC] = useState({ companyName: 'Verifitech' });
  useEffect(() => {
    fetch('/api/legal').then((r) => (r.ok ? r.json() : null)).then((d) => d && setC(d)).catch(() => {});
  }, []);
  return c;
}

function Contact({ c }) {
  return (
    <address className="legal-contact">
      <strong>{c.companyName}</strong>
      {c.address && <><br />{c.address}</>}
      {c.email && <><br />Email: <a href={`mailto:${c.email}`}>{c.email}</a></>}
      {c.phone && <><br />Phone: {c.phone}</>}
    </address>
  );
}

function Shell({ title, children }) {
  useEffect(() => { document.title = `${title} · Tech eVerify`; window.scrollTo(0, 0); }, [title]);
  return (
    <div className="legal-page">
      <header className="legal-head">
        <Link to="/" aria-label="Tech eVerify home"><Brand /></Link>
        <nav>
          <Link to="/terms">Terms &amp; Conditions</Link>
          <Link to="/privacy">Privacy Policy</Link>
          <Link to="/login">Sign in</Link>
        </nav>
      </header>
      <article className="legal-body card">
        <h1>{title}</h1>
        <p className="muted small">Last updated: {UPDATED}</p>
        {children}
      </article>
      <ProductOf />
    </div>
  );
}

export function Terms() {
  const c = useCompany();
  const co = c.companyName;
  return (
    <Shell title="Terms & Conditions">
      <p>These Terms &amp; Conditions ("Terms") govern your use of Tech eVerify, the identity and business verification portal and developer API (the "Service") operated by <strong>{co}</strong> ("we", "us"). By creating or using an account, an API key or the Service, you ("Client", "you") agree to these Terms on behalf of yourself and the organisation you represent.</p>

      <h2>1. The Service</h2>
      <p>The Service lets you check details such as PAN, Aadhaar (through DigiLocker or validation), bank accounts (penny drop), GSTIN, driving licences, Voter IDs, passport applications, sanctions lists, credit reports and court records, through the web portal and the developer API. Results come from government sources and licensed third-party verification partners. We pass on what those sources return; we do not create or change the underlying records.</p>

      <h2>2. Accounts and API keys</h2>
      <ul>
        <li>Accounts are created by us. You must keep your username, password and API keys secret, and you are responsible for all activity under them.</li>
        <li>Test keys (<code>vt_test_…</code>) and Test mode return sample data and are free. Live keys (<code>vt_live_…</code>) check real records and are billed.</li>
        <li>Tell us at once if you suspect a key or login has been misused. We may revoke keys or suspend access to protect the Service or other users.</li>
      </ul>

      <h2>3. Your obligations: consent and lawful use</h2>
      <ul>
        <li>You must have a <strong>lawful purpose</strong> and, where the law requires it, the <strong>informed consent</strong> of the person whose details you check, before you submit those details. This includes consent under the Digital Personal Data Protection Act, 2023 and, for Aadhaar, the Aadhaar Act, 2016 and UIDAI rules.</li>
        <li>You are the data fiduciary for the personal data you submit; we process it on your behalf to provide the Service.</li>
        <li>You must not use the Service to stalk, harass, profile or discriminate against anyone, to build databases for resale, to check people without a valid reason, or for any unlawful purpose.</li>
        <li>You must not resell or share access, try to break or overload the Service, get around rate limits, or submit data you have no right to use.</li>
        <li>Bank account checks send ₹1 to the account. Do not check the same account repeatedly: banks may block it.</li>
      </ul>

      <h2>4. Prices, wallet and refunds</h2>
      <ul>
        <li>The Service is prepaid. Each completed live check is deducted from your account balance at your price per check, as shown in the portal. Bulk bank verification is charged per account (price × number of rows) when the file is uploaded.</li>
        <li>A check is <strong>completed</strong> when the source answers, whatever the result: verified, not found, invalid or a possible match are all charged.</li>
        <li>Only checks that <strong>fail because of an error</strong> (our server, a partner or a bank being unavailable, or a timeout) are refunded to your balance automatically.</li>
        <li>Requests rejected before running (invalid input, insufficient balance, rate limit, test data on a live key) are not charged.</li>
        <li>Recharges are added after payment is confirmed. Unused balance is not refundable in cash unless we agree in writing. Taxes (GST) apply as shown on invoices.</li>
        <li>We may change prices with notice in the portal; changes apply to checks run after the change.</li>
      </ul>

      <h2>5. Accuracy and availability</h2>
      <ul>
        <li>Results depend on government and partner sources, which can be incomplete, out of date or temporarily unavailable. We do not guarantee that any result is accurate or complete, or that the Service will be uninterrupted.</li>
        <li>A verification result is one input to your decision. You remain responsible for your own onboarding, credit, hiring or compliance decisions.</li>
        <li>A bank penny drop confirms that an account exists at the bank and who holds it; banks may ignore the branch part of the IFSC.</li>
      </ul>

      <h2>6. Data and confidentiality</h2>
      <p>How we handle personal data is described in our <Link to="/privacy">Privacy Policy</Link>. You must keep the results you receive confidential, protect them with reasonable security, and use them only for the purpose for which consent was given.</p>

      <h2>7. Intellectual property</h2>
      <p>The Service, the portal, documentation and the Tech eVerify name and logo belong to {co}. You get a limited, non-transferable right to use them during your subscription. You keep the rights to the data you submit.</p>

      <h2>8. Limitation of liability</h2>
      <p>To the extent permitted by law, we are not liable for indirect, incidental or consequential losses, or for losses caused by inaccurate source data, partner outages, or your use of results. Our total liability for any claim is limited to the amount you paid for the checks concerned in the three months before the claim.</p>

      <h2>9. Indemnity</h2>
      <p>You will compensate us for claims, penalties and costs arising from data you submitted without a lawful basis or consent, or from your breach of these Terms or applicable law.</p>

      <h2>10. Suspension and termination</h2>
      <p>We may suspend or close an account that breaches these Terms, is used unlawfully, or puts the Service at risk. You may stop using the Service at any time. Sections 3, 4, 6, 8, 9 and 11 continue after termination.</p>

      <h2>11. Governing law</h2>
      <p>These Terms are governed by the laws of India. Courts {c.state ? <>in {c.state}</> : 'at the place of our registered office'} have exclusive jurisdiction.</p>

      <h2>12. Changes</h2>
      <p>We may update these Terms. The date at the top shows the latest version; continued use after a change means you accept it.</p>
{/* 
      <h2>13. Contact</h2>
      <Contact c={c} /> */}
    </Shell>
  );
}

export function Privacy() {
  const c = useCompany();
  const co = c.companyName;
  return (
    <Shell title="Privacy Policy">
      <p>This Privacy Policy explains how <strong>{co}</strong> ("we", "us") collects, uses and protects personal data in Tech eVerify, our verification portal and developer API (the "Service"). It is written to meet the Information Technology Act, 2000 and its rules, and the Digital Personal Data Protection Act, 2023 ("DPDP Act").</p>

      <h2>1. Whose data we handle</h2>
      <ul>
        <li><strong>Clients and their users:</strong> name, username, business name and address, GSTIN, email, phone, login activity, API key details, wallet and invoice records.</li>
        <li><strong>People being verified</strong> (submitted by our Clients): for example PAN, Aadhaar number, name, date of birth, mobile or email for DigiLocker, bank account number and IFSC, GSTIN, licence, Voter ID or passport file number, and the result returned for that check.</li>
      </ul>
      <p>For people being verified, the Client is the data fiduciary and decides why the data is checked; we act as their data processor. Clients must have a lawful purpose and consent before submitting anyone's details.</p>

      <h2>2. How we use personal data</h2>
      <ul>
        <li>To run the verification you ask for and show you the result.</li>
        <li>To keep a history of checks, usage statements and invoices, and to bill your account.</li>
        <li>To secure the Service: authentication, fraud and misuse prevention, rate limiting and audit logs.</li>
        <li>To meet legal, tax and regulatory obligations.</li>
      </ul>
      <p>We do not sell personal data and do not use it for advertising.</p>

      <h2>3. Sharing</h2>
      <ul>
        <li><strong>Verification sources:</strong> the details needed for a check are sent to the relevant government source or licensed verification partner (for example for PAN, DigiLocker, bank penny drop, GST, transport, election, passport, credit bureau, sanctions and court records), only to perform that check.</li>
        <li><strong>Service providers:</strong> hosting, database, email and payment providers that help us run the Service, under confidentiality obligations.</li>
        <li><strong>Authorities:</strong> when required by law, court order or a lawful request from a government agency.</li>
      </ul>

      <h2>4. What we store</h2>
      <ul>
        <li>Aadhaar numbers and PANs are stored <strong>masked</strong> in history (for example only the last 4 digits of Aadhaar). Photos and documents returned by DigiLocker are not stored.</li>
        <li>Bank account numbers are stored in full so Clients can match results to their records.</li>
        <li>Credit report PDFs are stored only so the Client who ran the check can download them.</li>
      </ul>

      <h2>5. Retention</h2>
      <p>We keep verification history and billing records for as long as the Client's account is active and as required for tax and legal purposes (generally up to 8 years for financial records), then delete or anonymise them. A Client may ask us to delete verification records earlier where the law allows.</p>

      <h2>6. Security</h2>
      <p>Data is sent over encrypted connections (HTTPS). Passwords are stored as one-way hashes, API keys are stored hashed and shown only once, access is limited by role, and partner credentials are kept on the server only. No system is completely secure; if a breach affects personal data, we will notify affected Clients and the Data Protection Board of India as the DPDP Act requires.</p>

      <h2>7. Your rights</h2>
      <p>Under the DPDP Act you may ask to access a summary of your personal data, correct or update it, have it erased where it is no longer needed, withdraw consent, and nominate someone to act for you. If you were verified by one of our Clients, please contact that Client first, as they decide how your data is used; we will help them respond. You can also contact our Grievance Officer below.</p>

      <h2>8. Cookies and storage</h2>
      <p>The portal uses your browser's local storage only to keep you signed in and to remember settings such as dismissed notices. We do not use advertising or tracking cookies.</p>

      <h2>9. Children</h2>
      <p>The Service is for businesses. Clients must not submit a child's personal data unless the law permits it and verifiable parental consent has been obtained.</p>

      <h2>10. Changes</h2>
      <p>We may update this Policy. The date at the top shows the latest version.</p>

      <h2>11. Grievance Officer and contact</h2>
      <p>Questions, requests and complaints about personal data can be sent to our Grievance Officer. We acknowledge complaints within 24 hours and aim to resolve them within 15 days.</p>
      {/* <Contact c={c} />
      <p className="muted small">See also our <Link to="/terms">Terms &amp; Conditions</Link>.</p>
    */}
    </Shell>
  );
}
