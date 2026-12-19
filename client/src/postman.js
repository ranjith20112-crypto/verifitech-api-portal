// Builds a Postman v2.1 collection + environments for the Verifitech developer API.
// Used by the Integration guide (download buttons) and to generate the files in /postman.

const json = (o) => JSON.stringify(o, null, 2);
const headers = [
  { key: 'X-API-Key', value: '{{api_key}}', type: 'text' },
  { key: 'Content-Type', value: 'application/json', type: 'text' },
];
const req = (name, path, body, tests, description, prerequest) => ({
  name,
  event: [
    ...(prerequest ? [{ listen: 'prerequest', script: { type: 'text/javascript', exec: prerequest } }] : []),
    ...(tests ? [{ listen: 'test', script: { type: 'text/javascript', exec: tests } }] : []),
  ],
  request: {
    method: 'POST',
    header: headers,
    body: { mode: 'raw', raw: json(body), options: { raw: { language: 'json' } } },
    url: { raw: `{{base_url}}${path}`, host: ['{{base_url}}'], path: path.split('/').filter(Boolean) },
    description,
  },
});

// Guards so sample-data requests never create billed checks with a live key
const isLive = "const live = String(pm.variables.get('api_key') || '').startsWith('vt_live_');";
const skipIfLive = [isLive, "if (live) { console.log('Skipped: this request is for test keys only (it would be billed with a live key).'); pm.execution.skipRequest(); }"];
const skipSampleAadhaarIfLive = [
  isLive,
  "const b = JSON.parse(pm.request.body.raw || '{}');",
  "if (live && (b.mobile === '9876543210' || b.emailId === 'customer@example.com')) { console.log('Skipped: replace the sample mobile/email with real customer details before using a live key.'); pm.execution.skipRequest(); }",
];

const common = [
  "pm.test('Responds within 30 s', () => pm.expect(pm.response.responseTime).to.be.below(30000));",
  "const r = pm.response.json();",
  "pm.test('Has request_id', () => pm.expect(r.request_id || (r.error && r.error.request_id)).to.be.a('string'));",
  "if (r.mode) console.log('Mode:', r.mode);",
  "if (r.error) console.log('Error:', r.error.code, '-', r.error.message);",
];

export function buildCollection(baseUrl) {
  return {
    info: {
      name: 'Verifitech API',
      description: 'PAN, Aadhaar (DigiLocker), Aadhaar → PAN, sanctions screening, CIBIL credit reports, GST, bank account, driving licence, Voter ID, passport verification, Aadhaar validation, court case search and legal checks.\n\n1. Import this collection and the TEST / LIVE environments.\n2. Paste your key from API Portal → API Keys into the environment\'s api_key.\n3. Select the environment (top right) and click Send.\n\nTest keys (vt_test_…) return sample data and are free. Live keys (vt_live_…) check real records and are billed to your account.',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [
      { key: 'base_url', value: baseUrl },
      { key: 'transaction_id', value: '' },
      { key: 'bulk_id', value: '' },
    ],
    item: [
      {
        name: 'PAN',
        item: [
          req('Verify PAN', '/v1/pan/verify', { pan: 'ABCDE1234F', name: 'Rohit Sharma', dob: '1990-01-15' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('Has verified flag', () => pm.expect(r.verified).to.be.a('boolean'));",
          ], 'Test key: ABCDE1234F + Rohit Sharma + 1990-01-15 → all match. Live key: replace with a real PAN, name and DOB (each completed live check is billed).'),
          req('Verify PAN: not found (test key)', '/v1/pan/verify', { pan: 'AAAAA0000A', name: 'Test User', dob: '1990-01-15' }, [
            ...common,
            "if (r.mode === 'test') pm.test('Sandbox: not found', () => pm.expect(r.verified).to.eql(false));",
          ], 'Test keys only. A PAN whose digits are 0000 returns verified: false. Skipped automatically with a live key (a real check would be billed).', skipIfLive),
          req('Invalid PAN (400, never charged)', '/v1/pan/verify', { pan: 'BAD', name: 'Test User', dob: '1990-01-15' }, [
            ...common,
            "pm.test('Status 400 INVALID_PAN', () => { pm.response.to.have.status(400); pm.expect(r.error.code).to.eql('INVALID_PAN'); });",
          ]),
        ],
      },
      {
        name: 'Aadhaar (DigiLocker)',
        item: [
          req('1. Start: create DigiLocker link', '/v1/aadhaar/init', {
            firstName: 'Asha', lastName: 'Verma', mobile: '9876543210', redirectionUrl: 'https://example.com/kyc/done',
          }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('Has transaction_id and kyc_url', () => { pm.expect(r.transaction_id).to.be.a('string'); pm.expect(r.kyc_url).to.be.a('string'); });",
            "if (r.transaction_id) { pm.collectionVariables.set('transaction_id', r.transaction_id); console.log('Saved transaction_id', r.transaction_id); console.log('Open this link to complete DigiLocker:', r.kyc_url); }",
          ], 'Saves transaction_id automatically for step 2. Live: replace the sample details with your real customer\'s (the sample mobile is skipped with a live key), open kyc_url, complete DigiLocker, then run step 2. Test: mobile ending 0000 = declined, 1111 = pending, else verified.', skipSampleAadhaarIfLive),
          req('2. Fetch result', '/v1/aadhaar/fetch', { transaction_id: '{{transaction_id}}' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('status is pending / verified / failed', () => pm.expect(['pending', 'verified', 'failed']).to.include(r.status));",
            "if (r.status === 'verified') console.log('Verified:', r.data.name, r.data.masked_aadhaar);",
            "if (r.status === 'pending') console.log('Customer has not finished DigiLocker yet. Send again in a few seconds.');",
          ], 'Uses the transaction_id saved by step 1. Free: poll until status is verified or failed.'),
        ],
      },
      {
        name: 'Aadhaar → PAN check',
        item: [
          req('Check PAN linked to Aadhaar (test key)', '/v1/aadhaar-pan/check', { aadhaar: '499118665246' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('Has verified flag', () => pm.expect(r.verified).to.be.a('boolean'));",
            "if (r.verified) console.log('Linked PAN:', r.masked_pan);",
          ], 'Test key: returns a sample masked PAN (an Aadhaar ending 0000 = no PAN linked). Live key: duplicate this request and use your customer\'s real Aadhaar (each completed live check is billed). The sample number is skipped automatically with a live key.', skipIfLive),
        ],
      },
      {
        name: 'Sanctions screening',
        item: [
          req('Screen a name', '/v1/sanctions/screen', { name: 'Hafiz Muhammad Saeed', type: 'individual', dob: '1950' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('result is clear / possible_match', () => pm.expect(['clear', 'possible_match']).to.include(r.result));",
            "if (r.result === 'possible_match') console.log(r.hit_count + ' possible match(es):', r.hits.map((h) => h.source + ' ' + h.listed_name + ' (' + h.score + ')').join(', '));",
          ], 'Test key: this name returns possible_match with sample hits; any other name is clear. Live key: screens the real UN, OFAC, UK HMT and global sanctions lists (each completed screening is billed).'),
        ],
      },
      {
        name: 'CIBIL credit report',
        item: [
          req('Bureau report (score + summary)', '/v1/cibil/report', { fullname: 'Rahul Kumar', pan: 'ABCDE1234F', gender: 'male', mobile: '9876543210' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('credit_score is a number or null', () => pm.expect(r.credit_score === null || typeof r.credit_score === 'number').to.be.true);",
            "console.log('Score:', r.credit_score, JSON.stringify(r.summary));",
          ], 'Test key: a sample score (PAN AAAAA0000A = no credit history). Live key: duplicate this request with your customer\'s real details and consent (each report is billed). The sample is skipped automatically with a live key.', skipIfLive),
          req('PDF report (score + PDF)', '/v1/cibil/pdf', { fullname: 'Rahul Kumar', pan: 'ABCDE1234F', gender: 'male', mobile: '9876543210' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "console.log('Score:', r.credit_score, '| PDF:', r.report_pdf_url || 'none (test mode)');",
          ], 'Returns the score and report_pdf_url. Download the PDF with a GET to that URL using the same X-API-Key header. Test key: sample score, no PDF. Live key: each report is billed; the sample is skipped automatically.', skipIfLive),
        ],
      },
      {
        name: 'GST verification',
        item: [
          req('Verify a GSTIN', '/v1/gst/verify', { gstin: '29AAACV1234C1Z5', business_name: 'ABC DEMO Private Limited' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('found is true / false', () => pm.expect(r.found).to.be.a('boolean'));",
            "console.log(r.found ? r.gst_status + ' | ' + r.legal_name + ' | name ' + r.name_match : 'GSTIN not found');",
          ], 'Test key: 29AAACV1234C1Z5 is active, 27AAAFT4321H1ZM is cancelled, any other GSTIN is not found. Live key: checks the real GST records (each completed check is billed, found or not found; only errors are refunded).'),
        ],
      },
      {
        name: 'Bank account verification',
        item: [
          req('Verify a bank account (penny drop)', '/v1/bank/verify', { account_number: '026291800001191', ifsc: 'YESB0000262', name: 'Rohit Sharma' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('valid is true / false', () => pm.expect(r.valid).to.be.a('boolean'));",
            "console.log(r.valid ? 'Valid: ' + r.name_at_bank + ' | ' + r.bank_name + ' | name ' + r.name_match : 'Invalid: ' + r.reason);",
          ], 'Test key: 026291800001191 (IFSC YESB0000262) and 50100012345678 (IFSC HDFC0001234) are valid; any other account, or a wrong IFSC, is invalid. Live key: sends ₹1 to the real account (valid and invalid accounts are billed; only errors are refunded). The sample is skipped automatically with a live key.', skipIfLive),
          req('Bulk: submit up to 100 accounts', '/v1/bank/bulk', { entries: [
            { reference_id: 'cust-1', account_number: '026291800001191', ifsc: 'YESB0000262', name: 'Rohit Sharma' },
            { reference_id: 'cust-2', account_number: '50100012345678', ifsc: 'HDFC0001234' },
            { reference_id: 'cust-3', account_number: '50100012345678', ifsc: 'SBIN0001234' },
          ] }, [
            ...common,
            "pm.test('Accepted', () => pm.expect([200, 202]).to.include(pm.response.code));",
            "if (r.bulk_id) { pm.collectionVariables.set('bulk_id', r.bulk_id); console.log('Saved bulk_id', r.bulk_id, '| status', r.status); }",
            "(r.rows || []).forEach((x) => console.log(x.reference_id + ' | ' + x.status + ' | ' + (x.name_at_bank || x.reason || '')));",
          ], 'Saves bulk_id for the next request. Test key: every row is answered at once from the sample data (cust-3 has a wrong IFSC, so it is invalid). Live key: rows are checked by the bank; poll the next request until status is COMPLETED (valid and invalid rows are billed at the bulk bank price; only failed rows are refunded). The sample is skipped automatically with a live key.', skipIfLive),
          {
            name: 'Bulk: get results',
            event: [{ listen: 'test', script: { type: 'text/javascript', exec: [
              ...common,
              "pm.test('Status 200', () => pm.response.to.have.status(200));",
              "console.log(r.status + ' | valid ' + r.valid + ' | invalid ' + r.invalid + ' | pending ' + r.pending);",
            ] } }],
            request: { method: 'GET', header: [{ key: 'X-API-Key', value: '{{api_key}}' }], url: '{{base_url}}/v1/bank/bulk/{{bulk_id}}', description: 'Uses the bulk_id saved by the submit request. Free: poll every 5 to 10 seconds while status is PROCESSING.' },
          },
        ],
      },
      {
        name: 'Driving licence verification',
        item: [
          req('Verify a driving licence', '/v1/dl/verify', { dl_number: 'KA0120190001234', dob: '1990-01-15' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('found is true / false', () => pm.expect(r.found).to.be.a('boolean'));",
            "console.log(r.found ? r.name + ' | ' + r.status + ' | ' + (r.vehicle_classes || []).map((c) => c.cov).join(', ') : 'Licence not found');",
          ], 'Test key: KA0120190001234 with 1990-01-15 is active, MH0220100005678 with 1985-06-20 is expired; anything else is not found. Live key: checks the real transport department records (each completed check is billed, found or not found; only errors are refunded). The sample is skipped automatically with a live key.', skipIfLive),
        ],
      },
      {
        name: 'Voter ID verification',
        item: [
          req('Verify a Voter ID (EPIC)', '/v1/voter/verify', { epic_number: 'ABC1234567', name: 'Rohit Sharma' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('found is true / false', () => pm.expect(r.found).to.be.a('boolean'));",
            "console.log(r.found ? r.name + ' | ' + r.state + ' | ' + r.assembly_constituency + ' | name ' + r.name_match : 'Voter ID not found');",
          ], 'Test key: ABC1234567 is found, any other EPIC number is not found. Live key: checks the real electoral roll (each completed check is billed, found or not found; only errors are refunded). The sample is skipped automatically with a live key.', skipIfLive),
        ],
      },
      {
        name: 'Passport verification',
        item: [
          req('Verify a passport application', '/v1/passport/verify', { file_number: 'PA1000000000001', dob: '1990-01-15', name: 'Rohit Sharma' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('found is true / false', () => pm.expect(r.found).to.be.a('boolean'));",
            "console.log(r.found ? r.name + ' | ' + r.application_type + ' | received ' + r.application_received_date : 'Application not found');",
          ], 'Test key: PA1000000000001 with 1990-01-15 and PA1000000000002 with 1985-06-20 are found; anything else is not found. Live key: checks the real Passport Seva records (each completed check is billed, found or not found; only errors are refunded). The sample is skipped automatically with a live key.', skipIfLive),
        ],
      },
      {
        name: 'Court case search',
        item: [
          req('Search court cases by name', '/v1/court/search', { name: 'Rohit Sharma', party: 'any', page: 1, page_size: 20 }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('cases is an array', () => pm.expect(r.cases).to.be.an('array'));",
            "console.log(r.total_cases + ' case(s)'); (r.cases || []).forEach((c) => console.log(c.cnr + ' | ' + c.title + ' | ' + c.case_status));",
            "if (r.cases && r.cases[0] && r.cases[0].cnr) pm.collectionVariables.set('cnr', r.cases[0].cnr);",
          ], 'Test key: Rohit Sharma returns 2 sample cases; any other name returns none. Live key: searches real Indian court records (each search is billed). Saves the first case\'s CNR for the next request.', skipIfLive),
          {
            name: 'Get full case detail by CNR',
            event: [
              { listen: 'prerequest', script: { type: 'text/javascript', exec: [...skipIfLive, "if (!pm.collectionVariables.get('cnr')) pm.collectionVariables.set('cnr', 'DLHC010012342024');"] } },
              { listen: 'test', script: { type: 'text/javascript', exec: [
                ...common,
                "pm.test('Status 200', () => pm.response.to.have.status(200));",
                "pm.test('hearings is an array', () => pm.expect(r.hearings).to.be.an('array'));",
                "console.log(r.cnr + ' | ' + r.title + ' | ' + r.case_status + ' | next hearing ' + r.next_hearing_date + ' | ' + (r.hearings || []).length + ' hearing(s)');",
              ] } },
            ],
            request: { method: 'GET', header: [{ key: 'X-API-Key', value: '{{api_key}}' }], url: '{{base_url}}/v1/court/case/{{cnr}}', description: 'Full record of one case: parties, advocates, judges, acts, FIR, hearing history, orders and judgments. Uses the CNR saved by the search. Test key: DLHC010012342024 and UPGB020045672019 return sample cases. Live key: billed per case (refunded if not found or on error).' },
          },
        ],
      },
      {
        name: 'Legal check',
        item: [
          req('Submit a legal check', '/v1/legal-check', { subject_type: 'individual', name: 'Rohit Sharma', father_name: 'Ramesh Sharma', date_of_birth: '1990-01-15', addresses: ['Sector 5, Noida, Uttar Pradesh'] }, [
            ...common,
            "pm.test('Accepted', () => pm.expect([200, 202]).to.include(pm.response.code));",
            "if (r.check_id) pm.collectionVariables.set('legal_check_id', r.check_id);",
            "console.log(r.status + (r.risk ? ' | risk ' + r.risk.band : '') + ' | check_id ' + r.check_id);",
          ], 'Test key: completes at once with a sample report (Rohit Sharma has 2 matches; any other name is clear). Live key: queued, billed once when accepted; poll the next request until status is completed.', skipIfLive),
          {
            name: 'Get legal check status / report',
            request: { method: 'GET', header: [{ key: 'X-API-Key', value: '{{api_key}}' }], url: '{{base_url}}/v1/legal-check/{{legal_check_id}}', description: 'Live key only: poll every 5 seconds until status is completed or failed. Test-key checks complete in the submit response.' },
          },
          {
            name: 'Download legal check report (PDF)',
            request: { method: 'GET', header: [{ key: 'X-API-Key', value: '{{api_key}}' }], url: '{{base_url}}/v1/legal-check/{{legal_check_id}}/pdf', description: 'Live key only, once status is completed: returns the report as a PDF. In Postman use Send and Download to save it. Free.' },
          },
        ],
      },
      {
        name: 'Aadhaar validation',
        item: [
          req('Validate an Aadhaar number', '/v1/aadhaar-validation/verify', { aadhaar_number: '499118665246' }, [
            ...common,
            "pm.test('Status 200', () => pm.response.to.have.status(200));",
            "pm.test('found is true / false', () => pm.expect(r.found).to.be.a('boolean'));",
            "console.log(r.found ? r.aadhaar_number + ' | ' + r.gender + ' | ' + r.age_range + ' | ' + r.state : 'Aadhaar not found');",
          ], 'Test key: 499118665246 is found; any other valid Aadhaar number is not found. Live key: checks the real UIDAI records (each completed check is billed, found or not found; only errors are refunded). The sample is skipped automatically with a live key.', skipIfLive),
        ],
      },
      {
        name: 'Errors',
        item: [{
          name: 'Missing API key (401)',
          event: [{ listen: 'test', script: { type: 'text/javascript', exec: [
            'const r = pm.response.json();',
            "pm.test('Status 401 INVALID_API_KEY', () => { pm.response.to.have.status(401); pm.expect(r.error.code).to.eql('INVALID_API_KEY'); });",
          ] } }],
          request: {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json', type: 'text' }],
            body: { mode: 'raw', raw: json({ pan: 'ABCDE1234F', name: 'Rohit Sharma', dob: '1990-01-15' }), options: { raw: { language: 'json' } } },
            url: { raw: '{{base_url}}/v1/pan/verify', host: ['{{base_url}}'], path: ['v1', 'pan', 'verify'] },
          },
        }],
      },
    ],
  };
}

export function buildEnvironment(mode, baseUrl, apiKey = '') {
  return {
    name: `Verifitech ${mode === 'live' ? 'LIVE' : 'TEST'}`,
    values: [
      { key: 'base_url', value: baseUrl, type: 'default', enabled: true },
      { key: 'api_key', value: apiKey || `paste your vt_${mode}_… key here`, type: 'secret', enabled: true },
    ],
    _postman_variable_scope: 'environment',
  };
}

export function download(filename, obj) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
