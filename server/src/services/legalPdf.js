import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

// Legal check report as a PDF: same look as the sanctions report (Tech eVerify + Verifitech logos, teal headings).
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../client/public');
const readLogo = (f) => { try { return fs.readFileSync(path.join(publicDir, f)); } catch { return null; } }; // logos optional
const logoPng = readLogo('veverify-logo.png');
const companyLogoPng = readLogo('verifitech-logo.png');

const TEAL = '#0d8b8a', TEXT = '#102a2a', GREY = '#5b6b6b', LINE = '#d9e3e3', SOFT = '#f3f8f8';
const TONES = {
  ok: ['#0f7a4a', '#e6f6ee'], warn: ['#9a6700', '#fff6dd'], err: ['#b42318', '#fdeeed'],
};
const BAND_TONE = { clear: 'ok', none: 'ok', low: 'ok', minimal: 'ok', moderate: 'warn', medium: 'warn', elevated: 'warn', high: 'err', severe: 'err', critical: 'err' };
const MATCH_TONE = { confirmed: 'err', probable: 'warn', possible: null };
const MATCH_LABEL = { confirmed: 'EXACT MATCH', probable: 'PARTIAL MATCH', possible: 'SIMILAR NAME' };
const ON_LABEL = { name: 'Name', father_name: "Father's name", date_of_birth: 'Date of birth', address: 'Address' };
// "Name: Rohit Sharma (match) · Father's name: Vinod Sharma (no match) · ..." from the party in the court record
const partyText = (m) => {
  const on = m.matched_on || {}; const p = m.party || {};
  const val = { name: p.name, father_name: p.father_name, date_of_birth: p.date_of_birth || (p.age != null ? `age ${p.age}` : ''), address: p.address };
  return Object.entries(ON_LABEL).filter(([k]) => k in on || val[k])
    .map(([k, l]) => `${l}: ${val[k] || 'not in record'}${k in on ? ` (${on[k] === true ? 'match' : on[k] === 'partial' ? 'partial' : 'no match'})` : ''}`).join('\n');
};
const isStrong = (m) => ['confirmed', 'probable'].includes(m.match_band);
// petitioner_complainant → Petitioner / complainant; unknown → blank
const nice = (v) => (!v || /^unknown$/i.test(v) ? '' : String(v).replace(/_/g, ' / ').replace(/^./, (c) => c.toUpperCase()));

const str = (v) => (Array.isArray(v) ? v.filter(Boolean).join(', ') : v == null || v === '' ? '' : String(v));
const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : '');
// Built-in PDF fonts have no rupee or arrow glyphs
const pdfText = (s) => String(s ?? '').replace(/₹/g, 'Rs. ').replace(/→/g, '->').replace(/[–—]/g, '-');
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '');

/**
 * Writes the legal check report PDF to `out`.
 * r: the completed report (as returned to clients); input: what was submitted; meta: { id, createdAt, sample }.
 */
export function renderLegalPdf(r, input = {}, meta = {}, out) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Legal check: ${r.subject || ''}`, Author: 'Tech eVerify' } });
  doc.pipe(out);
  const L = 48, W = doc.page.width - 96, BOTTOM = doc.page.height - 70;

  const ensure = (h) => { if (doc.y + h > BOTTOM) doc.addPage(); };
  const heading = (t) => { ensure(44); doc.moveDown(0.7).fillColor(TEAL).font('Helvetica-Bold').fontSize(13).text(t, L, doc.y, { width: W }); doc.moveDown(0.3); };
  const rule = () => { doc.moveTo(L, doc.y).lineTo(L + W, doc.y).strokeColor(LINE).lineWidth(0.7).stroke(); doc.moveDown(0.4); };
  /** Label / value rows. */
  const kv = (pairs, x = L, w = W, lw = 140) => {
    for (const [k, v] of pairs) {
      const val = pdfText(str(v));
      if (!val) continue;
      doc.font('Helvetica').fontSize(9.5);
      const h = Math.max(doc.heightOfString(val, { width: w - lw }), 12);
      ensure(h + 4);
      const y = doc.y;
      doc.fillColor(GREY).font('Helvetica').fontSize(9).text(k, x, y, { width: lw - 8 });
      doc.fillColor(TEXT).font('Helvetica').fontSize(9.5).text(val, x + lw, y, { width: w - lw });
      doc.y = y + h + 4;
    }
    doc.x = L;
  };
  const pill = (text, tone, x, y) => {
    const [fg, bg] = TONES[tone] || [GREY, SOFT];
    doc.font('Helvetica-Bold').fontSize(8);
    const w = doc.widthOfString(text) + 12;
    doc.roundedRect(x, y, w, 14, 7).fill(bg);
    doc.fillColor(fg).text(text, x + 6, y + 3.5, { lineBreak: false });
    return w;
  };

  // ---- Header: Tech eVerify (product) left, Verifitech (company) right ----
  if (logoPng) { try { doc.image(logoPng, L, 46, { fit: [150, 32], valign: 'center' }); } catch { /* ignore */ } }
  if (companyLogoPng) { try { doc.image(companyLogoPng, L + W - 120, 36, { fit: [120, 52], align: 'right', valign: 'center' }); } catch { /* ignore */ } }
  doc.y = 94; rule();
  const titleY = doc.y + 2;
  doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(16).text('Legal Check Report', L, titleY, { width: W });
  doc.fillColor(GREY).font('Helvetica').fontSize(9).text(`Generated ${when(new Date())}`, L, titleY + 5, { width: W, align: 'right' });
  doc.y = titleY + 26; rule();

  if (meta.sample) {
    const y = doc.y;
    doc.roundedRect(L, y, W, 22, 5).fill(TONES.warn[1]);
    doc.fillColor(TONES.warn[0]).font('Helvetica-Bold').fontSize(9).text('TEST MODE - SAMPLE DATA. This is not a real court-records check.', L + 10, y + 7, { width: W - 20 });
    doc.y = y + 32;
  }

  // ---- Risk banner ----
  const band = r.risk?.band || '';
  const n = r.summary?.total_matches ?? r.matches?.length ?? 0;
  const strongN = (r.matches || []).filter((m) => ['confirmed', 'probable'].includes(m.match_band)).length;
  const tone = BAND_TONE[band] || (strongN ? 'warn' : 'ok');
  const [fg, bg] = TONES[tone];
  const boxY = doc.y;
  doc.roundedRect(L, boxY, W, 50, 6).fill(bg);
  doc.fillColor(fg).font('Helvetica-Bold').fontSize(14)
    .text(`${band === 'clear' ? 'CLEAR' : band ? `${band.toUpperCase()} RISK` : strongN ? 'MATCHES FOUND' : 'CLEAR'}${r.risk?.score != null ? `  ·  ${r.risk.score}/100` : ''}`, L + 14, boxY + 9, { width: W - 28 });
  doc.fillColor(TEXT).font('Helvetica').fontSize(9.5)
    .text(pdfText(r.risk?.headline || (n ? `${n} court case(s) found for "${r.subject}".` : `No court cases matched "${r.subject}".`)), L + 14, boxY + 29, { width: W - 28, height: 16, ellipsis: true });
  doc.y = boxY + 62;

  // ---- Subject ----
  heading('Subject');
  const person = (r.subject_type || input.subject_type) !== 'company';
  kv(person ? [
    ['Type', 'Individual'],
    ['Name', r.subject],
    ["Father's name", r.father_name || input.father_name],
    ['Date of birth', input.date_of_birth],
    ['Address', input.addresses],
    ['Other names', input.aliases],
    ['Gender', cap(input.gender)],
  ] : [
    ['Type', 'Company'],
    ['Company name', r.subject],
    ['CIN', input.cin], ['GSTIN', input.gst], ['PAN', input.pan],
    ['Company type', input.company_type],
    ['Directors', input.directors],
    ['Registered address', input.addresses],
  ]);
  kv([
    ['Your reference', input.client_ref_no],
    ['Check ID', meta.id],
    ['Submitted', when(meta.createdAt)],
    ['Completed', when(r.completed_at)],
  ]);

  // ---- Risk assessment ----
  heading('Risk assessment');
  const s = r.summary || {};
  const strongList = (r.matches || []).filter(isStrong);
  const similarList = (r.matches || []).filter((m) => !isStrong(m));
  kv([
    ['Risk band', cap(band)],
    ['Risk score', r.risk?.score != null ? `${r.risk.score} / 100` : ''],
    ['Matched cases', strongList.length ? `${strongList.length} (exact or partial match)` : 'None: no case linked to this subject'],
    ['Similar-name cases', similarList.length ? `${similarList.length} (not linked to this subject, for review)` : ''],
    ['Pending cases', s.pending_matters != null ? `${s.pending_matters}${s.next_hearing_date ? ` · next hearing ${s.next_hearing_date}` : ''}` : ''],
    ['Records screened', s.records_screened],
  ]);
  if (r.risk?.rationale?.length) {
    ensure(30);
    doc.fillColor(GREY).font('Helvetica').fontSize(9).text('Why', L, doc.y);
    doc.moveDown(0.2);
    for (const t of r.risk.rationale) {
      ensure(16);
      doc.fillColor(TEXT).font('Helvetica').fontSize(9.5).text(`•  ${pdfText(t)}`, L + 10, doc.y, { width: W - 10 });
    }
    doc.x = L;
  }

  // ---- Cases: matched (confirmed / probable) and similar-name only (possible) ----
  const caseBlock = (m, i) => {
    ensure(110);
    const top = doc.y;
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(10.5).text(pdfText(`${i + 1}. ${m.case_number || 'Court case'}${m.title ? `  -  ${m.title}` : ''}`), L, top, { width: W - 150 });
    let px = L + W;
    const tags = [m.match_band && [`${MATCH_LABEL[m.match_band] || m.match_band.toUpperCase()}${m.match_confidence != null ? ` ${m.match_confidence}%` : ''}`, MATCH_TONE[m.match_band]], m.convicted && ['CONVICTED', 'err']].filter(Boolean);
    for (const [t, tn] of tags.reverse()) {
      doc.font('Helvetica-Bold').fontSize(8);
      px -= doc.widthOfString(t) + 12;
      pill(t, tn, px, top);
      px -= 4;
    }
    doc.y = Math.max(doc.y, top + 16) + 2;
    kv([
      ['Case number', m.case_number],
      ['CNR', m.cnr],
      ['Case type', [m.case_type, nice(m.nature)].filter(Boolean).join(' · ')],
      ['Parties', m.title],
      ['Court', [m.court?.name, m.court?.state].filter(Boolean).join(', ')],
      ['Role of subject', nice(m.role)],
      ['Status', nice(m.status)],
      ['Filed', m.filing_date],
      ['Next hearing', m.next_hearing_date],
      ['Decided', m.decision_date],
      ['Acts / sections', [...(m.acts || []), m.sections?.length ? `s. ${m.sections.join(', ')}` : ''].filter(Boolean).join('; ')],
      ['In court record', partyText(m)],
      ['Severity', nice(m.severity)],
    ], L + 12, W - 12, 128);
    doc.moveDown(0.3); rule();
  };
  const note = (t) => { ensure(30); doc.fillColor(GREY).font('Helvetica').fontSize(9).text(pdfText(t), L, doc.y, { width: W }); doc.moveDown(0.5); };

  heading(`Matched cases (${strongList.length})`);
  if (!strongList.length) note('No court case could be linked to this subject in the records screened.');
  strongList.forEach(caseBlock);
  if (similarList.length) {
    heading(`Similar-name cases (${similarList.length})`);
    note(strongList.length
      ? 'These cases have a similar name but could not be linked to the subject. Check them manually if needed.'
      : `These cases only have a similar name to ${r.subject} and could not be linked to the subject. They are shown for your review and are most likely other people.`);
    similarList.forEach(caseBlock);
  }

  // ---- Notes ----
  heading('How to read this report');
  doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(
    'Matched cases (exact or partial match) are very likely the same person or company. Similar-name cases share the name but could not be linked to the subject. '
    + 'This report covers Indian court records only: it does not cover sanctions, PEP or defaulter lists. '
    + 'A court case is not proof of wrongdoing; check each case before taking any decision.',
    L, doc.y, { width: W });

  // ---- Footer on every page ----
  const range = doc.bufferedPageRange();
  for (let p = 0; p < range.count; p++) {
    doc.switchToPage(range.start + p);
    doc.page.margins.bottom = 0;
    doc.fontSize(7.5).fillColor(GREY).text(`Legal check${meta.id ? ` ${meta.id}` : ''}  ·  Confidential  ·  Tech eVerify, a product of Verifitech.`, L, doc.page.height - 44, { width: W - 60, lineBreak: false });
    doc.text(`Page ${p + 1} of ${range.count}`, L + W - 60, doc.page.height - 44, { width: 60, align: 'right', lineBreak: false });
  }
  doc.end();
}
