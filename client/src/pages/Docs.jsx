import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { CopyButton } from '../components/ui.jsx';
import { buildCollection, buildEnvironment, download } from '../postman.js';

function Code({ children, lang }) {
  return (
    <div className="code">
      <div className="code-bar"><span>{lang}</span><CopyButton text={children} /></div>
      <pre><code>{children}</code></pre>
    </div>
  );
}

function Tabs({ tabs }) {
  const [i, setI] = useState(0);
  return (
    <div className="tabs">
      <div className="tab-row" role="tablist">
        {tabs.map((t, n) => (
          <button key={t.label} role="tab" aria-selected={i === n} className={i === n ? 'on' : ''} onClick={() => setI(n)}>{t.label}</button>
        ))}
      </div>
      <Code lang={tabs[i].lang}>{tabs[i].code}</Code>
    </div>
  );
}

function Endpoint({ method, path, children }) {
  return <div className="endpoint"><span className="method">{method}</span><code>{path}</code>{children}</div>;
}

const TOC = [
  ['overview', 'Overview'], ['auth', 'Authentication'], ['modes', 'Test & live'], ['billing', 'Billing'], ['pan', 'PAN verification'],
  ['aadhaar', 'Aadhaar (DigiLocker)'], ['aadhaar-pan', 'Aadhaar → PAN check'], ['sanctions', 'Sanctions screening'], ['cibil', 'CIBIL credit report'], ['postman', 'Test with Postman'], ['sandbox', 'Sandbox test data'], ['limits', 'Rate limits'], ['errors', 'Errors'], ['checklist', 'Go-live checklist'],
];

export default function Docs() {
  const [base, setBase] = useState('http://localhost:5000');
  useEffect(() => { api('/health').then((h) => h.apiBase && setBase(h.apiBase)).catch(() => {}); }, []);
  const B = base.replace(/\/$/, '');
  const [L, setL] = useState(65); // this client's API rate limit (set by the administrator)
  useEffect(() => { api('/keys/limit').then((r) => r.perMin && setL(r.perMin)).catch(() => {}); }, []);

  const pan = {
    curl: `curl -X POST ${B}/v1/pan/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"pan":"ABCDE1234F"}'`,
    node: `// Node.js 18+ (built-in fetch). Run on your server, never in the browser.
const res = await fetch('${B}/v1/pan/verify', {
  method: 'POST',
  headers: {
    'X-API-Key': process.env.VERIFITECH_API_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ pan: 'ABCDE1234F' }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.verified ? \`Verified: \${data.name}\` : 'No record for this PAN');`,
    python: `import os, requests

res = requests.post(
    "${B}/v1/pan/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"pan": "ABCDE1234F"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print("Verified:", data["name"]) if data["verified"] else print("No record for this PAN")`,
  };

  const aadhaarInit = {
    curl: `curl -X POST ${B}/v1/aadhaar/init \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "uid": "LOAN-48213",
    "mobile": "9876543210",
    "redirectionUrl": "https://yourapp.com/kyc/done"
  }'`,
    node: `const res = await fetch('${B}/v1/aadhaar/init', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    firstName: 'Asha',
    lastName: 'Verma',
    mobile: '9876543210',                          // or emailId
    redirectionUrl: 'https://yourapp.com/kyc/done' // where the customer returns
  }),
});
const { transaction_id, kyc_url } = await res.json();
// 1. Save transaction_id against your customer record
// 2. Redirect the customer (or send them) to kyc_url`,
    python: `res = requests.post(
    "${B}/v1/aadhaar/init",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={
        "firstName": "Asha",
        "lastName": "Verma",
        "mobile": "9876543210",                        # or emailId
        "redirectionUrl": "https://yourapp.com/kyc/done",
    },
    timeout=30,
)
data = res.json()
transaction_id, kyc_url = data["transaction_id"], data["kyc_url"]
# Save transaction_id, then send the customer to kyc_url`,
  };

  const aadhaarFetch = {
    curl: `curl -X POST ${B}/v1/aadhaar/fetch \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"transaction_id":"999123456789012342"}'`,
    node: `// Poll every ~5 s after the customer returns, for up to ~2 minutes
async function waitForAadhaar(transactionId) {
  for (let i = 0; i < 24; i++) {
    const res = await fetch('${B}/v1/aadhaar/fetch', {
      method: 'POST',
      headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction_id: transactionId }),
    });
    const r = await res.json();
    if (!res.ok) throw new Error(\`\${r.error.code}: \${r.error.message}\`);
    if (r.status === 'verified') return r.data;          // name, dob, gender, address, masked_aadhaar…
    if (r.status === 'failed') throw new Error(r.error.message);
    await new Promise((s) => setTimeout(s, (r.retry_after || 5) * 1000)); // pending
  }
  throw new Error('Customer has not completed DigiLocker yet');
}`,
    python: `import time

def wait_for_aadhaar(transaction_id):
    for _ in range(24):  # ~2 minutes
        res = requests.post(
            "${B}/v1/aadhaar/fetch",
            headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
            json={"transaction_id": transaction_id},
            timeout=30,
        )
        r = res.json()
        if not res.ok:
            raise Exception(f"{r['error']['code']}: {r['error']['message']}")
        if r["status"] == "verified":
            return r["data"]
        if r["status"] == "failed":
            raise Exception(r["error"]["message"])
        time.sleep(r.get("retry_after", 5))  # pending
    raise Exception("Customer has not completed DigiLocker yet")`,
  };

  const aadhaarPan = {
    curl: `curl -X POST ${B}/v1/aadhaar-pan/check \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"aadhaar":"499118665246"}'`,
    node: `const res = await fetch('${B}/v1/aadhaar-pan/check', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ aadhaar: '499118665246' }), // 12 digits, spaces allowed
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.verified ? \`PAN linked: \${data.masked_pan}\` : 'No PAN linked to this Aadhaar');`,
    python: `res = requests.post(
    "${B}/v1/aadhaar-pan/check",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"aadhaar": "499118665246"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print("PAN linked:", data["masked_pan"]) if data["verified"] else print("No PAN linked to this Aadhaar")`,
  };

  const sanctions = {
    curl: `curl -X POST ${B}/v1/sanctions/screen \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Hafiz Muhammad Saeed","type":"individual","dob":"1950"}'`,
    node: `const res = await fetch('${B}/v1/sanctions/screen', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: 'Hafiz Muhammad Saeed', // person or company name
    type: 'individual',           // optional: individual | entity
    dob: '1950',                  // optional: year or YYYY-MM-DD, cuts false alarms
  }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
if (data.result === 'possible_match') {
  // Send for manual review: a hit is not proof on its own
  console.log(\`\${data.hit_count} possible match(es):\`, data.hits.map((h) => \`\${h.source} \${h.listed_name} (\${h.score})\`));
} else {
  console.log('Clear: not on UN, OFAC or EU lists');
}`,
    python: `res = requests.post(
    "${B}/v1/sanctions/screen",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"name": "Hafiz Muhammad Saeed", "type": "individual", "dob": "1950"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
if data["result"] == "possible_match":
    for h in data["hits"]:  # send for manual review
        print(h["source"], h["listed_name"], h["score"])
else:
    print("Clear: not on UN, OFAC or EU lists")`,
  };

  const cibil = {
    curl: `curl -X POST ${B}/v1/cibil/report \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"fullname":"Rahul Kumar","pan":"ABCDE1234F","gender":"male","mobile":"9876543210"}'`,
    node: `const res = await fetch('${B}/v1/cibil/report', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ fullname: 'Rahul Kumar', pan: 'ABCDE1234F', gender: 'male', mobile: '9876543210' }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log('Score:', data.credit_score ?? 'no credit history', data.summary);`,
    python: `res = requests.post(
    "${B}/v1/cibil/report",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"fullname": "Rahul Kumar", "pan": "ABCDE1234F", "gender": "male", "mobile": "9876543210"},
    timeout=90,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print("Score:", data["credit_score"], data["summary"])`,
  };

  const cibilPdf = {
    curl: `curl -X POST ${B}/v1/cibil/pdf \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"fullname":"Rahul Kumar","pan":"ABCDE1234F","gender":"male","mobile":"9876543210"}'

# then download the PDF with the same key
curl -o report.pdf -H "X-API-Key: $VERIFITECH_API_KEY" "<report_pdf_url from the response>"`,
    node: `const res = await fetch('${B}/v1/cibil/pdf', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ fullname: 'Rahul Kumar', pan: 'ABCDE1234F', gender: 'male', mobile: '9876543210' }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
if (data.report_pdf_url) {
  const pdf = await fetch(data.report_pdf_url, { headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY } });
  require('fs').writeFileSync('report.pdf', Buffer.from(await pdf.arrayBuffer()));
}`,
    python: `res = requests.post(
    "${B}/v1/cibil/pdf",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"fullname": "Rahul Kumar", "pan": "ABCDE1234F", "gender": "male", "mobile": "9876543210"},
    timeout=90,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
if data["report_pdf_url"]:
    pdf = requests.get(data["report_pdf_url"], headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]}, timeout=60)
    open("report.pdf", "wb").write(pdf.content)`,
  };

  const tabs = (o) => [
    { label: 'cURL', lang: 'bash', code: o.curl },
    { label: 'Node.js', lang: 'javascript', code: o.node },
    { label: 'Python', lang: 'python', code: o.python },
  ];

  return (
    <div className="docs">
      <aside className="docs-toc">
        <div className="nav-label">On this page</div>
        {TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </aside>

      <article className="docs-body">
        <h1 id="overview">Integration guide</h1>
        <p className="lead">Add PAN, Aadhaar, Aadhaar → PAN, sanctions screening and CIBIL credit reports to your own website, app or back office with a few HTTPS calls.</p>
        <div className="steps">
          <div><span>1</span><p>Create a <strong>test</strong> key on <Link to="/keys">API Keys</Link></p></div>
          <div><span>2</span><p>Build against the free sandbox</p></div>
          <div><span>3</span><p>Switch to a <strong>live</strong> key for production</p></div>
        </div>
        <dl className="kv">
          <dt>Base URL</dt><dd><code>{B}</code></dd>
          <dt>Format</dt><dd>JSON request and response bodies, UTF-8</dd>
          <dt>Rate limit</dt><dd>{L} requests per minute per key (HTTP 429 above that). See <a href="#limits">Rate limits</a></dd>
        </dl>

        <h2 id="auth">Authentication</h2>
        <p>Send your key in the <code>X-API-Key</code> header on every request. <code>Authorization: Bearer &lt;key&gt;</code> also works.</p>
        <Code lang="http">{`X-API-Key: vt_test_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json`}</Code>
        <div className="callout warn">
          <strong>Keep keys on your server.</strong> Call this API from your backend only. Never put a key in website JavaScript or a mobile app: anyone could copy it and run checks billed to you. If a key leaks, revoke it on the API Keys page and create a new one.
        </div>

        <h2 id="modes">Test &amp; live keys</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th></th><th>Test key <code>vt_test_…</code></th><th>Live key <code>vt_live_…</code></th></tr></thead>
            <tbody>
              <tr><td className="strong">Data</td><td>Fixed sample data</td><td>Real government records</td></tr>
              <tr><td className="strong">Cost</td><td>Free</td><td>Billed per completed check</td></tr>
              <tr><td className="strong">Shows in History</td><td>No</td><td>Yes, tagged <span className="src-tag">API</span></td></tr>
              <tr><td className="strong">Response field</td><td><code>"mode": "test"</code></td><td><code>"mode": "live"</code></td></tr>
            </tbody>
          </table>
        </div>
        <p className="muted small">The endpoints, request fields and response shapes are identical in both modes, so the only change when you go live is the key.</p>
        <div className="callout">New accounts start in <strong>Test mode</strong>. Your administrator switches the account to <strong>Live mode</strong>; until then, live keys can't be created or used. The sandbox test PANs and Aadhaar numbers below are refused in live mode (HTTP 400 <code>TEST_DATA_ON_LIVE</code>, not charged).</div>

        <h2 id="billing">Billing</h2>
        <p>Live calls are billed to your account, the same as checks run in the portal. Your administrator recharges the account and shares <Link to="/statements">usage statements</Link> with the number of checks per service.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Call</th><th>Charged?</th></tr></thead>
          <tbody>
            <tr><td><code>/v1/pan/verify</code></td><td>Yes, per completed check (also when <code>verified</code> is <code>false</code>)</td></tr>
            <tr><td><code>/v1/aadhaar/init</code></td><td>Yes, one charge per Aadhaar verification</td></tr>
            <tr><td><code>/v1/aadhaar-pan/check</code></td><td>Yes, per completed check (also when <code>verified</code> is <code>false</code>)</td></tr>
            <tr><td><code>/v1/sanctions/screen</code></td><td>Yes, per completed screening (clear or possible match)</td></tr>
            <tr><td><code>/v1/cibil/report</code></td><td>Yes, per report returned (also when there is no credit history)</td></tr>
            <tr><td><code>/v1/cibil/pdf</code></td><td>Yes, per report returned. Downloading the PDF afterwards is free.</td></tr>
            <tr><td><code>/v1/aadhaar/fetch</code></td><td>No, poll as often as needed (within the rate limit)</td></tr>
            <tr><td>Invalid input (HTTP 400)</td><td>No, rejected before charging</td></tr>
            <tr><td>Upstream failure (422 / 5xx)</td><td>Charged then refunded automatically (<code>"refunded": true</code> in the error)</td></tr>
          </tbody>
        </table></div>
        <p>If the account balance is used up, the call is refused with <code>402 WALLET_LOW</code> and nothing is charged. Ask your administrator to recharge (or click <strong>Request recharge</strong> in the portal).</p>

        <h2 id="pan">PAN verification</h2>
        <p>Checks a PAN against Income Tax records and returns the holder's details.</p>
        <Endpoint method="POST" path="/v1/pan/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody><tr><td><code>pan</code></td><td>string</td><td>Yes</td><td>10 characters: 5 letters, 4 digits, 1 letter. Example <code>ABCDE1234F</code></td></tr></tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(pan)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "8d606725-ffdc-449b-a453-7cf03c5bcb6b",
  "mode": "live",
  "verified": true,
  "name": "Rohit Sharma",
  "dob": "1990-01-15",
  "category": "individual",
  "aadhaar_linked": true,
  "aadhaar_number": "72XXXXXXXX67"
}`}</Code>
        <p className="muted small">A well-formed PAN with no record returns <code>200</code> with <code>"verified": false</code>. In live mode this is still billed.</p>

        <h2 id="aadhaar">Aadhaar verification (DigiLocker)</h2>
        <p>Your customer approves sharing their Aadhaar on the government DigiLocker site. You never see their Aadhaar number or OTP. It takes two calls:</p>
        <ol className="flow">
          <li><strong>Start</strong>: call <code>/v1/aadhaar/init</code>, save the <code>transaction_id</code>, and send the customer to <code>kyc_url</code>.</li>
          <li><strong>Customer</strong>: signs in to DigiLocker with Aadhaar + OTP and gives consent.</li>
          <li><strong>Return</strong>: DigiLocker sends them to your <code>redirectionUrl</code>.</li>
          <li><strong>Fetch</strong>: call <code>/v1/aadhaar/fetch</code> with the saved <code>transaction_id</code> until <code>status</code> is <code>verified</code> or <code>failed</code>.</li>
        </ol>

        <h3>Step 1: Start</h3>
        <Endpoint method="POST" path="/v1/aadhaar/init" />
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>uid</code></td><td>string</td><td>No</td><td>Your own unique reference (e.g. <code>LOAN-48213</code>), max 80 characters: letters, numbers, <code>_ . @ -</code>. Must not be reused. Generated automatically if omitted. Never put an Aadhaar number here.</td></tr>
            <tr><td><code>firstName</code></td><td>string</td><td>No</td><td>Customer first name, max 45 characters</td></tr>
            <tr><td><code>lastName</code></td><td>string</td><td>No</td><td>Customer last name, max 45 characters</td></tr>
            <tr><td><code>mobile</code></td><td>string</td><td>One of</td><td>10 digits starting with 6–9</td></tr>
            <tr><td><code>emailId</code></td><td>string</td><td>One of</td><td>Customer email (send <code>mobile</code> or <code>emailId</code>)</td></tr>
            <tr><td><code>redirectionUrl</code></td><td>string</td><td>No</td><td>Your page the customer returns to (http/https, max 512). Defaults to a Verifitech "thank you" page.</td></tr>
          </tbody>
        </table></div>
        <Tabs tabs={tabs(aadhaarInit)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "0b6c…",
  "mode": "live",
  "verified": true,
  "transaction_id": "873585497344017339",
  "kyc_url": "https://…digilocker…/?token=…",
  "short_url": "https://…/UA1UhGHvwi"
}`}</Code>
        <div className="callout warn">
          <strong>Note:</strong> in this start response, <code>"verified": true</code> only means <strong>the DigiLocker link was created</strong>. It does <strong>not</strong> mean the Aadhaar is verified: the customer hasn't done anything yet. The real result comes from <code>/v1/aadhaar/fetch</code>: <code>"status": "verified"</code> with <code>data.verified: true</code>.
        </div>

        <h3>Step 2: Fetch the result</h3>
        <Endpoint method="POST" path="/v1/aadhaar/fetch" />
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody><tr><td><code>transaction_id</code></td><td>string</td><td>Yes</td><td>The id returned by <code>/v1/aadhaar/init</code></td></tr></tbody>
        </table></div>
        <Tabs tabs={tabs(aadhaarFetch)} />
        <h4>Responses <span className="muted">200 OK</span></h4>
        <p><code>status</code> is always one of <code>pending</code>, <code>verified</code> or <code>failed</code>.</p>
        <Code lang="json">{`// verified
{
  "request_id": "…", "mode": "live", "status": "verified",
  "data": {
    "verified": true,
    "masked_aadhaar": "XXXXXXXX4321",
    "name": "Asha Verma",
    "dob": "1992-08-21",
    "gender": "F",
    "care_of": "D/O Ramesh Verma",
    "address": { "house": "12", "street": "MG Road", "loc": "Indiranagar",
                 "dist": "Bengaluru Urban", "state": "Karnataka", "pc": "560038" },
    "photo_base64": "…",
    "documents": [ { "docType": "…", "docExtension": "pdf", "docLink": "…" } ]
  }
}

// pending: customer hasn't finished. Poll again in ~5 s
{ "request_id": "…", "mode": "live", "status": "pending",
  "message": "Customer has not finished DigiLocker yet. Poll again." }

// failed: final. Start a new verification if the customer wants to retry
{ "request_id": "…", "mode": "live", "status": "failed",
  "error": { "code": "INVALID_INPUT", "message": "DG1001: customer declined consent" } }`}</Code>
        <div className="callout">
          <strong>Good to know:</strong> <code>photo_base64</code> and <code>documents</code> are only returned the first time a result is fetched. Save what you need then. Documents links are time-limited. A live transaction can only be fetched with a key from the account that started it.
        </div>

        <h2 id="aadhaar-pan">Aadhaar → PAN check</h2>
        <p>Checks whether a PAN is linked to an Aadhaar number and returns the linked PAN in masked form. One call, no customer action needed.</p>
        <Endpoint method="POST" path="/v1/aadhaar-pan/check" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody><tr><td><code>aadhaar</code></td><td>string</td><td>Yes</td><td>12-digit Aadhaar number. Spaces and dashes are ignored, e.g. <code>4991 1866 5246</code>. The number must pass the Aadhaar check digit.</td></tr></tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(aadhaarPan)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// PAN linked
{
  "request_id": "5f1c…",
  "mode": "live",
  "verified": true,
  "masked_aadhaar": "XXXXXXXX5246",
  "masked_pan": "ABCXXXX34F"
}

// No PAN linked to this Aadhaar
{
  "request_id": "…", "mode": "live",
  "verified": false,
  "masked_aadhaar": "XXXXXXXX0000",
  "masked_pan": null
}`}</Code>
        <div className="callout">
          <strong>Good to know:</strong> <code>verified: true</code> means a PAN is linked to this Aadhaar. Only the masked PAN is returned; the full PAN and the holder's name are not. To get those, run <a href="#pan">PAN verification</a> with the full PAN from your customer. A well-formed Aadhaar with no linked PAN returns <code>verified: false</code> and, in live mode, is still billed. The Aadhaar number is never stored in full: History shows only the masked number.
        </div>

        <h2 id="sanctions">Sanctions screening</h2>
        <p>Checks a person or company name against the <strong>UN Security Council</strong> consolidated list, the <strong>US OFAC SDN</strong> list and the <strong>EU</strong> consolidated financial sanctions list. Lists are refreshed every 6 hours. Matching handles spelling variants, initials, word order and aliases. One call, no customer action needed.</p>
        <Endpoint method="POST" path="/v1/sanctions/screen" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>name</code></td><td>string</td><td>Yes</td><td>Full name of the person or company, 3 to 200 characters</td></tr>
            <tr><td><code>type</code></td><td>string</td><td>No</td><td><code>individual</code> or <code>entity</code> (company / organisation). Leave out to search both.</td></tr>
            <tr><td><code>dob</code></td><td>string</td><td>No</td><td>Date of birth <code>1975-05-12</code> or just the year <code>1975</code>. Recommended: same-name entries with a different birth year are set aside, so you get fewer false alarms.</td></tr>
            <tr><td><code>threshold</code></td><td>number</td><td>No</td><td>Minimum name-match score, 50 to 100. Default <code>85</code>. Lower finds more possible matches.</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(sanctions)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Possible match
{
  "request_id": "7a2e…",
  "mode": "live",
  "name": "Hafiz Muhammad Saeed",
  "result": "possible_match",
  "hit_count": 2,
  "hits": [
    {
      "source": "UN",
      "reference": "QDi.263",
      "type": "individual",
      "listed_name": "HAFIZ MUHAMMAD SAEED",
      "matched_name": "HAFIZ MUHAMMAD SAEED",
      "score": 100,
      "dob_match": true,
      "dob": ["1950-06-05"],
      "nationality": ["Pakistan"],
      "programme": "Al-Qaida",
      "listed_on": "2008-12-10"
    },
    { "source": "EU", "reference": "5419", "listed_name": "Hafiz Muhammad Saeed", "score": 100, "…": "…" }
  ],
  "threshold": 85,
  "lists": {
    "UN":   { "generated": "2026-10-17T23:00:01.054Z", "count": 1010 },
    "OFAC": { "generated": null, "count": 17556 },
    "EU":   { "generated": "15/10/2026", "count": 6234 }
  },
  "lists_as_of": "2026-10-18T03:00:00.000Z"
}

// Clear
{
  "request_id": "…", "mode": "live",
  "name": "Rahul Kumar Sharma",
  "result": "clear",
  "hit_count": 0,
  "hits": [],
  "threshold": 85,
  "lists": { "UN": { "…": "…" }, "OFAC": { "…": "…" }, "EU": { "…": "…" } },
  "lists_as_of": "2026-10-18T03:00:00.000Z"
}`}</Code>
        <div className="table-wrap"><table>
          <thead><tr><th>Hit field</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td><code>source</code></td><td>Which list: <code>UN</code>, <code>OFAC</code> or <code>EU</code></td></tr>
            <tr><td><code>reference</code></td><td>The entry's id on that list</td></tr>
            <tr><td><code>listed_name</code> / <code>matched_name</code></td><td>The listed name, and the name or alias on the entry that matched yours</td></tr>
            <tr><td><code>score</code></td><td>Name similarity, 0 to 100</td></tr>
            <tr><td><code>dob_match</code></td><td><code>true</code> when the birth year you sent matches the entry</td></tr>
            <tr><td><code>dob</code>, <code>nationality</code>, <code>programme</code>, <code>listed_on</code></td><td>Details from the list entry, to help you decide</td></tr>
            <tr><td><code>lists</code> (top level)</td><td>Each list checked (<code>UN</code>, <code>OFAC</code>, <code>EU</code>): number of entries (<code>count</code>) and when the source published it (<code>generated</code>; format varies by list, may be <code>null</code>)</td></tr>
          </tbody>
        </table></div>
        <div className="callout warn">
          <strong>A hit is not proof.</strong> <code>possible_match</code> means at least one listed name is similar enough and wasn't ruled out by date of birth. Send it for manual review and compare the details (date of birth, nationality) before refusing anyone. <code>clear</code> means no entry matched at the chosen threshold. Both results are billed in live mode.
        </div>

        <h2 id="cibil">CIBIL credit report</h2>
        <p>Fetches the customer's credit report from <strong>TransUnion CIBIL</strong>. Two endpoints: <strong>Bureau report</strong> returns the score, a credit summary, the list of loan / card accounts and a link to the full report as JSON; <strong>PDF report</strong> returns the score and the official report as a PDF. You must have the customer's consent before fetching their credit report. Reports can take up to a minute, so use a timeout of at least 90 seconds.</p>

        <h3>Bureau report (score + summary + accounts)</h3>
        <Endpoint method="POST" path="/v1/cibil/report" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>fullname</code></td><td>string</td><td>Yes</td><td>Full name exactly as on the PAN card</td></tr>
            <tr><td><code>pan</code></td><td>string</td><td>Yes</td><td>10-character PAN, e.g. <code>ABCDE1234F</code></td></tr>
            <tr><td><code>gender</code></td><td>string</td><td>Yes</td><td><code>male</code>, <code>female</code> or <code>other</code></td></tr>
            <tr><td><code>mobile</code></td><td>string</td><td>Yes</td><td>10-digit Indian mobile, ideally the one linked to the customer's loans</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(cibil)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "7a2e…",
  "mode": "live",
  "report_id": "6739f0c2a1b4e5d6f7a8b9c0",
  "name": "RAHUL KUMAR",
  "pan": "ABCXXXX34F",
  "gender": "male",
  "mobile": "XXXXXX3210",
  "credit_score": 735,
  "no_score_reason": null,
  "dob": "1990-01-15",
  "age": 36,
  "ids": [{ "type": "PAN", "number": "ABCXXXX34F" }],
  "phones": [{ "number": "9876543210", "type": null }],
  "emails": ["rahul@example.com"],
  "addresses": [{ "address": "12 MG ROAD", "city": null, "state": "Karnataka", "pincode": "560001", "reported": "2026-10-31" }],
  "employer": null,
  "summary": {
    "on_time_payments_pct": 100,
    "credit_card_utilization_pct": 18,
    "credit_mix": 2,
    "enquiries": 1,
    "oldest_account": 4
  },
  "accounts": [
    { "lender": "SAMPLE BANK", "type": "Credit card", "opened": "2022-04-12", "reported": "2026-10-31",
      "limit": 50000, "balance": 9200, "overdue": 0, "emi": null, "worst_dpd": 0 }
  ],
  "score_factors": ["Keep credit card use low…"],
  "enquiry_count": 1,
  "report_url": "https://myscore.cibil.com/…",
  "report_expires": "2028-11-16T18:22:18+05:30"
}`}</Code>
        <div className="callout"><strong>Good to know:</strong> <code>credit_score</code> is 300–900, or <code>null</code> when the customer has no credit history (still billed). <code>dob</code>, <code>ids</code>, <code>phones</code>, <code>emails</code> and <code>addresses</code> are what lenders reported to CIBIL, not your input (ID numbers are masked). <code>worst_dpd</code> is the worst days-past-due in the account's payment history (0 = always on time). <code>report_url</code> opens the full CIBIL report: treat it like the report itself and never show it to anyone but the customer.</div>

        <h3>PDF report (score + PDF)</h3>
        <Endpoint method="POST" path="/v1/cibil/pdf" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>fullname</code></td><td>string</td><td>Yes</td><td>Full name exactly as on the PAN card</td></tr>
            <tr><td><code>pan</code></td><td>string</td><td>Yes</td><td>10-character PAN</td></tr>
            <tr><td><code>gender</code></td><td>string</td><td>Yes</td><td><code>male</code>, <code>female</code> or <code>other</code></td></tr>
            <tr><td><code>mobile</code></td><td>string</td><td>Yes</td><td>10-digit Indian mobile</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(cibilPdf)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "7a2e…",
  "mode": "live",
  "report_id": "6739f0c2a1b4e5d6f7a8b9c1",
  "name": "RAHUL KUMAR",
  "gender": "male",
  "pan": "ABCXXXX34F",
  "mobile": "XXXXXX3210",
  "credit_score": 735,
  "report_pdf_url": "${B}/v1/cibil/pdf/6739f0c2a1b4e5d6f7a8b9c1"
}`}</Code>
        <Endpoint method="GET" path="/v1/cibil/pdf/{report_id}" />
        <p>Downloads the stored PDF. Send the same <code>X-API-Key</code> header; a key can only download its own account's reports. We keep a copy, so this link keeps working after the bureau's own link expires. <code>report_pdf_url</code> is <code>null</code> in test mode or if the bureau didn't return a PDF.</p>

        <h2 id="postman">Test with Postman</h2>
        <p>Try every endpoint without writing code. The collection already has the requests, sample bodies and automatic checks.</p>
        <div className="postman-dl">
          <button onClick={() => download('Verifitech-API.postman_collection.json', buildCollection(B))}>Download collection</button>
          <button className="secondary" onClick={() => download('Verifitech-TEST.postman_environment.json', buildEnvironment('test', B))}>TEST environment</button>
          <button className="secondary" onClick={() => download('Verifitech-LIVE.postman_environment.json', buildEnvironment('live', B))}>LIVE environment</button>
        </div>
        <ol className="flow">
          <li>In Postman click <strong>Import</strong> and drop in the three downloaded files.</li>
          <li>Open <strong>Environments → Verifitech TEST</strong> and paste your <code>vt_test_…</code> key into <code>api_key</code>. Do the same for <strong>LIVE</strong> with a <code>vt_live_…</code> key. Create keys on <Link to="/keys">API Keys</Link>.</li>
          <li>Pick <strong>Verifitech TEST</strong> in the environment menu (top right) and send <strong>PAN → Verify PAN</strong>. You should get <code>"mode": "test"</code> and sample data. Nothing is charged.</li>
          <li>For Aadhaar, send <strong>1. Start</strong> (it saves the <code>transaction_id</code> for you), then <strong>2. Fetch result</strong>.</li>
          <li>For sanctions, send <strong>Sanctions screening → Screen a name</strong>.</li>
          <li>For Aadhaar → PAN, send <strong>Aadhaar → PAN check → Check PAN linked to Aadhaar</strong>. With a live key, duplicate it and enter a real Aadhaar number.</li>
          <li>Switch to <strong>Verifitech LIVE</strong> and send again with real details. The response shows <code>"mode": "live"</code>, and the check appears in your History.</li>
        </ol>
        <p className="muted small">To run everything at once, right-click the collection → <strong>Run collection</strong>. The <strong>Test Results</strong> tab shows pass/fail for each request; the Postman <strong>Console</strong> shows charges and saved IDs.</p>

        <h2 id="sandbox">Sandbox test data</h2>
        <p>With a <strong>test</strong> key (or <strong>Test mode</strong> in the portal), these inputs give predictable results. Nothing is charged and no real records are checked.</p>

        <h3 id="dummy-pan">Dummy PAN numbers</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Dummy PAN</th><th>Result</th><th>Name</th><th>Category</th><th>Aadhaar linked</th></tr></thead>
          <tbody>
            {[
              ['ABCDE1234F', true, 'Rohit Sharma', 'individual', '72XXXXXXXX67'],
              ['BNZPM2501F', true, 'Priya Nair', 'individual', '45XXXXXXXX19'],
              ['CQRPK7788L', true, 'Arjun Mehta', 'individual', null],
              ['AAACV1234C', true, 'Verifitech Demo Private Limited', 'company', null],
              ['AAAFT4321H', true, 'Sharma & Sons', 'firm', null],
              ['AAAAA0000A', false],
            ].map(([pan, ok, name, cat, aad]) => (
              <tr key={pan}>
                <td className="nowrap"><code>{pan}</code> <CopyButton text={pan} label="Copy" /></td>
                <td>{ok ? <span className="pill verified">verified</span> : <span className="pill failed">not found</span>}</td>
                <td>{ok ? name : '—'}</td>
                <td>{ok ? cat : '—'}</td>
                <td>{ok ? (aad ? <>Yes · <code>{aad}</code></> : 'No') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        <p className="muted small">Any other valid PAN returns the <code>ABCDE1234F</code> sample. Any PAN whose 4 digits are <code>0000</code> returns <code>verified: false</code>. An invalid format such as <code>ABC123</code> returns <code>400 INVALID_PAN</code>. Use these only with test keys; with a live key a real check is made and billed.</p>
        <Code lang="json">{`// POST /v1/pan/verify  { "pan": "AAACV1234C" }   (test key)
{
  "request_id": "…",
  "mode": "test",
  "verified": true,
  "name": "Verifitech Demo Private Limited",
  "dob": "2015-06-10",
  "category": "company",
  "aadhaar_linked": false,
  "aadhaar_number": null
}`}</Code>

        <h3 id="dummy-aadhaar">Dummy Aadhaar numbers (Aadhaar → PAN check)</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Dummy Aadhaar</th><th>Result</th><th>Masked PAN</th></tr></thead>
          <tbody>
            {[['499118665246', true], ['234567900000', false]].map(([a, ok]) => (
              <tr key={a}>
                <td className="nowrap"><code>{a}</code> <CopyButton text={a} label="Copy" /></td>
                <td>{ok ? <span className="pill verified">PAN linked</span> : <span className="pill failed">no PAN linked</span>}</td>
                <td>{ok ? <code>ABCXXXX34F</code> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>

        <h3 id="dummy-sanctions">Sanctions screening</h3>
        <p className="muted small">With a test key, the name <code>Hafiz Muhammad Saeed</code> <CopyButton text="Hafiz Muhammad Saeed" label="Copy" /> returns <code>possible_match</code> with 2 sample hits (UN and EU). Any other valid name returns <code>clear</code>. Names are real list data in live mode, so they are never refused there.</p>

        <h3>All sandbox rules</h3>
        <div className="table-wrap"><table>
          <thead><tr><th>Endpoint</th><th>Input</th><th>Result</th></tr></thead>
          <tbody>
            <tr><td>PAN verify</td><td>A dummy PAN from the table above</td><td>That PAN's result</td></tr>
            <tr><td>PAN verify</td><td>Any other valid PAN</td><td><code>verified: true</code> with the <code>ABCDE1234F</code> sample</td></tr>
            <tr><td>PAN verify</td><td>PAN whose digits are <code>0000</code>, e.g. <code>AAAAA0000A</code></td><td><code>verified: false</code> (no record)</td></tr>
            <tr><td>Aadhaar → PAN check</td><td>Any valid Aadhaar number</td><td><code>verified: true</code>, <code>masked_pan: "ABCXXXX34F"</code></td></tr>
            <tr><td>Aadhaar → PAN check</td><td>Valid Aadhaar ending <code>0000</code>, e.g. <code>234567900000</code></td><td><code>verified: false</code> (no PAN linked)</td></tr>
            <tr><td>Aadhaar → PAN check</td><td>Not 12 digits, or check digit wrong</td><td><code>400 INVALID_AADHAAR</code></td></tr>
            <tr><td>Sanctions screen</td><td><code>Hafiz Muhammad Saeed</code> (type left out or <code>individual</code>)</td><td><code>result: possible_match</code>, 2 hits</td></tr>
            <tr><td>Sanctions screen</td><td>Any other name, 3–200 characters</td><td><code>result: clear</code>, no hits</td></tr>
            <tr><td>CIBIL report / PDF</td><td>Any valid details</td><td>Sample <code>credit_score</code> (650–849) with sample accounts; <code>report_url</code> and <code>report_pdf_url</code> are <code>null</code></td></tr>
            <tr><td>CIBIL report / PDF</td><td>PAN <code>AAAAA0000A</code></td><td><code>credit_score: null</code> (no credit history)</td></tr>
            <tr><td>Aadhaar init → fetch</td><td>Any mobile/email</td><td><code>status: verified</code> with sample details</td></tr>
            <tr><td>Aadhaar init → fetch</td><td>Mobile (or email name) ending <code>1111</code></td><td><code>status: pending</code> (always)</td></tr>
            <tr><td>Aadhaar init → fetch</td><td>Mobile (or email name) ending <code>0000</code></td><td><code>status: failed</code> (customer declined)</td></tr>
          </tbody>
        </table></div>
        <p className="muted small">Sandbox <code>transaction_id</code>s start with <code>999</code>. The sandbox <code>kyc_url</code> opens a simulated DigiLocker page; you can call fetch straight away.</p>

        <h2 id="limits">Rate limits</h2>
        <p>To keep the service fast for everyone, each API key can make a limited number of requests per minute.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Limit</th><th>Value</th></tr></thead>
          <tbody>
            <tr><td className="strong">Requests per key</td><td>{L} per minute, across all <code>/v1</code> endpoints together (PAN, Aadhaar init, Aadhaar fetch, Aadhaar → PAN, sanctions, CIBIL)</td></tr>
            <tr><td className="strong">Window</td><td>1 minute, starting at your first request; the count resets when the window ends</td></tr>
            <tr><td className="strong">Applies to</td><td>Test and live keys alike, including sandbox calls</td></tr>
            <tr><td className="strong">Active keys per account</td><td>Up to 10</td></tr>
            <tr><td className="strong">Request body size</td><td>Up to 50 KB</td></tr>
            <tr><td className="strong">Daily / monthly cap</td><td>None. Live usage is limited only by your account balance</td></tr>
          </tbody>
        </table></div>
        <p>Every response includes these headers so you can see where you stand:</p>
        <Code lang="http">{`RateLimit-Limit: ${L}          # requests allowed per window
RateLimit-Remaining: 42      # requests left in this window
RateLimit-Reset: 37          # seconds until the window resets`}</Code>
        <p>If you go over the limit, the call is refused with HTTP <code>429</code> and is <strong>not charged</strong>. The response has a <code>Retry-After</code> header with the number of seconds to wait:</p>
        <Code lang="json">{`{ "error": { "code": "RATE_LIMITED", "message": "Too many requests: ${L} per minute per key. Retry after the Retry-After header." } }`}</Code>
        <h4>Tips</h4>
        <ul>
          <li>When you get a <code>429</code>, wait for <code>Retry-After</code> seconds, then retry. Don't retry immediately in a loop.</li>
          <li>When polling <code>/v1/aadhaar/fetch</code>, wait a few seconds between calls (for example every 5 seconds) instead of calling continuously.</li>
          <li>For bulk checks, queue them on your server and send at most one per second.</li>
          <li>Need a higher limit? Contact Verifitech with your expected volume.</li>
        </ul>

        <h2 id="errors">Errors</h2>
        <p>Errors use standard HTTP status codes and this body:</p>
        <Code lang="json">{`{ "error": { "code": "INVALID_PAN", "message": "pan must be 5 letters, 4 digits, 1 letter", "request_id": "…" } }`}</Code>
        <div className="table-wrap"><table>
          <thead><tr><th>HTTP</th><th>Code</th><th>Meaning</th><th>What to do</th></tr></thead>
          <tbody>
            <tr><td>400</td><td><code>INVALID_PAN</code>, <code>INVALID_AADHAAR</code>, <code>INVALID_NAME</code>, <code>INVALID_TYPE</code>, <code>INVALID_DOB</code>, <code>INVALID_THRESHOLD</code>, <code>MISSING_NAME</code>, <code>MISSING_CONTACT</code>, <code>INVALID_MOBILE</code>, <code>INVALID_EMAIL</code>, <code>INVALID_REDIRECT</code>, <code>INVALID_TXN</code>, <code>INVALID_JSON</code></td><td>Request is invalid</td><td>Fix the input. Don't retry as-is.</td></tr>
            <tr><td>400</td><td><code>TEST_DATA_ON_LIVE</code></td><td>A sandbox test PAN or Aadhaar was sent with a live key</td><td>Use real details, or switch to a test key. Not charged.</td></tr>
            <tr><td>401</td><td><code>INVALID_API_KEY</code></td><td>Key missing, mistyped, or created on a different site</td><td>Copy the whole key; call the same site where it was created</td></tr>
            <tr><td>401</td><td><code>API_KEY_REVOKED</code></td><td>The key was revoked (or its account deleted)</td><td>Create a new key on the API Keys page</td></tr>
            <tr><td>402</td><td><code>WALLET_LOW</code></td><td>Your account balance is used up</td><td>Ask your administrator to recharge. Not charged.</td></tr>
            <tr><td>403</td><td><code>LIVE_NOT_ENABLED</code></td><td>Live key used while your account is in Test mode</td><td>Use a test key, or ask your administrator to enable Live mode</td></tr>
            <tr><td>403</td><td><code>ACCOUNT_DISABLED</code></td><td>Your portal account is disabled</td><td>Contact Verifitech</td></tr>
            <tr><td>404</td><td><code>NOT_FOUND</code></td><td>Unknown transaction or endpoint</td><td>Check the id/path</td></tr>
            <tr><td>422</td><td><code>INVALID_INPUT</code></td><td>The source rejected the value</td><td>Check the details. Not billed.</td></tr>
            <tr><td>429</td><td><code>RATE_LIMITED</code></td><td>Over {L} requests/minute for this key (see <a href="#limits">Rate limits</a>)</td><td>Wait for <code>Retry-After</code> seconds. Not charged.</td></tr>
            <tr><td>502 / 503 / 504</td><td><code>VENDOR_ERROR</code>, <code>ROUTER_NO_VENDOR</code>, <code>TIMEOUT</code></td><td>Temporary upstream problem</td><td>Retry with backoff (e.g. 2 s, 4 s, 8 s)</td></tr>
          </tbody>
        </table></div>
        <p className="muted small">Every response includes a <code>request_id</code> (also in the <code>X-Request-Id</code> header). Include it when you contact support.</p>

        <h2 id="checklist">Go-live checklist</h2>
        <ul className="checklist">
          <li>Calls are made from your server, and the key is in an environment variable (not in code or git).</li>
          <li>You handle <code>verified: false</code>, <code>pending</code> and <code>failed</code>, not just success. Sanctions <code>possible_match</code> results go to manual review.</li>
          <li>Temporary errors (429, 5xx) are retried with backoff; 4xx errors are not.</li>
          <li>Your <code>redirectionUrl</code> page reads the saved <code>transaction_id</code> and calls fetch.</li>
          <li>You handle <code>402 WALLET_LOW</code> (e.g. alert your team to request a recharge).</li>
          <li>You've created a <strong>live</strong> key and swapped it in. Then revoke test keys you no longer need.</li>
        </ul>
      </article>
    </div>
  );
}
