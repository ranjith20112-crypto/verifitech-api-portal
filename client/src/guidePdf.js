// Builds the Integration guide as a real PDF file (selectable text, tables, code) from the page itself,
// so it always matches what the guide shows. jsPDF is loaded only when someone clicks Download PDF.

const TEAL = [13, 139, 138];
const INK = [20, 40, 40];
const GREY = [90, 110, 110];
const LINE = [214, 228, 226];

// jsPDF's built-in fonts only cover Latin-1, so swap the few symbols the guide uses for plain ones
const SWAP = { '→': '->', '←': '<-', '₹': 'Rs ', '…': '...', '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '≥': '>=', '≤': '<=', '≈': '~', '✓': '', '✗': '', '✔': '', '✘': '', '•': '-', ' ': ' ', '​': '' };
const clean = (s) => String(s || '').replace(/[^\x00-\xff]/g, (c) => SWAP[c] ?? '').replace(/[ \t]+/g, ' ');

const INLINE = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'CODE', 'SPAN', 'BR', 'SUP', 'SUB', 'SMALL', 'KBD', 'U']);
const isInline = (el) => [...el.childNodes].every((n) => n.nodeType === 3 || (n.nodeType === 1 && INLINE.has(n.tagName) && isInline(n)));
const skip = (el) => el.matches('button, svg, .no-print, .tab-row, .copy, [aria-hidden="true"]');
const textOf = (el) => clean(el.innerText ?? el.textContent).replace(/\s*\n\s*/g, ' ').trim();

async function imageData(src) {
  try {
    const blob = await (await fetch(src)).blob();
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  } catch { return null; }
}

export async function downloadGuidePdf(root, { subtitle = '', fileName = 'Tech-eVerify-API-integration-guide.pdf' } = {}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48; const CW = W - 2 * M; const BOTTOM = H - 56;
  let y = M;

  const room = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };
  const text = (s, { size = 10, style = 'normal', color = INK, font = 'helvetica', indent = 0, gap = 6, lh = 1.4 } = {}) => {
    const t = clean(s).trim(); if (!t) return;
    doc.setFont(font, style); doc.setFontSize(size); doc.setTextColor(...color);
    for (const line of doc.splitTextToSize(t, CW - indent)) { room(size * lh); doc.text(line, M + indent, y + size); y += size * lh; }
    y += gap;
  };
  const box = (lines, { size, font, fill, border, pad = 8, color = INK, label }) => {
    // a shaded box that may continue onto the next page
    doc.setFont(font, 'normal'); doc.setFontSize(size);
    const lh = size * 1.35;
    let i = 0;
    while (i < lines.length) {
      room(lh + pad * 2 + (label ? lh : 0));
      const fit = Math.max(1, Math.floor((BOTTOM - y - pad * 2 - (label && i === 0 ? lh : 0)) / lh));
      const part = lines.slice(i, i + fit);
      const h = part.length * lh + pad * 2 + (label && i === 0 ? lh : 0);
      doc.setFillColor(...fill); doc.setDrawColor(...border); doc.roundedRect(M, y, CW, h, 4, 4, 'FD');
      let ty = y + pad;
      if (label && i === 0) { doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...GREY); doc.text(label, M + pad, ty + 8); ty += lh; doc.setFont(font, 'normal'); doc.setFontSize(size); }
      doc.setTextColor(...color);
      for (const l of part) { doc.text(l, M + pad, ty + size); ty += lh; }
      y += h; i += fit;
      if (i < lines.length) { doc.addPage(); y = M; }
    }
    y += 10;
  };

  // ---- Cover header: logo, title, subtitle ----
  const logo = await imageData('/veverify-logo.png');
  if (logo) { try { const p = doc.getImageProperties(logo); const h = 30; doc.addImage(logo, 'PNG', M, y, (p.width / p.height) * h, h); y += h + 14; } catch { /* no logo */ } }

  const walk = (el) => {
    if (el.nodeType !== 1 || skip(el)) return;
    const tag = el.tagName;
    if (el.classList.contains('print-only')) return; // its text goes in as the subtitle
    if (el.classList.contains('docs-head')) { const h = el.querySelector('h1'); text(h?.textContent, { size: 22, style: 'bold', color: TEAL, gap: 4 }); if (subtitle) text(subtitle, { size: 9, color: GREY, gap: 10 }); return; }
    if (tag === 'H1') { text(el.textContent, { size: 22, style: 'bold', color: TEAL, gap: 8 }); return; }
    if (tag === 'H2') { room(60); y += 10; doc.setDrawColor(...LINE); doc.line(M, y, W - M, y); y += 10; text(el.textContent, { size: 15, style: 'bold', gap: 6 }); return; }
    if (tag === 'H3') { room(40); y += 4; text(el.textContent, { size: 12, style: 'bold', gap: 4 }); return; }
    if (tag === 'H4') { room(30); text(el.textContent, { size: 10.5, style: 'bold', gap: 3 }); return; }
    if (el.classList.contains('code')) {
      const lang = el.querySelector('.code-bar span')?.textContent || '';
      doc.setFont('courier', 'normal'); doc.setFontSize(8);
      const raw = clean(el.querySelector('pre')?.textContent || '').replace(/\s+$/, '');
      const lines = raw.split('\n').flatMap((l) => doc.splitTextToSize(l || ' ', CW - 16));
      box(lines, { size: 8, font: 'courier', fill: [244, 248, 248], border: LINE, label: lang.toUpperCase() });
      return;
    }
    if (el.classList.contains('callout')) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
      box(doc.splitTextToSize(textOf(el), CW - 16), { size: 9.5, font: 'helvetica', fill: el.classList.contains('warn') ? [253, 243, 226] : [236, 246, 245], border: LINE, pad: 9 });
      return;
    }
    if (tag === 'TABLE') {
      const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => textOf(c)));
      const hasHead = !!el.querySelector('thead') || el.querySelector('tr')?.children[0]?.tagName === 'TH';
      autoTable(doc, {
        startY: y, margin: { left: M, right: M, bottom: H - BOTTOM }, head: hasHead ? [rows[0]] : undefined, body: hasHead ? rows.slice(1) : rows,
        styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, textColor: INK, lineColor: LINE, lineWidth: 0.5, overflow: 'linebreak' },
        headStyles: { fillColor: [230, 242, 240], textColor: TEAL, fontStyle: 'bold' }, theme: 'grid',
      });
      y = doc.lastAutoTable.finalY + 12;
      return;
    }
    if (tag === 'DL') {
      const rows = []; let k = null;
      for (const c of el.children) { if (c.tagName === 'DT') k = textOf(c); else if (c.tagName === 'DD') rows.push([k || '', textOf(c)]); }
      autoTable(doc, { startY: y, margin: { left: M, right: M, bottom: H - BOTTOM }, body: rows, theme: 'plain', styles: { fontSize: 9, cellPadding: 3, textColor: INK }, columnStyles: { 0: { textColor: GREY, cellWidth: 110 } } });
      y = doc.lastAutoTable.finalY + 10;
      return;
    }
    if (tag === 'UL' || tag === 'OL') {
      [...el.children].forEach((li, n) => {
        const mark = tag === 'OL' ? `${n + 1}.` : '-';
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        const lines = doc.splitTextToSize(textOf(li), CW - 18);
        lines.forEach((l, j) => { room(14); doc.setTextColor(...INK); if (j === 0) doc.text(mark, M + 2, y + 10); doc.text(l, M + 18, y + 10); y += 14; });
        y += 2;
      });
      y += 6;
      return;
    }
    if (el.classList.contains('steps')) {
      [...el.children].forEach((s, n) => text(`${n + 1}. ${textOf(s).replace(/^\d+\s*/, '')}`, { size: 10, gap: 2 }));
      y += 6;
      return;
    }
    if (el.classList.contains('endpoint')) { text(textOf(el), { size: 10, style: 'bold', font: 'courier', color: TEAL, gap: 6 }); return; }
    if (tag === 'P' || ((tag === 'DIV' || tag === 'SPAN') && isInline(el))) {
      const muted = el.classList.contains('muted');
      text(textOf(el), { size: el.classList.contains('lead') ? 11 : el.classList.contains('small') ? 8.5 : 10, color: muted ? GREY : INK });
      return;
    }
    for (const c of el.children) walk(c);
  };
  for (const c of root.children) walk(c);

  // ---- Footer on every page ----
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...GREY);
    doc.text('Tech eVerify · API integration guide', M, H - 28);
    doc.text(`Page ${p} of ${n}`, W - M, H - 28, { align: 'right' });
  }
  doc.save(fileName);
}
