import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { PROFILE_TABS } from '../finchscan.js';

// Same look as the invoices: Tech eVerify logo, teal headings.
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../client/public');
const readLogo = (f) => { try { return fs.readFileSync(path.join(publicDir, f)); } catch { return null; } }; // logos optional
const logoPng = readLogo('veverify-logo.png');
const companyLogoPng = readLogo('verifitech-logo.png');

const TEAL = '#0d8b8a', TEXT = '#102a2a', GREY = '#5b6b6b', LINE = '#d9e3e3', SOFT = '#e7f8f7', ERR = '#b42318', ERR_BG = '#fdeeed', OK = '#0f7a4a', OK_BG = '#e6f6ee';
const SOURCES = { UN: 'UN Security Council', OFAC: 'US OFAC (SDN)', EU: 'EU Consolidated', HMT: 'UK HM Treasury', C6: 'Global sanctions & risk data', PEP: 'Politically exposed persons' };

const PDF_ROWS = 200; // per section, so one huge section can't make a 100-page PDF
const label = (k) => String(k).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().replace(/\s?Iso$/i, '').replace(/^./, (c) => c.toUpperCase());
const str = (v) => (Array.isArray(v) ? v.map(str).filter(Boolean).join(', ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${label(k)}: ${str(x)}`).join('; ') : v == null ? '' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v));
/** pdfkit draws PNG and JPEG only. */
function imageBuffer(src) {
  const m = /^data:image\/(png|jpe?g);base64,(.+)$/i.exec(src || '');
  return m ? Buffer.from(m[2], 'base64') : null;
}

/**
 * Writes the sanctions report PDF to `out`.
 * check: the saved Verification; picks: hit indexes to include; profiles: { index: full profile }.
 */
export function renderSanctionsPdf({ check, picks, profiles, single }, out) {
  const r = check.result || {};
  const hits = r.hits || [];
  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Sanctions screening: ${r.name || ''}`, Author: 'Tech eVerify' } });
  doc.pipe(out);
  const L = 48, W = doc.page.width - 96, BOTTOM = doc.page.height - 70;

  const ensure = (h) => { if (doc.y + h > BOTTOM) doc.addPage(); };
  const heading = (t, size = 13) => { ensure(40); doc.moveDown(0.6).fillColor(TEAL).font('Helvetica-Bold').fontSize(size).text(t, L, doc.y, { width: W }); doc.moveDown(0.25); };
  const rule = () => { doc.moveTo(L, doc.y).lineTo(L + W, doc.y).strokeColor(LINE).lineWidth(0.7).stroke(); doc.moveDown(0.4); };
  /** Label/value rows in two columns. */
  const kv = (pairs, x = L, w = W, lw = 130) => {
    for (const [k, v] of pairs) {
      const val = str(v);
      if (!val) continue;
      doc.font('Helvetica').fontSize(9.5);
      const h = Math.max(doc.heightOfString(val, { width: w - lw }), 12);
      ensure(h + 4);
      const y = doc.y;
      doc.fillColor(GREY).font('Helvetica').fontSize(9).text(label(k), x, y, { width: lw - 8 });
      doc.fillColor(TEXT).font('Helvetica').fontSize(9.5).text(val, x + lw, y, { width: w - lw });
      doc.y = y + h + 4;
    }
    doc.x = L;
  };

  // ---- Header ----
  // Tech eVerify (product) on the left, Verifitech (company) on the right, title underneath
  if (logoPng) { try { doc.image(logoPng, L, 46, { fit: [150, 32], valign: 'center' }); } catch { /* ignore */ } }
  if (companyLogoPng) { try { doc.image(companyLogoPng, L + W - 120, 36, { fit: [120, 52], align: 'right', valign: 'center' }); } catch { /* ignore */ } }
  doc.y = 94; rule();
  const titleY = doc.y + 2;
  doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(16).text(single ? 'Sanctions Match Profile' : 'Sanctions Screening Report', L, titleY, { width: W });
  doc.fillColor(GREY).font('Helvetica').fontSize(9).text(`Generated ${new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`, L, titleY + 5, { width: W, align: 'right' });
  doc.y = titleY + 26; rule();

  // ---- Summary ----
  const match = r.result === 'possible_match';
  const boxY = doc.y;
  doc.roundedRect(L, boxY, W, 46, 6).fill(match ? ERR_BG : OK_BG);
  doc.fillColor(match ? ERR : OK).font('Helvetica-Bold').fontSize(14).text(match ? 'POSSIBLE MATCH' : 'CLEAR', L + 14, boxY + 9, { width: W - 28 });
  doc.fillColor(TEXT).font('Helvetica').fontSize(9.5).text(match ? `${r.hit_count ?? hits.length} possible match(es) for "${r.name}". Review each one before taking a decision.` : `"${r.name}" was not found on the sanctions lists screened.`, L + 14, boxY + 27, { width: W - 28 });
  doc.y = boxY + 58;
  kv([
    ['Name screened', r.name],
    ['Searched as', r.query?.type === 'entity' ? 'Company / organisation' : r.query?.type === 'individual' ? 'Person' : 'Person and company'],
    ['Date of birth given', r.query?.dob],
    ['Match type', r.match_type === 'exact' ? 'Exact match' : 'Comprehensive'],
    ['Match strictness', r.threshold],
    ['Lists screened', Object.keys(r.lists || {}).map((k) => SOURCES[k] ? `${k} (${SOURCES[k]})` : k)],
    ['Checked on', check.createdAt ? new Date(check.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null],
    ['Check ID', String(check._id)],
  ]);

  // ---- Each match ----
  for (const i of picks) {
    const h = hits[i];
    if (!h) continue;
    const p = profiles[i];
    doc.addPage();
    doc.fillColor(GREY).font('Helvetica').fontSize(9).text(`Match ${i + 1} of ${hits.length}`, L, doc.y, { width: W });
    const top = doc.y + 4;
    const photo = imageBuffer(p?.photo) || imageBuffer(Object.values(h.details || {}).find((x) => typeof x === 'string' && x.startsWith('data:image/')));
    let textX = L;
    if (photo) {
      try { doc.image(photo, L, top, { fit: [90, 112] }); textX = L + 104; } catch { /* unsupported image */ }
    }
    doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(15).text(p?.summary?.name || h.listed_name || '—', textX, top, { width: W - (textX - L) });
    doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(9.5).text(`${h.source}${SOURCES[h.source] ? ` · ${SOURCES[h.source]}` : ''}   ·   Score ${h.score ?? '—'}`, textX, doc.y + 2, { width: W - (textX - L) });
    doc.moveDown(0.4);
    kv([
      ['Matched name', h.matched_name !== h.listed_name ? h.matched_name : null],
      ['Reference', h.reference], ['List', h.list_name], ['Date of birth', h.dob], ['Nationality', h.nationality],
      ['Programme', h.programme], ['Listed on', h.listed_on], ['Note', h.note],
    ], textX, W - (textX - L), 100);
    if (photo) doc.y = Math.max(doc.y, top + 120);

    if (!p) { doc.moveDown(0.5).fillColor(GREY).font('Helvetica-Oblique').fontSize(9).text('The full profile could not be loaded for this match.', L, doc.y, { width: W }); continue; }

    heading('Profile summary', 12);
    kv(Object.entries(p.summary || {}).filter(([k]) => k !== 'name'));

    for (const [tab, tabTitle] of PROFILE_TABS) {
      const secs = (p.sections || []).filter((s) => s.tab === tab);
      if (!secs.length) continue;
      heading(tabTitle, 13);
      rule();
      for (const s of secs) {
        ensure(30);
        doc.fillColor(TEXT).font('Helvetica-Bold').fontSize(10.5).text(`${s.title} (${s.total})`, L, doc.y, { width: W });
        const rows = s.rows.slice(0, PDF_ROWS);
        if (s.total > rows.length) doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(`Showing the first ${rows.length}; the portal shows all of them.`, L, doc.y, { width: W });
        doc.moveDown(0.3);
        rows.forEach((row, n) => {
          ensure(28);
          const y0 = doc.y;
          doc.rect(L, y0, 3, 10).fill(TEAL);
          doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8.5).text(`${n + 1}.`, L + 8, y0, { width: 20 });
          doc.y = y0;
          kv(Object.entries(row), L + 28, W - 28, 110);
          doc.moveDown(0.35);
        });
      }
    }
  }

  // ---- Footer on every page ----
  const range = doc.bufferedPageRange();
  for (let n = 0; n < range.count; n++) {
    doc.switchToPage(range.start + n);
    doc.page.margins.bottom = 0;
    doc.fontSize(7.5).fillColor(GREY).text('A possible match is not proof of identity: compare the details before taking any decision.  ·  Tech eVerify, a product of Verifitech.', L, doc.page.height - 44, { width: W - 60, lineBreak: false });
    doc.text(`Page ${n + 1} of ${range.count}`, L + W - 60, doc.page.height - 44, { width: 60, align: 'right', lineBreak: false });
  }
  doc.end();
}
