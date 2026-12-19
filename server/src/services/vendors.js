// Which outside API (vendor) runs each verification. Shown to the super admin only, never to clients.
import { ekoConfigured } from '../eko.js';
import { finchConfigured, FINCHSCAN_SCREEN_PATH } from '../finchscan.js';
import { apisetuConfigured, APISETU_PAN_PATH } from '../apisetu.js';
import { zohoPayConfigured, zohoSandbox } from '../zohoPay.js';

const host = (u) => { try { return new URL(u).host; } catch { return null; } };

export const VENDORS = {
  APISETU: {
    name: 'API Setu',
    website: 'https://apisetu.gov.in',
    base: () => process.env.APISETU_BASE_URL || 'https://sandbox.api-setu.in',
    configured: apisetuConfigured,
    env: ['APISETU_CLIENT_ID', 'APISETU_API_KEY', 'APISETU_BASE_URL', 'APISETU_PAN_FORMAT'],
  },
  APISATHI: {
    name: 'APISathi',
    website: 'https://apisathi.in',
    base: () => process.env.APISATHI_BASE || 'https://apisathi.in/gw/v1',
    configured: () => !!process.env.APISATHI_KEY,
    env: ['APISATHI_KEY', 'APISATHI_BASE'],
  },
  EKO: {
    name: 'Eko',
    website: 'https://eps.eko.in',
    base: () => process.env.EKO_BASE_URL || 'https://api.eko.in:25002/ekoicici',
    configured: ekoConfigured,
    env: ['EKO_DEVELOPER_KEY', 'EKO_ACCESS_KEY', 'EKO_INITIATOR_ID', 'EKO_BASE_URL'],
  },
  BEV: {
    name: 'BharatEVerify',
    website: 'https://bharateverify.com',
    base: () => process.env.CIBIL_REPORT_URL || process.env.BEV_BASE_URL || 'https://uat-api.bharateverify.com', // CIBIL calls use CIBIL_REPORT_URL when set
    configured: () => !!(process.env.BEV_PARTNER_ID && process.env.BEV_JWT_KEY),
    env: ['BEV_PARTNER_ID', 'BEV_JWT_KEY', 'BEV_BASE_URL', 'CIBIL_REPORT_URL', 'CIBIL_PDF_URL'],
  },
  DIGIVERIFICATION: {
    name: 'DigiVerification',
    website: 'https://digiverification.com',
    base: () => process.env.AADHAAR_VALIDATION_URL || 'https://api.digiverification.com/api/v4/aadhaar-validation',
    configured: () => !!(process.env.BEV_PARTNER_ID && process.env.BEV_JWT_KEY), // signed with the same partner credentials
    env: ['AADHAAR_VALIDATION_URL', 'BEV_PARTNER_ID', 'BEV_JWT_KEY'],
  },
  FINCHSCAN: {
    name: 'FinchSCAN',
    website: 'https://finchscan.com',
    base: () => process.env.FINCHSCAN_BASE_URL || 'https://api.finchscan.com',
    configured: finchConfigured,
    env: ['FINCHSCAN_API_KEY', 'FINCHSCAN_BASE_URL', 'FINCHSCAN_LISTS'],
  },
  ECOURTS: {
    name: 'eCourts India',
    website: 'https://ecourtsindia.com',
    base: () => process.env.ECOURTS_BASE_URL || 'https://webapi.ecourtsindia.com',
    configured: () => !!process.env.ECOURTS_API_KEY,
    env: ['ECOURTS_API_KEY', 'ECOURTS_BASE_URL'],
  },
  ZOHO_PAY: {
    name: 'Zoho Payments (wallet recharge)',
    website: 'https://www.zoho.com/in/payments/',
    base: () => process.env.ZOHO_PAY_API_BASE || (zohoSandbox() ? 'https://paymentssandbox.zoho.in/api/v1' : 'https://payments.zoho.in/api/v1'),
    configured: zohoPayConfigured,
    env: ['ZOHO_PAY_ACCOUNT_ID', 'ZOHO_PAY_CLIENT_ID', 'ZOHO_PAY_CLIENT_SECRET', 'ZOHO_PAY_REFRESH_TOKEN', 'ZOHO_PAY_API_KEY', 'ZOHO_PAY_SIGNING_KEY', 'ZOHO_PAY_WEBHOOK_KEY', 'ZOHO_PAY_SANDBOX'],
  },
  RAZORPAY_IFSC: {
    name: 'Razorpay IFSC (free)',
    website: 'https://ifsc.razorpay.com',
    base: () => process.env.IFSC_LOOKUP_URL || 'https://ifsc.razorpay.com',
    configured: () => !/^(off|false|0)$/i.test(process.env.IFSC_CHECK || ''),
    env: ['IFSC_LOOKUP_URL', 'IFSC_CHECK'],
  },
};

// Verification type → { vendor, api: what is called }
export const VENDOR_OF = {
  // PAN: Eko PAN Lite by default; PAN_PROVIDER=apisetu switches to API Setu
  get PAN() { return /^apisetu$/i.test(String(process.env.PAN_PROVIDER || '').trim()) ? { vendor: 'APISETU', api: APISETU_PAN_PATH } : { vendor: 'EKO', api: () => process.env.EKO_PAN_PATH || '/v3/tools/kyc/pan-lite' }; },
  AADHAAR: { vendor: 'APISATHI', api: 'aadhaar-digilocker-init-v1 / -fetch-v1' },
  AADHAAR_PAN: { vendor: 'APISATHI', api: 'aadhaar-to-masked-pan' },
  SANCTIONS: { vendor: 'FINCHSCAN', api: FINCHSCAN_SCREEN_PATH },
  CIBIL: { vendor: 'BEV', api: () => process.env.CIBIL_REPORT_URL ? new URL(process.env.CIBIL_REPORT_URL).pathname : '/api/v4/cibil-bureau-report' },
  CIBIL_PDF: { vendor: 'BEV', api: () => process.env.CIBIL_PDF_URL ? new URL(process.env.CIBIL_PDF_URL).pathname : '/api/v4/cibil-report-download' },
  GST: { vendor: 'EKO', api: () => process.env.EKO_GSTIN_PATH || '/v3/tools/kyc/gstin' },
  BANK: { vendor: 'EKO', api: () => process.env.EKO_BANK_PATH || '/v3/tools/kyc/bank-account/sync', also: ['RAZORPAY_IFSC'] },
  BANK_BULK: { vendor: 'EKO', api: () => process.env.EKO_BANK_BULK_PATH || '/v3/tools/kyc/bank-account/bulk', also: ['RAZORPAY_IFSC'] },
  DL: { vendor: 'EKO', api: () => process.env.EKO_DL_PATH || '/v3/tools/kyc/driving-license' },
  VOTER: { vendor: 'EKO', api: () => process.env.EKO_VOTER_PATH || '/v3/tools/kyc/voter-id' },
  PASSPORT: { vendor: 'EKO', api: () => process.env.EKO_PASSPORT_PATH || '/v3/tools/kyc/passport' },
  AADHAAR_VAL: { vendor: 'DIGIVERIFICATION', api: () => { try { return new URL(VENDORS.DIGIVERIFICATION.base()).pathname; } catch { return '/api/v4/aadhaar-validation'; } } },
  COURT_SEARCH: { vendor: 'ECOURTS', api: '/api/partner/v2/search' },
  COURT_CASE: { vendor: 'ECOURTS', api: '/api/partner/case/{cnr}' },
  LEGAL_CHECK: { vendor: 'ECOURTS', api: '/api/partner/legal-check' },
};

const val = (v) => (typeof v === 'function' ? v() : v);

/** Vendor name for one stored check (bank checks from a bulk upload use Eko's bulk route). */
export function vendorFor(v) {
  const key = v?.type === 'BANK' && v?.bulkId ? 'BANK_BULK' : v?.type;
  const m = VENDOR_OF[key];
  return m ? VENDORS[m.vendor].name : null;
}

/** Everything the admin's "API vendors" view shows. No keys or secrets, only whether they are set. */
export function vendorReport() {
  const byType = Object.fromEntries(Object.entries(VENDOR_OF).map(([type, m]) => [type, {
    vendor: m.vendor, vendorName: VENDORS[m.vendor].name, api: val(m.api), also: (m.also || []).map((k) => VENDORS[k].name),
  }]));
  const vendors = Object.entries(VENDORS).map(([key, x]) => {
    const base = x.base();
    return {
      key, name: x.name, website: x.website, host: host(base),
      environment: /uat|staging|sandbox/i.test(base) ? 'Test (UAT)' : 'Live',
      configured: !!x.configured(),
      env: x.env.map((name) => ({ name, set: !!process.env[name] })),
      types: Object.entries(VENDOR_OF).filter(([, m]) => m.vendor === key || (m.also || []).includes(key)).map(([t]) => t),
    };
  });
  return { vendors, byType };
}
