/** Verifications that can be switched on/off per client (super admin) and per sub user (account owner). */
export const SERVICE_LIST = [
  ['PAN', 'PAN Verification'], ['AADHAAR', 'Aadhaar (DigiLocker)'], ['AADHAAR_VAL', 'Aadhaar Validation'], ['AADHAAR_PAN', 'Aadhaar → PAN check'],
  ['SANCTIONS', 'Sanctions Screening (UN, OFAC, UK, EU)'], ['COURT_SEARCH', 'Court Case Search'], ['LEGAL_CHECK', 'Legal Check'], ['CIBIL', 'Cibil Credit Report'], ['GST', 'GST Verification'],
  ['BANK', 'Bank Account Verification'], ['DL', 'Driving License'], ['VOTER', "Voter's ID"], ['PASSPORT', 'Passport Verification'],
];
