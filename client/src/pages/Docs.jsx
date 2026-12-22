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
  ['aadhaar', 'Aadhaar (DigiLocker)'], ['aadhaar-pan', 'Aadhaar → PAN check'], ['sanctions', 'Sanctions screening'], ['court-search', 'Court case search'], ['court-case', 'Court case detail'], ['legal-check', 'Legal check'], ['cibil', 'CIBIL credit report'], ['gst', 'GST verification'], ['bank', 'Bank account verification'], ['bank-bulk', 'Bulk bank verification'], ['dl', 'Driving licence'], ['voter', 'Voter ID'], ['passport', 'Passport'], ['aadhaar-validation', 'Aadhaar validation'], ['postman', 'Test with Postman'], ['sandbox', 'Sandbox test data'], ['limits', 'Rate limits'], ['errors', 'Errors'], ['checklist', 'Go-live checklist'],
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
  -d '{"pan":"ABCDE1234F","name":"Rohit Sharma","dob":"1990-01-15"}'`,
    node: `// Node.js 18+ (built-in fetch). Run on your server, never in the browser.
const res = await fetch('${B}/v1/pan/verify', {
  method: 'POST',
  headers: {
    'X-API-Key': process.env.VERIFITECH_API_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ pan: 'ABCDE1234F', name: 'Rohit Sharma', dob: '1990-01-15' }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
if (!data.verified) console.log('PAN not valid / no record');
else console.log(\`PAN valid. Name match: \${data.name_match}, DOB match: \${data.dob_match}\`);`,
    python: `import os, requests

res = requests.post(
    "${B}/v1/pan/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"pan": "ABCDE1234F", "name": "Rohit Sharma", "dob": "1990-01-15"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
if data["verified"]:
    print("PAN valid. Name match:", data["name_match"], "DOB match:", data["dob_match"])
else:
    print("PAN not valid / no record")`,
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
  console.log('Clear: not on any sanctions list');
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
    print("Clear: not on any sanctions list")`,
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

  const gst = {
    curl: `curl -X POST ${B}/v1/gst/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"gstin":"29AAACV1234C1Z5","business_name":"ABC DEMO Private Limited"}'`,
    node: `const res = await fetch('${B}/v1/gst/verify', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    gstin: '29AAACV1234C1Z5',                          // 15-character GSTIN
    business_name: 'ABC DEMO Private Limited', // the name you expect; compared with the registered name
  }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
if (!data.found) console.log('GSTIN not found');
else console.log(data.gst_status, data.legal_name, '| name:', data.name_match);`,
    python: `res = requests.post(
    "${B}/v1/gst/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"gstin": "29AAACV1234C1Z5", "business_name": "ABC DEMO Private Limited"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
if not data["found"]:
    print("GSTIN not found")
else:
    print(data["gst_status"], data["legal_name"], data["name_match"])`,
  };

  const bank = {
    curl: `curl -X POST ${B}/v1/bank/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"account_number":"026291800001191","ifsc":"YESB0000262","name":"Rohit Sharma"}'`,
    node: `const res = await fetch('${B}/v1/bank/verify', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    account_number: '026291800001191', // as a string, keeps leading zeros
    ifsc: 'YESB0000262',
    name: 'Rohit Sharma',              // optional: compared with the name at the bank
  }),
  signal: AbortSignal.timeout(45000),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.valid ? \`Valid: \${data.name_at_bank} (\${data.name_match})\` : \`Invalid: \${data.reason}\`);`,
    python: `res = requests.post(
    "${B}/v1/bank/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"account_number": "026291800001191", "ifsc": "YESB0000262", "name": "Rohit Sharma"},
    timeout=45,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print(data["name_at_bank"], data["name_match"]) if data["valid"] else print("Invalid:", data["reason"])`,
  };

  const bankBulk = {
    curl: `# 1. Submit up to 100 accounts
curl -X POST ${B}/v1/bank/bulk \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"entries":[
        {"reference_id":"cust-1","account_number":"026291800001191","ifsc":"YESB0000262","name":"Rohit Sharma"},
        {"reference_id":"cust-2","account_number":"50100012345678","ifsc":"HDFC0001234"}
      ]}'

# 2. Poll with the bulk_id from step 1 until status is COMPLETED
curl ${B}/v1/bank/bulk/BULK_ID -H "X-API-Key: $VERIFITECH_API_KEY"`,
    node: `const headers = { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' };

// 1. Submit up to 100 accounts
let res = await fetch('${B}/v1/bank/bulk', {
  method: 'POST',
  headers,
  body: JSON.stringify({
    entries: [
      { reference_id: 'cust-1', account_number: '026291800001191', ifsc: 'YESB0000262', name: 'Rohit Sharma' },
      { reference_id: 'cust-2', account_number: '50100012345678', ifsc: 'HDFC0001234' },
    ],
  }),
  signal: AbortSignal.timeout(60000),
});
let job = await res.json();
if (!res.ok) throw new Error(\`\${job.error.code}: \${job.error.message}\`);

// 2. Poll every 10 seconds until the bank has answered every row
while (job.status === 'PROCESSING') {
  await new Promise((r) => setTimeout(r, 10000));
  res = await fetch(\`${B}/v1/bank/bulk/\${job.bulk_id}\`, { headers });
  job = await res.json();
}
for (const r of job.rows) console.log(r.reference_id, r.status, r.name_at_bank || r.reason);`,
    python: `import time
headers = {"X-API-Key": os.environ["VERIFITECH_API_KEY"]}

# 1. Submit up to 100 accounts
res = requests.post(
    "${B}/v1/bank/bulk",
    headers=headers,
    json={"entries": [
        {"reference_id": "cust-1", "account_number": "026291800001191", "ifsc": "YESB0000262", "name": "Rohit Sharma"},
        {"reference_id": "cust-2", "account_number": "50100012345678", "ifsc": "HDFC0001234"},
    ]},
    timeout=60,
)
job = res.json()
if not res.ok:
    raise Exception(f"{job['error']['code']}: {job['error']['message']}")

# 2. Poll every 10 seconds until the bank has answered every row
while job["status"] == "PROCESSING":
    time.sleep(10)
    job = requests.get(f"${B}/v1/bank/bulk/{job['bulk_id']}", headers=headers, timeout=30).json()
for r in job["rows"]:
    print(r.get("reference_id"), r["status"], r.get("name_at_bank") or r.get("reason"))`,
  };

  const dl = {
    curl: `curl -X POST ${B}/v1/dl/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"dl_number":"KA0120190001234","dob":"1990-01-15"}'`,
    node: `const res = await fetch('${B}/v1/dl/verify', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ dl_number: 'KA0120190001234', dob: '1990-01-15' }), // dob: YYYY-MM-DD
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.found ? \`\${data.name}: \${data.status}, valid till \${data.validity.non_transport?.to}\` : 'Licence not found');`,
    python: `res = requests.post(
    "${B}/v1/dl/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"dl_number": "KA0120190001234", "dob": "1990-01-15"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print(data["name"], data["status"]) if data["found"] else print("Licence not found")`,
  };

  const voter = {
    curl: `curl -X POST ${B}/v1/voter/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"epic_number":"ABC1234567","name":"Rohit Sharma"}'`,
    node: `const res = await fetch('${B}/v1/voter/verify', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    epic_number: 'ABC1234567', // Voter ID (EPIC) number
    name: 'Rohit Sharma',      // optional: compared with the name on the roll
  }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.found ? \`\${data.name}, \${data.assembly_constituency} (\${data.name_match})\` : 'Voter ID not found');`,
    python: `res = requests.post(
    "${B}/v1/voter/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"epic_number": "ABC1234567", "name": "Rohit Sharma"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print(data["name"], data["state"]) if data["found"] else print("Voter ID not found")`,
  };

  const courtSearch = {
    curl: `curl -X POST ${B}/v1/court/search \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Rohit Sharma","party":"any","page":1,"page_size":20}'`,
    node: `const res = await fetch('${B}/v1/court/search', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: 'Rohit Sharma', party: 'any', page: 1, page_size: 20 }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
for (const c of data.cases) console.log(c.cnr, c.title, c.case_status);`,
    python: `res = requests.post(
    "${B}/v1/court/search",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"name": "Rohit Sharma", "party": "any", "page": 1, "page_size": 20},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
for c in data["cases"]:
    print(c["cnr"], c["title"], c["case_status"])`,
  };

  const courtCase = {
    curl: `curl ${B}/v1/court/case/DLHC010012342024 \\
  -H "X-API-Key: $VERIFITECH_API_KEY"`,
    node: `const res = await fetch('${B}/v1/court/case/DLHC010012342024', {
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY },
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.title, data.case_status, 'next hearing', data.next_hearing_date);
for (const h of data.hearings) console.log(h.date, h.purpose);`,
    python: `res = requests.get(
    "${B}/v1/court/case/DLHC010012342024",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    timeout=60,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print(data["title"], data["case_status"], "next hearing", data["next_hearing_date"])
for h in data["hearings"]:
    print(h["date"], h["purpose"])`,
  };

  const legalCheck = {
    curl: `# 1. Submit (202 Accepted)
curl -X POST ${B}/v1/legal-check \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"subject_type":"individual","name":"Rohit Sharma","father_name":"Suresh Sharma","date_of_birth":"1990-01-15","addresses":["Sector 5, Noida, Uttar Pradesh"],"purpose":"employee_screening","client_ref_no":"EMP-1042"}'

# 2. Poll every 5 seconds until status is completed or failed
curl ${B}/v1/legal-check/CHECK_ID -H "X-API-Key: $VERIFITECH_API_KEY"`,
    node: `const headers = { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' };
let res = await fetch('${B}/v1/legal-check', {
  method: 'POST', headers,
  body: JSON.stringify({ subject_type: 'individual', name: 'Rohit Sharma', father_name: 'Suresh Sharma', date_of_birth: '1990-01-15', addresses: ['Sector 5, Noida, Uttar Pradesh'], purpose: 'employee_screening', client_ref_no: 'EMP-1042' }),
});
let data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
while (data.status === 'queued' || data.status === 'running') {
  await new Promise((r) => setTimeout(r, 5000));
  data = await (await fetch(\`${B}/v1/legal-check/\${data.check_id}\`, { headers })).json();
}
console.log(data.status, data.risk?.band, data.summary?.strong_matches, 'strong matches');`,
    python: `import time
h = {"X-API-Key": os.environ["VERIFITECH_API_KEY"]}
data = requests.post("${B}/v1/legal-check", headers=h, timeout=30,
    json={"subject_type": "individual", "name": "Rohit Sharma", "father_name": "Suresh Sharma", "date_of_birth": "1990-01-15", "addresses": ["Sector 5, Noida, Uttar Pradesh"], "purpose": "employee_screening", "client_ref_no": "EMP-1042"}).json()
while data.get("status") in ("queued", "running"):
    time.sleep(5)
    data = requests.get(f"${B}/v1/legal-check/{data['check_id']}", headers=h, timeout=30).json()
print(data["status"], data.get("risk", {}).get("band"), data.get("summary", {}).get("strong_matches"))`,
  };

  const aadhaarVal = {
    curl: `curl -X POST ${B}/v1/aadhaar-validation/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"aadhaar_number":"499118665246"}'`,
    node: `const res = await fetch('${B}/v1/aadhaar-validation/verify', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ aadhaar_number: '499118665246' }), // 12 digits, spaces allowed
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.found ? \`\${data.aadhaar_number} · \${data.gender} · \${data.age_range} · \${data.state}\` : 'Aadhaar not found');`,
    python: `res = requests.post(
    "${B}/v1/aadhaar-validation/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"aadhaar_number": "499118665246"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print(data["aadhaar_number"], data["state"]) if data["found"] else print("Aadhaar not found")`,
  };

  const passport = {
    curl: `curl -X POST ${B}/v1/passport/verify \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"file_number":"PA1000000000001","dob":"1990-01-15","name":"Rohit Sharma"}'`,
    node: `const res = await fetch('${B}/v1/passport/verify', {
  method: 'POST',
  headers: { 'X-API-Key': process.env.VERIFITECH_API_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    file_number: 'PA1000000000001', // from the Passport Seva application receipt
    dob: '1990-01-15',              // YYYY-MM-DD
    name: 'Rohit Sharma',           // optional: compared with the applicant's name
  }),
});
const data = await res.json();
if (!res.ok) throw new Error(\`\${data.error.code}: \${data.error.message}\`);
console.log(data.found ? \`\${data.name}: \${data.application_type}, received \${data.application_received_date}\` : 'Application not found');`,
    python: `res = requests.post(
    "${B}/v1/passport/verify",
    headers={"X-API-Key": os.environ["VERIFITECH_API_KEY"]},
    json={"file_number": "PA1000000000001", "dob": "1990-01-15", "name": "Rohit Sharma"},
    timeout=30,
)
data = res.json()
if not res.ok:
    raise Exception(f"{data['error']['code']}: {data['error']['message']}")
print(data["name"], data["application_type"]) if data["found"] else print("Application not found")`,
  };

  const tabs = (o) => [
    { label: 'cURL', lang: 'bash', code: o.curl },
    { label: 'Node.js', lang: 'javascript', code: o.node },
    { label: 'Python', lang: 'python', code: o.python },
  ];

  // Download the guide as a PDF file, built from the page itself (headings, text, tables, code)
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfErr, setPdfErr] = useState('');
  async function downloadPdf() {
    setPdfBusy(true); setPdfErr('');
    try {
      const { downloadGuidePdf } = await import('../guidePdf.js');
      await downloadGuidePdf(document.querySelector('.docs-body'), { subtitle: `Base URL ${B} · rate limit ${L} requests per minute per key · downloaded ${new Date().toISOString().slice(0, 10)}` });
    } catch { setPdfErr('Could not create the PDF. Please try again.'); }
    finally { setPdfBusy(false); }
  }

  return (
    <div className="docs">
      <aside className="docs-toc">
        <div className="nav-label">On this page</div>
        {TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
      </aside>

      <article className="docs-body">
        <div className="docs-head">
          <h1 id="overview">Integration guide</h1>
          <button type="button" className="secondary sm no-print" onClick={downloadPdf} disabled={pdfBusy}>{pdfBusy ? 'Creating PDF…' : 'Download PDF'}</button>
        </div>
        {pdfErr && <p className="hint err no-print">{pdfErr}</p>}
        <p className="lead">Add PAN, Aadhaar, Aadhaar → PAN, sanctions screening, CIBIL credit reports, GST, bank account, driving licence, Voter ID, passport verification, Aadhaar validation, court case search and legal checks to your own website, app or back office with a few HTTPS calls.</p>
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
            <tr><td><code>/v1/gst/verify</code>, <code>/v1/dl/verify</code>, <code>/v1/voter/verify</code>, <code>/v1/passport/verify</code>, <code>/v1/aadhaar-validation/verify</code></td><td>Yes, per completed check (also when the record is not found)</td></tr>
            <tr><td><code>/v1/bank/verify</code></td><td>Yes, per completed check (valid or invalid account)</td></tr>
            <tr><td><code>/v1/bank/bulk</code></td><td>Yes, per account at the bulk bank price (valid or invalid); rows that fail are refunded</td></tr>
            <tr><td><code>/v1/court/search</code>, <code>/v1/legal-check</code></td><td>Yes, per completed search or check (also when nothing is found)</td></tr>
            <tr><td><code>/v1/aadhaar/fetch</code></td><td>No, poll as often as needed (within the rate limit)</td></tr>
            <tr><td>Invalid input (HTTP 400)</td><td>No, rejected before charging</td></tr>
            <tr><td>Upstream failure (422 / 5xx), timeout, provider down</td><td>Charged then refunded automatically (<code>"refunded": true</code> in the error). This is the only case that is refunded: a completed check is billed whatever the result.</td></tr>
          </tbody>
        </table></div>
        <p>If the account balance is used up, the call is refused with <code>402 WALLET_LOW</code> and nothing is charged. Ask your administrator to recharge (or click <strong>Request recharge</strong> in the portal).</p>

        <h2 id="pan">PAN verification</h2>
        <p>Checks a PAN against Income Tax records: whether the PAN is valid, and whether the name and date of birth you send match the record.</p>
        <Endpoint method="POST" path="/v1/pan/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>pan</code></td><td>string</td><td>Yes</td><td>10 characters: 5 letters, 4 digits, 1 letter. Example <code>ABCDE1234F</code></td></tr>
            <tr><td><code>name</code></td><td>string</td><td>Yes</td><td>Full name exactly as printed on the PAN card (company name for a company PAN), 2–85 characters</td></tr>
            <tr><td><code>dob</code></td><td>string</td><td>Yes</td><td>Date of birth as <code>YYYY-MM-DD</code> (date of incorporation for a company). Example <code>1990-01-15</code></td></tr>
            <tr><td><code>mobile</code></td><td>string</td><td>No</td><td>Customer's mobile (10 digits, 6–9 first), kept with the consent record</td></tr>
            <tr><td><code>email</code></td><td>string</td><td>No</td><td>Customer's email, kept with the consent record</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(pan)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "8d606725-ffdc-449b-a453-7cf03c5bcb6b",
  "mode": "live",
  "verified": true,
  "pan_status": "ACTIVE",
  "name_match": true,
  "dob_match": true,
  "name": "ROHIT SHARMA",
  "dob": "1990-01-15",
  "gender": "Male",
  "address": "12 MG Road, Bengaluru, IN",
  "verified_on": "09-12-2026 11:20:05",
  "name_given": "ROHIT SHARMA",
  "dob_given": "1990-01-15",
  "details": { }
}`}</Code>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td><code>verified</code></td><td><code>true</code> when a PAN record matching the PAN, name and date of birth was found and is active</td></tr>
            <tr><td><code>pan_status</code></td><td><code>ACTIVE</code>, another status reported by Income Tax, or <code>NOT_FOUND</code> when no record matches the PAN, name and date of birth together</td></tr>
            <tr><td><code>name</code>, <code>dob</code>, <code>gender</code>, <code>address</code>, <code>verified_on</code></td><td>From the PAN record, when returned</td></tr>
            <tr><td><code>name_match</code> / <code>dob_match</code></td><td><code>true</code>, <code>false</code>, or <code>null</code> when the record does not say</td></tr>
            <tr><td><code>name_given</code> / <code>dob_given</code></td><td>What you sent, as checked</td></tr>
            <tr><td><code>aadhaar_linked</code></td><td>Whether the PAN is linked to an Aadhaar, when reported (else <code>null</code>)</td></tr>
            <tr><td><code>details</code></td><td>The full answer from the Income Tax record, as received</td></tr>
          </tbody>
        </table></div>
        <p className="muted small">When no record matches the PAN, name and date of birth together, the answer is <code>200</code> with <code>"verified": false</code> and <code>"pan_status": "NOT_FOUND"</code> (the record does not say which detail differs). In live mode this is still billed. A missing or invalid <code>name</code> / <code>dob</code> returns <code>400</code> (<code>MISSING_NAME</code>, <code>INVALID_NAME</code>, <code>MISSING_DOB</code>, <code>INVALID_DOB</code>) and is never charged.</p>
        <p className="muted small">Test keys: <code>ABCDE1234F</code> with <code>Rohit Sharma</code> and <code>1990-01-15</code> matches; send another name or date to see a mismatch. PAN digits <code>0000</code> (e.g. <code>AAAAA0000A</code>) return no record.</p>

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
        <p>Checks a person or company name against the <strong>UN Security Council</strong> consolidated list, the <strong>US OFAC SDN</strong> list, the <strong>UK HM Treasury</strong> list and global sanctions lists (including the <strong>EU</strong>). Matching handles spelling variants, initials, word order and aliases. One call, no customer action needed.</p>
        <Endpoint method="POST" path="/v1/sanctions/screen" />
        <p>Send <code>type</code> to say whether you are screening a person or a company. Leave it out to search both.</p>
        <h4>Screen an individual</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>name</code></td><td>string</td><td>Yes</td><td>The person's full name, 3 to 200 characters</td></tr>
            <tr><td><code>type</code></td><td>string</td><td>Recommended</td><td><code>individual</code></td></tr>
            <tr><td><code>dob</code></td><td>string</td><td>No</td><td>Date of birth <code>1975-05-12</code> or just the year <code>1975</code>. Recommended: same-name entries with a different birth year are set aside, so you get fewer false alarms.</td></tr>
            <tr><td><code>id_number</code></td><td>string</td><td>No</td><td>Passport or national ID number, 3 to 50 characters. Screened together with the name (ID screening).</td></tr>
            <tr><td><code>nationality</code></td><td>string or array</td><td>No</td><td>2-letter country code(s), e.g. <code>"IN"</code> or <code>["IN", "AE"]</code> (at most 5)</td></tr>
          </tbody>
        </table></div>
        <Code lang="json">{`{ "name": "Hafiz Muhammad Saeed", "type": "individual", "dob": "1950", "nationality": "PK" }`}</Code>
        <h4>Screen a company</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>name</code></td><td>string</td><td>Yes</td><td>The company or organisation name, 3 to 200 characters</td></tr>
            <tr><td><code>type</code></td><td>string</td><td>Recommended</td><td><code>entity</code></td></tr>
            <tr><td><code>id_number</code></td><td>string</td><td>No</td><td>Company registration number, 3 to 50 characters. Screened together with the name (ID screening).</td></tr>
            <tr><td><code>nationality</code></td><td>string or array</td><td>No</td><td>Country of registration as 2-letter code(s), e.g. <code>"AE"</code> (at most 5)</td></tr>
          </tbody>
        </table></div>
        <p className="muted small"><code>dob</code> is for individuals only: leave it out when screening a company.</p>
        <Code lang="json">{`{ "name": "Acme Trading LLC", "type": "entity", "nationality": "AE" }`}</Code>
        <h4>Options for both</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>match_type</code></td><td>string</td><td>No</td><td><code>comprehensive</code> (default: also finds spelling variants, initials, word order and aliases) or <code>exact</code> (only this exact name).</td></tr>
            <tr><td><code>threshold</code></td><td>number</td><td>No</td><td>Minimum name-match score, 75 to 100 (lower values are screened at 75). Default <code>85</code>. Lower finds more possible matches.</td></tr>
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
    { "source": "C6", "reference": "5419", "listed_name": "Hafiz Muhammad Saeed", "score": 100, "…": "…" }
  ],
  "threshold": 85,
  "lists": {
    "C6":   { "generated": null, "count": null },
    "UN":   { "generated": null, "count": null },
    "OFAC": { "generated": null, "count": null },
    "HMT":  { "generated": null, "count": null }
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
  "lists": { "C6": { "…": "…" }, "UN": { "…": "…" }, "OFAC": { "…": "…" }, "HMT": { "…": "…" } },
  "lists_as_of": "2026-10-18T03:00:00.000Z"
}`}</Code>
        <div className="table-wrap"><table>
          <thead><tr><th>Hit field</th><th>Meaning</th></tr></thead>
          <tbody>
            <tr><td><code>source</code></td><td>Which list: <code>UN</code>, <code>OFAC</code>, <code>HMT</code> (UK), <code>EU</code> or <code>C6</code> (other global sanctions lists)</td></tr>
            <tr><td><code>reference</code></td><td>The entry's id on that list</td></tr>
            <tr><td><code>listed_name</code> / <code>matched_name</code></td><td>The listed name, and the name or alias on the entry that matched yours</td></tr>
            <tr><td><code>score</code></td><td>Name similarity, 0 to 100</td></tr>
            <tr><td><code>dob_match</code></td><td><code>true</code> when the birth year you sent matches the entry</td></tr>
            <tr><td><code>dob</code>, <code>nationality</code>, <code>programme</code>, <code>listed_on</code></td><td>Details from the list entry, to help you decide</td></tr>
            <tr><td><code>list_name</code>, <code>note</code></td><td>Name of the list or dataset, and a short note on how the name matched</td></tr>
            <tr><td><code>details</code></td><td>Every other field the list provider returned for the entry (may differ between entries)</td></tr>
            <tr><td><code>lists</code> (top level)</td><td>Each list checked (<code>C6</code>, <code>UN</code>, <code>OFAC</code>, <code>HMT</code>). <code>count</code> and <code>generated</code> may be <code>null</code></td></tr>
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

        <h2 id="gst">GST verification</h2>
        <p>Checks a <strong>GSTIN</strong> against the government GST records and returns its registration status, legal and trade name, taxpayer type, constitution, registration and cancellation dates, jurisdiction and principal place of business. The business name you send is compared with the registered names (<code>name_match</code>).</p>
        <Endpoint method="POST" path="/v1/gst/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>gstin</code></td><td>string</td><td>Yes</td><td>15-character GSTIN, e.g. <code>29ABCDE1234F1Z5</code> (state code, PAN, entity number, <code>Z</code>, check character)</td></tr>
            <tr><td><code>business_name</code></td><td>string</td><td>Yes</td><td>The business name you expect for this GSTIN, 2 to 100 characters. Compared with the legal and trade name.</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(gst)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Found
{
  "request_id": "7a2e…",
  "mode": "live",
  "gstin": "29AAACV1234C1Z5",
  "found": true,
  "valid": true,
  "gst_status": "Active",
  "active": true,
  "legal_name": "ABC DEMO Private Limited",
  "trade_name": "ABC DEMO",
  "business_name_entered": "ABC DEMO Private Limited",
  "name_match": "match",
  "pan": "AAACV1234C",
  "state": "Karnataka",
  "taxpayer_type": "Regular",
  "constitution_of_business": "Private Limited Company",
  "date_of_registration": "01/07/2017",
  "last_update_date": "01/02/2024",
  "cancellation_date": null,
  "nature_of_business_activities": ["Supplier of Services", "Recipient of Goods or Services"],
  "state_jurisdiction": "Karnataka",
  "center_jurisdiction": "Commissionerate of Central Tax, Bangalore",
  "principal_address": "12, MG Towers, MG Road, Bengaluru, Karnataka 560001",
  "principal_address_parts": { "flat_number": "12", "building_name": "MG Towers", "street": "MG Road", "city": "Bengaluru", "district": "Bengaluru Urban", "state": "Karnataka", "pincode": "560001", "…": "…" },
  "additional_addresses": []
}

// Not found (billed: the check was completed)
{ "request_id": "…", "mode": "live", "gstin": "33AAAAA0000A1Z9", "valid": false, "found": false, "message": "GSTIN not found in government records" }`}</Code>
        <div className="callout"><strong>Good to know:</strong> check <code>active</code> (or <code>gst_status</code>: Active, Cancelled, Suspended, Inactive) before trusting a GSTIN: a cancelled registration is still <code>found</code>. <code>name_match</code> is <code>match</code>, <code>partial</code>, <code>mismatch</code> or <code>null</code>; common short forms (Pvt, Ltd, Co, M/s, &amp;) are expanded before comparing. A GSTIN that is not on record is billed (the check was completed); only errors are refunded. Dates are <code>DD/MM/YYYY</code> as published by the GST portal.</div>

        <h2 id="bank">Bank account verification</h2>
        <p>Confirms a bank account exists and returns the <strong>account holder's name as registered with the bank</strong>, with the bank, branch and MICR. Works with all IMPS-enabled banks in India. This is a <strong>penny drop</strong>: ₹1 is sent to the account to check it, so the holder may see a ₹1 credit.</p>
        <Endpoint method="POST" path="/v1/bank/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>account_number</code></td><td>string</td><td>Yes</td><td>6 to 20 characters. Send it as a string so leading zeros are kept.</td></tr>
            <tr><td><code>ifsc</code></td><td>string</td><td>Yes</td><td>11-character IFSC of the branch, e.g. <code>HDFC0001234</code></td></tr>
            <tr><td><code>name</code></td><td>string</td><td>No</td><td>The name you expect, 2 to 100 characters. Compared with <code>name_at_bank</code> (<code>name_match</code>).</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(bank)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Valid account
{
  "request_id": "7a2e…",
  "mode": "live",
  "account_number": "026291800001191",
  "ifsc": "YESB0000262",
  "valid": true,
  "account_status": "VALID",
  "account_status_code": "ACCOUNT_IS_VALID",
  "name_at_bank": "ROHIT SHARMA",
  "name_entered": "Rohit Sharma",
  "name_match": "match",
  "bank_name": "YES BANK",
  "branch": "SANTACRUZ, MUMBAI",
  "city": "MUMBAI",
  "micr": "400532001",
  "reference_id": "5205950"
}

// Invalid account (billed: the check was completed)
{ "request_id": "…", "mode": "live", "account_number": "123456780000", "ifsc": "HDFC0001234", "valid": false, "account_status": "INVALID", "reason": "…", "name_entered": null }`}</Code>
        <div className="callout"><strong>Good to know:</strong> the bank's answer can take up to 30 seconds, so use a timeout of at least 45 seconds. If a request times out, check History before sending it again: the ₹1 may already have been sent. <code>name_match</code> is <code>match</code>, <code>partial</code>, <code>mismatch</code> or <code>null</code> (no name sent); titles such as Mr, Mrs and M/s are ignored. Valid and invalid accounts are both billed (the bank answered); only errors are refunded. Banks that are not on IMPS (e.g. Deutsche Bank) return <code>422 BANK_UNREACHABLE</code>, also not billed. An IFSC that is not in the RBI IFSC list returns <code>400 IFSC_NOT_FOUND</code> before any money is sent (not billed): the IMPS network only reads the bank code, so without this check a wrong branch IFSC could still pass.</div>

        <h2 id="bank-bulk">Bulk bank verification</h2>
        <p>Checks up to <strong>100 bank accounts in one request</strong> (penny drop, same as above). Submit the list, then poll with the <code>bulk_id</code> until <code>status</code> is <code>COMPLETED</code>. Clients can also upload a CSV file in the portal (Bank Account Verification → Bulk upload).</p>
        <Endpoint method="POST" path="/v1/bank/bulk" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>entries</code></td><td>array</td><td>Yes</td><td>1 to 100 accounts</td></tr>
            <tr><td><code>entries[].account_number</code></td><td>string</td><td>Yes</td><td>6 to 20 characters, as a string so leading zeros are kept</td></tr>
            <tr><td><code>entries[].ifsc</code></td><td>string</td><td>Yes</td><td>11-character IFSC of the branch</td></tr>
            <tr><td><code>entries[].name</code></td><td>string</td><td>No</td><td>Expected holder name, compared with <code>name_at_bank</code></td></tr>
            <tr><td><code>entries[].reference_id</code></td><td>string</td><td>No</td><td>Your own ID for the row (1 to 40 letters, digits or <code>. _ : / -</code>, unique in the request). Returned on that row so you can match results.</td></tr>
          </tbody>
        </table></div>
        <p>If any row has a mistake, nothing is run and you get <code>400 INVALID_ROWS</code> with an <code>error.rows</code> list (<code>row</code>, <code>code</code>, <code>message</code>). The same <code>account_number</code> + <code>ifsc</code> may appear only once per request (<code>DUPLICATE_ROW</code>): repeated penny drops to one account can get it blocked by the bank.</p>
        <Endpoint method="GET" path="/v1/bank/bulk/{bulk_id}" />
        <p>Returns the progress and every row. Free to call; poll every 5 to 10 seconds while <code>status</code> is <code>PROCESSING</code>. Use the same key mode (test or live) that submitted it.</p>
        <h4>Example</h4>
        <Tabs tabs={tabs(bankBulk)} />
        <h4>Response <span className="muted">202 Accepted (live, while processing) · 200 OK (completed)</span></h4>
        <Code lang="json">{`{
  "request_id": "7a2e…",
  "bulk_id": "6750c1f2a9e4b1d2c3f40a11",
  "created_at": "2026-12-01T10:15:00.000Z",
  "mode": "live",
  "status": "COMPLETED",       // PROCESSING, COMPLETED or FAILED
  "error": null,
  "total": 2, "pending": 0, "valid": 1, "invalid": 1, "failed": 0,
  "rows": [
    {
      "row": 1,
      "reference_id": "cust-1",
      "account_number": "026291800001191",
      "ifsc": "YESB0000262",
      "name_entered": "Rohit Sharma",
      "status": "VERIFIED",      // PENDING, VERIFIED (valid), NOT_VERIFIED (invalid) or FAILED
      "valid": true,
      "account_status": "VALID",
      "name_at_bank": "ROHIT SHARMA",
      "name_match": "match",
      "bank_name": "YES BANK",
      "branch": "SANTACRUZ, MUMBAI",
      "city": "MUMBAI",
      "micr": "400532001",
      "bank_reference_id": "5205950"
    },
    { "row": 2, "reference_id": "cust-2", "account_number": "50100012345678", "ifsc": "HDFC0001234",
      "name_entered": null, "status": "NOT_VERIFIED", "valid": false, "account_status": "INVALID", "reason": "…" }
  ]
}`}</Code>
        <div className="callout"><strong>Good to know:</strong> your balance must cover every row before the request runs (otherwise <code>402 WALLET_LOW</code> and nothing is charged). The request is billed once: bulk bank verification price per account × number of rows (e.g. ₹5 × 6 = ₹30), and the response shows <code>price_per_account</code>, <code>amount_charged</code> and <code>amount_refunded</code>; valid and invalid rows are billed; only rows that fail (a server or bank error) are refunded automatically. If the submit request times out, do not send it again straight away: check History in the portal first, because the ₹1 penny drops may already have gone out. Test keys answer every row at once from the sandbox data, free.</div>

        <h2 id="dl">Driving licence verification</h2>
        <p>Checks a driving licence against the transport department (Sarathi) records and returns the holder's name, father's or husband's name, status, validity, vehicle classes, issue date, address and photo. The date of birth must match the licence.</p>
        <Endpoint method="POST" path="/v1/dl/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>dl_number</code></td><td>string</td><td>Yes</td><td>Licence number starting with the state code, e.g. <code>KA0120190001234</code>. Spaces and dashes are ignored.</td></tr>
            <tr><td><code>dob</code></td><td>string</td><td>Yes</td><td>Holder's date of birth, <code>YYYY-MM-DD</code></td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(dl)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Found
{
  "request_id": "7a2e…",
  "mode": "live",
  "dl_number": "KA0120190001234",
  "dob": "1990-01-15",
  "found": true,
  "status": "Active",
  "active": true,
  "name": "ROHIT SHARMA",
  "father_or_husband_name": "RAMESH SHARMA",
  "date_of_issue": "2019-03-12",
  "date_of_last_transaction": "2019-03-12",
  "last_transacted_at": "RTO, BENGALURU",
  "addresses": [{ "type": "permanent", "address": "12, MG ROAD, BENGALURU, KARNATAKA 560001" }],
  "vehicle_classes": [{ "cov": "MCWG", "issue_date": "2019-03-12" }, { "cov": "LMV", "issue_date": "2019-03-12" }],
  "validity": {
    "non_transport": { "from": "2019-03-12", "to": "2039-01-14" },
    "transport": null,
    "hazardous_valid_till": null,
    "hill_valid_till": null
  },
  "badge_details": [],
  "photo_base64": "/9j/4AAQSkZJRg…"
}

// Not found, or wrong date of birth (billed: the check was completed)
{ "request_id": "…", "mode": "live", "dl_number": "KA0120000000001", "found": false, "active": false, "status": "NOT_FOUND", "message": "…" }`}</Code>
        <div className="callout"><strong>Good to know:</strong> check <code>active</code> (or <code>status</code>: Active, Expired, Suspended) and <code>validity</code> before accepting a licence. <code>vehicle_classes</code> uses the RTO codes, e.g. <code>MCWG</code> (motorcycle with gear), <code>LMV</code> (car), <code>TRANS</code> (commercial). <code>photo_base64</code> is a JPEG returned only in this response: we don't store it, so save it on your side if you need it. A licence that is not found (or whose date of birth doesn't match) is billed (the check was completed); only errors are refunded.</div>

        <h2 id="voter">Voter ID verification</h2>
        <p>Checks a Voter ID (<strong>EPIC</strong>) number against the Election Commission's electoral roll and returns the voter's name (also in the regional language), father's or husband's name, gender, age, address, assembly and parliamentary constituency, part, serial number and polling station.</p>
        <Endpoint method="POST" path="/v1/voter/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>epic_number</code></td><td>string</td><td>Yes</td><td>The Voter ID (EPIC) number, usually 3 letters and 7 digits, e.g. <code>ABC1234567</code></td></tr>
            <tr><td><code>name</code></td><td>string</td><td>No</td><td>The name you expect, 2 to 100 characters. Compared with the name on the roll (<code>name_match</code>).</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(voter)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Found
{
  "request_id": "7a2e…",
  "mode": "live",
  "epic_number": "ABC1234567",
  "found": true,
  "name": "Rohit Sharma",
  "name_in_regional_lang": "रोहित शर्मा",
  "name_entered": "Rohit Sharma",
  "name_match": "match",
  "age": "36",
  "dob": "1990-01-15",
  "gender": "Male",
  "relation_type": "Father",
  "relation_name": "Ramesh Sharma",
  "relation_name_in_regional_lang": "रमेश शर्मा",
  "address": "Ward 12, Sector 5, Noida",
  "district": "Gautam Buddha Nagar",
  "city": "Noida",
  "state": "Uttar Pradesh",
  "pincode": "201301",
  "assembly_constituency": "Noida (62)",
  "assembly_constituency_number": "62",
  "parliamentary_constituency": "Gautam Buddha Nagar",
  "parliamentary_constituency_number": "47",
  "part_number": "142",
  "part_name": "Sector 5 Ward",
  "serial_number": "312",
  "polling_station": "Govt. School Noida Sec 5"
}

// Not found (billed: the check was completed)
{ "request_id": "…", "mode": "live", "epic_number": "XYZ9999999", "found": false, "message": "Voter ID not found on the electoral roll", "name_entered": null }`}</Code>
        <div className="callout"><strong>Good to know:</strong> <code>age</code> is as printed on the electoral roll; <code>dob</code> is often <code>null</code>. <code>name_match</code> is <code>match</code>, <code>partial</code>, <code>mismatch</code> or <code>null</code> (no name sent). An EPIC number that is not on the roll is billed (the check was completed); only errors are refunded.</div>

        <h2 id="passport">Passport verification</h2>
        <p>Checks a passport application against the <strong>Passport Seva</strong> records using the <strong>file number</strong> printed on the application receipt (not the passport number in the passport) and the applicant's date of birth. Returns the applicant's name, the application type (Normal or Tatkal) and the date the application was received.</p>
        <Endpoint method="POST" path="/v1/passport/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>file_number</code></td><td>string</td><td>Yes</td><td>Passport application file number, 8 to 20 letters and digits, e.g. <code>PA1000000000001</code></td></tr>
            <tr><td><code>dob</code></td><td>string</td><td>Yes</td><td>Applicant's date of birth, <code>YYYY-MM-DD</code></td></tr>
            <tr><td><code>name</code></td><td>string</td><td>No</td><td>The name you expect, 2 to 100 characters. Compared with the applicant's name (<code>name_match</code>).</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(passport)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Found
{
  "request_id": "7a2e…",
  "mode": "live",
  "file_number": "PA1000000000001",
  "found": true,
  "name": "ROHIT SHARMA",
  "name_entered": "Rohit Sharma",
  "name_match": "match",
  "dob": "1990-01-15",
  "application_type": "Normal",
  "application_received_date": "2025-11-03"
}

// Not found, or wrong date of birth (billed: the check was completed)
{ "request_id": "…", "mode": "live", "file_number": "PA1000000000009", "found": false, "message": "…", "name_entered": null }`}</Code>
        <div className="callout"><strong>Good to know:</strong> this confirms that a passport <em>application</em> exists for that person; it does not return the passport number or its expiry. <code>name_match</code> is <code>match</code>, <code>partial</code>, <code>mismatch</code> or <code>null</code> (no name sent). An application that is not found (or whose date of birth doesn't match) is billed (the check was completed); only errors are refunded.</div>

        <h2 id="court-search">Court case search</h2>
        <p>Searches Indian court records (Supreme Court, High Courts, district courts and tribunals) for cases where a person or company is a party. Instant. Each call (each page) is billed, whether or not cases are found.</p>
        <Endpoint method="POST" path="/v1/court/search" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>name</code></td><td>string</td><td>Yes</td><td>Person or company name, 2 to 100 characters</td></tr>
            <tr><td><code>party</code></td><td>string</td><td>No</td><td><code>any</code> (default), <code>petitioner</code> or <code>respondent</code></td></tr>
            <tr><td><code>match</code></td><td>string</td><td>No</td><td><code>all</code> words (default), exact <code>phrase</code>, or <code>fuzzy</code> (spelling variations)</td></tr>
            <tr><td><code>court_levels</code></td><td>string[]</td><td>No</td><td>Any of <code>SC</code>, <code>HC</code>, <code>DC</code>, <code>TRIBUNAL</code>. Leave out for all courts.</td></tr>
            <tr><td><code>page</code>, <code>page_size</code></td><td>number</td><td>No</td><td>Page 1 to 50 (default 1); 1 to 50 cases per page (default 20). Newest filings first.</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(courtSearch)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "7a2e…",
  "mode": "live",
  "name": "Rohit Sharma",
  "party": "any",
  "total_cases": 2,
  "total_is_estimate": false,
  "page": 1, "page_size": 20, "total_pages": 1, "has_next_page": false,
  "cases": [
    {
      "cnr": "DLHC010012342024",
      "title": "Rohit Sharma vs ABC Traders Pvt Ltd",
      "case_type": "CS(COMM)",
      "case_number": "CS(COMM)/245/2024",
      "case_status": "PENDING",
      "court_code": "DLHC01",
      "court_level": "HC",
      "filing_date": "2024-03-12",
      "next_hearing_date": "2026-12-18",
      "decision_date": null,
      "petitioners": ["Rohit Sharma"],
      "respondents": ["ABC Traders Pvt Ltd"],
      "petitioner_advocates": ["Anil Mehta"],
      "judges": ["Hon. Justice R. Kumar"],
      "acts_and_sections": ["Commercial Courts Act, 2015"]
    }
  ]
}`}</Code>
        <div className="callout"><strong>Good to know:</strong> this matches on the name only, so common names return cases of other people with the same name. For an identity-matched check with a risk score, use the <a href="#legal-check">Legal check</a>. When <code>total_is_estimate</code> is true, <code>total_cases</code> is a lower bound.</div>

        <h2 id="court-case">Court case detail</h2>
        <p>The full record of one case, by its 16-character CNR number (from a <a href="#court-search">court case search</a> or the case papers): parties and advocates, judges, acts and sections, FIR details, hearing history, and orders and judgments. Instant. Billed per case; refunded if the CNR is not found or on error.</p>
        <Endpoint method="GET" path="/v1/court/case/{cnr}" />
        <h4>Path parameter</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>cnr</code></td><td>string</td><td>Yes</td><td>CNR number: 4 letters, 2 letters or digits, then 10 digits, e.g. <code>DLHC010012342024</code>. Spaces and dashes are ignored.</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(courtCase)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`{
  "request_id": "7a2e…",
  "mode": "live",
  "cnr": "DLHC010012342024",
  "title": "Rohit Sharma vs ABC Traders Pvt Ltd",
  "case_type": "CS(COMM)",
  "case_number": "CS(COMM)/245/2024",
  "filing_number": "CS(COMM)/1871/2024",
  "case_status": "PENDING",
  "court_name": "Delhi High Court",
  "court_number": "12",
  "district": "New Delhi", "state": "Delhi",
  "filing_date": "2024-03-12", "registration_date": "2024-03-15",
  "first_hearing_date": "2024-04-02", "last_hearing_date": "2026-10-14", "next_hearing_date": "2026-12-18",
  "decision_date": null, "purpose": "Arguments", "disposal_type": null,
  "petitioners": ["Rohit Sharma"], "respondents": ["ABC Traders Pvt Ltd"],
  "petitioner_advocates": ["Anil Mehta"], "respondent_advocates": ["Neha Kapoor"],
  "judges": ["Hon. Justice R. Kumar"],
  "acts_and_sections": "Commercial Courts Act, 2015",
  "fir": null,
  "hearings": [ { "date": "2026-10-14", "judge": "Hon. Justice R. Kumar", "purpose": "Arguments" } ],
  "interim_orders": [ { "date": "2026-10-14", "description": "Arguments heard in part. List on next date.", "file": "DLHC010012342024_2026-10-14.pdf" } ],
  "judgments": [],
  "tagged_matters": [],
  "counts": { "hearings": 9, "orders": 3, "judgments": 0, "interlocutory_applications": 0 }
}`}</Code>
        <div className="callout"><strong>Errors:</strong> <code>400 INVALID_CNR</code> for a malformed CNR; <code>404 CASE_NOT_FOUND</code> when no case has that CNR (refunded). <code>fir</code> is <code>null</code> when the case has no FIR. Dates are <code>YYYY-MM-DD</code>.</div>

        <h2 id="legal-check">Legal check</h2>
        <p>A litigation background check on a person or company. It screens court records, matches cases using the name, father's name, address and date of birth (or CIN, GSTIN and directors for a company), and returns a risk score with the matched cases. It runs in the background (about 1–2 minutes): submit it, then poll until it finishes. Billed once when accepted; refunded if it fails.</p>
        <Endpoint method="POST" path="/v1/legal-check" />
        <p>Set <code>subject_type</code> to <code>individual</code> or <code>company</code>, then send the fields for that type.</p>
        <h4>Check an individual</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>subject_type</code></td><td>string</td><td>No</td><td><code>individual</code> (the default)</td></tr>
            <tr><td><code>name</code></td><td>string</td><td>Yes</td><td>Full name, 2 to 100 characters</td></tr>
            <tr><td><code>father_name</code></td><td>string</td><td>Yes</td><td>Father's name, 2 to 100 characters</td></tr>
            <tr><td><code>date_of_birth</code></td><td>string</td><td>Yes</td><td><code>YYYY-MM-DD</code>, a past date</td></tr>
            <tr><td><code>addresses</code></td><td>string[]</td><td>Yes</td><td>1 to 5 addresses of the person</td></tr>
            <tr><td><code>aliases</code></td><td>string[]</td><td>No</td><td>Up to 5 other names the person is known by</td></tr>
            <tr><td><code>gender</code></td><td>string</td><td>No</td><td><code>male</code>, <code>female</code> or <code>other</code></td></tr>
          </tbody>
        </table></div>
        <Code lang="json">{`{
  "subject_type": "individual",
  "name": "Rohit Sharma",
  "father_name": "Suresh Sharma",
  "date_of_birth": "1990-01-15",
  "addresses": ["Sector 5, Noida, Uttar Pradesh"]
}`}</Code>
        <h4>Check a company</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>subject_type</code></td><td>string</td><td>Yes</td><td><code>company</code></td></tr>
            <tr><td><code>company_name</code></td><td>string</td><td>Yes</td><td>Company name, 2 to 150 characters</td></tr>
            <tr><td><code>cin</code></td><td>string</td><td>No</td><td>Corporate Identification Number</td></tr>
            <tr><td><code>gst</code></td><td>string</td><td>No</td><td>GSTIN</td></tr>
            <tr><td><code>pan</code></td><td>string</td><td>No</td><td>Company PAN</td></tr>
            <tr><td><code>company_type</code></td><td>string</td><td>No</td><td>e.g. <code>Private Limited</code>, <code>LLP</code>. Context only, not checked against the registry.</td></tr>
            <tr><td><code>directors</code></td><td>string[]</td><td>No</td><td>Up to 10 director names</td></tr>
            <tr><td><code>addresses</code></td><td>string[]</td><td>No</td><td>Up to 5 registered addresses. Improves matching.</td></tr>
          </tbody>
        </table></div>
        <Code lang="json">{`{
  "subject_type": "company",
  "company_name": "ABC Traders Pvt Ltd",
  "cin": "U12345DL2015PTC123456",
  "directors": ["Rohit Sharma"],
  "addresses": ["Connaught Place, New Delhi"]
}`}</Code>
        <h4>Options for both</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>purpose</code></td><td>string</td><td>No</td><td>Your purpose, e.g. <code>vendor_onboarding</code>, <code>employee_screening</code>, <code>loan_underwriting</code></td></tr>
            <tr><td><code>client_ref_no</code></td><td>string</td><td>No</td><td>Your own reference, up to 60 characters</td></tr>
            <tr><td><code>ticket_size</code></td><td>number</td><td>No</td><td>Loan or deal amount in ₹. Business context for the risk assessment.</td></tr>
            <tr><td><code>notes</code></td><td>string</td><td>No</td><td>Up to 500 characters of extra context about the subject</td></tr>
          </tbody>
        </table></div>
        <Endpoint method="GET" path="/v1/legal-check/{check_id}" />
        <p>Poll every 5 seconds (the response has a <code>Retry-After</code> header while running). <code>status</code> is <code>queued</code>, <code>running</code>, <code>completed</code> or <code>failed</code>. Test keys return the completed sample report straight from the POST.</p>
        <h4>Example</h4>
        <Tabs tabs={tabs(legalCheck)} />
        <h4>Response</h4>
        <Code lang="json">{`// POST → 202 Accepted
{ "request_id": "…", "mode": "live", "check_id": "6650f1c2a4…", "subject_type": "individual", "subject": "Rohit Sharma", "father_name": "Suresh Sharma", "status": "queued", "estimated_seconds": 90 }

// GET once completed → 200 OK
{
  "request_id": "…", "mode": "live", "check_id": "6650f1c2a4…",
  "subject_type": "individual", "subject": "Rohit Sharma", "father_name": "Suresh Sharma",
  "status": "completed",
  "risk": { "score": 62, "band": "elevated", "headline": "1 pending commercial suit and 1 disposed cheque-bounce case", "rationale": ["…"], "confidence": 0.82 },
  "summary": { "total_matches": 2, "strong_matches": 2, "records_screened": 148, "pending_matters": 1, "next_hearing_date": "2026-12-18" },
  "matches": [
    { "category": "litigation", "cnr": "DLHC010012342024", "case_number": "CS(COMM)/245/2024", "title": "Rohit Sharma vs ABC Traders Pvt Ltd",
      "nature": "civil", "status": "pending", "filing_date": "2024-03-12", "next_hearing_date": "2026-12-18",
      "court": { "name": "Delhi High Court", "type": "HC", "state": "Delhi" }, "role": "petitioner",
      "acts": ["Commercial Courts Act, 2015"], "sections": [], "match_confidence": 91, "match_band": "confirmed", "severity": "medium", "convicted": false,
      "party": { "name": "Rohit Sharma", "father_name": "Suresh Sharma", "date_of_birth": "1990-01-15", "age": null, "address": "Sector 5, Noida, Uttar Pradesh" },
      "matched_on": { "name": true, "father_name": true, "date_of_birth": true, "address": true } }
  ],
  "completed_at": "…"
}

// Failed (refunded)
{ "request_id": "…", "mode": "live", "check_id": "…", "status": "failed", "error": { "code": "…", "message": "…" } }`}</Code>
        <div className="callout"><strong>Good to know:</strong> <code>match_band</code> says how sure the identity match is: <code>confirmed</code>, <code>probable</code> or <code>possible</code> (same name, not confirmed). <code>strong_matches</code> counts confirmed and probable. <code>risk.band</code> rates the cases themselves. This covers court records only, not sanctions, PEP or defaulter lists: use <a href="#sanctions">Sanctions screening</a> for those.</div>
        <div className="callout"><strong>Submit errors:</strong> <code>429 BUSY</code> when too many legal checks are already running (try again in a minute); <code>503 SERVICE_UNAVAILABLE</code> when new legal checks are paused for a short while; <code>422 INVALID_REQUEST</code> when the court-records service can't accept the details. All three are refunded in full.</div>
        <h4>Report as a PDF</h4>
        <Endpoint method="GET" path="/v1/legal-check/{check_id}/pdf" />
        <p>Returns the finished report as a PDF file (<code>application/pdf</code>): risk band and score, the subject's details, and every matched case. Free. Returns <code>409 NOT_READY</code> while the check is still <code>queued</code> or <code>running</code>, and <code>409 CHECK_FAILED</code> if it failed. Test-key checks are not stored, so they have no PDF (download a sample from the portal in Test mode).</p>
        <Code lang="bash">{`curl ${B}/v1/legal-check/6650f1c2a4…/pdf \\
  -H "X-API-Key: $VERIFITECH_API_KEY" \\
  -o legal-check.pdf`}</Code>
        
        <h2 id="aadhaar-validation">Aadhaar validation</h2>
        <p>Checks that an <strong>Aadhaar number</strong> exists in the UIDAI records, without an OTP. Returns the gender, age range, state and whether a mobile number is linked. Get the customer's consent before you call it.</p>
        <Endpoint method="POST" path="/v1/aadhaar-validation/verify" />
        <h4>Request body</h4>
        <div className="table-wrap"><table>
          <thead><tr><th>Field</th><th>Type</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>aadhaar_number</code></td><td>string</td><td>Yes</td><td>12-digit Aadhaar number; spaces and dashes are ignored. The check digit is validated before the call.</td></tr>
          </tbody>
        </table></div>
        <h4>Example</h4>
        <Tabs tabs={tabs(aadhaarVal)} />
        <h4>Response <span className="muted">200 OK</span></h4>
        <Code lang="json">{`// Found
{
  "request_id": "7a2e…",
  "mode": "live",
  "aadhaar_number": "499118665246",
  "found": true,
  "age_range": "30-40",
  "gender": "M",
  "state": "Karnataka",
  "mobile_linked": true,
  "mobile_last_digits": "210",
  "less_info": false,
  "remarks": "success"
}

// Aadhaar number does not exist (billed: the check was completed)
{ "request_id": "…", "mode": "live", "aadhaar_number": "234567900000", "found": false, "message": "…" }`}</Code>
        <div className="callout"><strong>Good to know:</strong> the response echoes the Aadhaar number you sent; it is stored masked (last 4 digits) in History. <code>gender</code> is <code>M</code>, <code>F</code> or <code>T</code>. <code>mobile_last_digits</code> are the last 3 digits of the linked mobile. <code>less_info: true</code> means UIDAI returned limited details. An Aadhaar number that doesn't exist is billed (the check was completed); only errors are refunded.</div>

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
              ['AAACV1234C', true, 'ABC DEMO Private Limited', 'company', null],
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
  "name": "ABC DEMO Private Limited",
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
        <p className="muted small">With a test key, the name <code>Hafiz Muhammad Saeed</code> <CopyButton text="Hafiz Muhammad Saeed" label="Copy" /> returns <code>possible_match</code> with sample hits, and spelling variants such as <code>Hafeez Mohammed Sayed</code> match too. Other names return <code>clear</code>. Names are real list data in live mode, so they are never refused there.</p>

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
            <tr><td>GST verify</td><td><code>29AAACV1234C1Z5</code></td><td><code>gst_status: Active</code>, ABC DEMO Private Limited</td></tr>
            <tr><td>GST verify</td><td><code>27AAAFT4321H1ZM</code></td><td><code>gst_status: Cancelled</code>, <code>active: false</code></td></tr>
            <tr><td>GST verify</td><td>Any other valid GSTIN</td><td><code>found: false</code> (not found)</td></tr>
            <tr><td>Bank verify</td><td>Account <code>026291800001191</code> with IFSC <code>YESB0000262</code>, or <code>50100012345678</code> with IFSC <code>HDFC0001234</code> (a wrong IFSC returns <code>valid: false</code>)</td><td><code>valid: true</code>, sample holder name and bank</td></tr>
            <tr><td>Bank verify</td><td>Any other account number</td><td><code>valid: false</code> (invalid account)</td></tr>
            <tr><td>Bulk bank</td><td>Same accounts as Bank verify, up to 100 per request</td><td>Completes at once (<code>status: COMPLETED</code>), each row answered as above</td></tr>
            <tr><td>Driving licence</td><td><code>KA0120190001234</code> with dob <code>1990-01-15</code></td><td><code>status: Active</code>, Rohit Sharma</td></tr>
            <tr><td>Driving licence</td><td><code>MH0220100005678</code> with dob <code>1985-06-20</code></td><td><code>status: Expired</code>, <code>active: false</code></td></tr>
            <tr><td>Driving licence</td><td>Any other licence, or a wrong date of birth</td><td><code>found: false</code></td></tr>
            <tr><td>Voter ID</td><td><code>ABC1234567</code></td><td><code>found: true</code>, Rohit Sharma, Noida</td></tr>
            <tr><td>Voter ID</td><td>Any other EPIC number</td><td><code>found: false</code></td></tr>
            <tr><td>Passport</td><td><code>PA1000000000001</code> with dob <code>1990-01-15</code></td><td><code>found: true</code>, Rohit Sharma, Normal</td></tr>
            <tr><td>Passport</td><td><code>PA1000000000002</code> with dob <code>1985-06-20</code></td><td><code>found: true</code>, Priya Nair, Tatkal</td></tr>
            <tr><td>Passport</td><td>Any other file number, or a wrong date of birth</td><td><code>found: false</code></td></tr>
            <tr><td>Court case search</td><td>Name <code>Rohit Sharma</code></td><td>2 cases (1 as petitioner, 1 as respondent)</td></tr>
            <tr><td>Court case search</td><td>Name <code>ABC Traders Pvt Ltd</code></td><td>1 case (as respondent)</td></tr>
            <tr><td>Court case search</td><td>Any other name</td><td><code>total_cases: 0</code></td></tr>
            <tr><td>Court case detail</td><td>CNR <code>DLHC010012342024</code> or <code>UPGB020045672019</code></td><td>Full sample case record</td></tr>
            <tr><td>Court case detail</td><td>Any other valid CNR, e.g. <code>MHMU010099992023</code></td><td><code>404 CASE_NOT_FOUND</code></td></tr>
            <tr><td>Legal check</td><td>Individual <code>Rohit Sharma</code>, father <code>Suresh Sharma</code>, DOB <code>1990-01-15</code>, address containing <code>Noida</code></td><td>Exact match: risk elevated, 2 cases <code>match_band: confirmed</code> (<code>matched_on</code> all true) plus 2 similar-name cases (<code>possible</code>)</td></tr>
            <tr><td>Legal check</td><td><code>Rohit Sharma</code> with only some of father's name / DOB / address matching</td><td>Partial match: risk moderate, 2 cases <code>match_band: probable</code> plus 2 similar-name cases</td></tr>
            <tr><td>Legal check</td><td><code>Rohit Sharma</code> with none of father's name / DOB / address matching</td><td>Similar name: risk clear, 4 cases <code>match_band: possible</code></td></tr>
            <tr><td>Legal check</td><td>Individual <code>Rohit Verma</code></td><td>Similar names only: risk clear, 2 cases with <code>match_band: possible</code></td></tr>
            <tr><td>Legal check</td><td>Company <code>ABC Traders Pvt Ltd</code></td><td>Found: risk moderate, 1 matched case</td></tr>
            <tr><td>Legal check</td><td>Any other name or company</td><td>Not found: risk clear, no cases</td></tr>
            <tr><td>Aadhaar validation</td><td><code>499118665246</code></td><td><code>found: true</code>, Karnataka</td></tr>
            <tr><td>Aadhaar validation</td><td>Any other valid Aadhaar number</td><td><code>found: false</code></td></tr>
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
            <tr><td className="strong">Requests per key</td><td>{L} per minute, across all <code>/v1</code> endpoints together (PAN, Aadhaar init, Aadhaar fetch, Aadhaar → PAN, sanctions, CIBIL, GST, bank, driving licence, Voter ID, passport, Aadhaar validation, court search, legal check)</td></tr>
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
            <tr><td>403</td><td><code>SERVICE_DISABLED</code></td><td>This verification is switched off for your account</td><td>Ask your administrator to enable it</td></tr>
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
