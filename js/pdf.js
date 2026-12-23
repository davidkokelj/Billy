// Small PDF 1.4 writer: pages, Helvetica text, vector lines, clipping, colours. Coordinates in points from the top left corner.
'use strict';
(function () {
  // Standard Helvetica metrics (1/1000 em), codes 32..126 and 128..255 (0 = unused code)
  const LOW = [
    '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 ' +
    '667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 ' +
    '556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
    '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 ' +
    '722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 ' +
    '556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'];
  const HIGH = [
    '556 500 222 556 333 1000 556 556 333 1000 667 333 1000 722 611 500 722 222 222 333 333 350 556 1000 333 1000 500 333 944 556 500 667 ' +
    '278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 ' +
    '667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 ' +
    '556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500',
    '556 556 278 556 500 1000 556 556 333 1000 667 333 1000 722 611 556 722 278 278 500 500 350 556 1000 333 1000 556 333 944 611 500 667 ' +
    '278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 ' +
    '722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 ' +
    '556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556'];
  const WIDTH = [0, 1].map(b => {
    const w = new Uint16Array(256);
    LOW[b].split(' ').forEach((v, i) => { w[32 + i] = +v; });
    HIGH[b].split(' ').forEach((v, i) => { w[128 + i] = +v; });
    return w;
  });
  // Characters outside Latin-1. Codes 129, 141, 143, 144, 157 are free in WinAnsi and are defined in /Differences below.
  const CODE = {
    'č': 129, 'Č': 141, 'ć': 143, 'Ć': 144, 'đ': 157, 'Đ': 208, 'š': 154, 'Š': 138, 'ž': 158, 'Ž': 142,
    '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, '‰': 137, '‹': 139, 'Œ': 140, '‘': 145, '’': 146, '“': 147, '”': 148,
    '•': 149, '–': 150, '—': 151, '™': 153, '›': 155, 'œ': 156, 'Ÿ': 159, '−': 150, '‐': 45, '‑': 45, '‒': 150, '\u00a0': 32, '\u00ad': 45,
  };
  const ASCII = { '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '→': '->', '←': '<-', '↔': '<->', '↑': '^', '↓': 'v', 'Δ': 'Delta ', '∆': 'Delta ', 'Ω': 'Ohm', 'π': 'pi', 'ω': 'w',
    'τ': 'tau', '√': 'sqrt', '∞': 'inf', '⋅': '.', '′': "'", '″': '"', 'ł': 'l', 'Ł': 'L', 'ı': 'i' };
  const DIFF = '/Differences [129 /ccaron 141 /Ccaron 143 /cacute /Cacute 157 /dcroat]';

  function encode(str) {
    const out = [];
    const add = (ch, depth) => {
      const c = ch.codePointAt(0);
      if (c >= 32 && c < 127) { out.push(c); return; }
      if (CODE[ch] !== undefined) { out.push(CODE[ch]); return; }
      if (c > 160 && c < 256) { out.push(c); return; }
      if (c < 32 || (c >= 127 && c < 160) || /\s/.test(ch)) { out.push(32); return; }
      if (ASCII[ch]) { for (const x of ASCII[ch]) out.push(x.charCodeAt(0)); return; }
      const base = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
      if (depth < 2 && base !== ch) { for (const x of base) add(x, depth + 1); return; }
      out.push(63);
    };
    for (const ch of String(str == null ? '' : str).normalize('NFC')) add(ch, 0);
    return out;
  }
  function textWidth(str, size, bold) {
    const w = WIDTH[bold ? 1 : 0];
    let s = 0;
    for (const c of encode(str)) s += w[c];
    return s * size / 1000;
  }
  // break a text into lines that are not wider than max; words that are too long are split
  function wrap(str, size, bold, max) {
    const lines = []; let cur = '';
    const fits = t => textWidth(t, size, bold) <= max;
    String(str).split(/\s+/).filter(Boolean).forEach(word => {
      const joined = cur ? cur + ' ' + word : word;
      if (fits(joined)) { cur = joined; return; }
      if (cur) lines.push(cur);
      cur = '';
      for (const ch of word) { if (cur && !fits(cur + ch)) { lines.push(cur); cur = ch; } else cur += ch; }
    });
    if (cur || !lines.length) lines.push(cur);
    return lines;
  }

  const hex2 = b => b.toString(16).padStart(2, '0').toUpperCase();
  const num = v => (Number.isFinite(v) ? String(+App.clamp(v, -30000, 30000).toFixed(2)) : '0');
  const rgb = c => {
    const m = /^#([0-9a-f]{6})$/i.exec(c || ''), v = m ? parseInt(m[1], 16) : 0;
    return [v >> 16, (v >> 8) & 255, v & 255].map(x => +(x / 255).toFixed(3)).join(' ');
  };
  const utf16 = s => { let h = '<FEFF'; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h += hex2(c >> 8) + hex2(c & 255); } return h + '>'; };

  class Page {
    constructor(H) { this.H = H; this.ops = []; }
    pen(o) { return `${rgb(o.color)} RG ${num(o.width || 1)} w [${(o.dash || []).map(num).join(' ')}] 0 d`; }
    line(x1, y1, x2, y2, o) { this.ops.push(`q ${this.pen(o)} ${num(x1)} ${num(this.H - y1)} m ${num(x2)} ${num(this.H - y2)} l S Q`); }
    // polyline through n points
    poly(xs, ys, n, o) {
      if (n < 2) return;
      const p = [`q ${this.pen(o)} 1 J 1 j`];
      for (let i = 0; i < n; i++) p.push(`${num(xs[i])} ${num(this.H - ys[i])} ${i ? 'l' : 'm'}`);
      p.push('S Q');
      this.ops.push(p.join('\n'));
    }
    rect(x, y, w, h, o) {
      const r = `${num(x)} ${num(this.H - y - h)} ${num(w)} ${num(h)} re`;
      if (o.fill) this.ops.push(`q ${rgb(o.fill)} rg ${r} f Q`);
      if (o.color) this.ops.push(`q ${this.pen(o)} ${r} S Q`);
    }
    // y is the base line; o: { size, bold, color, align: 'left'|'center'|'right', up: true = reads from bottom to top }
    text(str, x, y, o) {
      const size = o.size || 10, codes = encode(str);
      if (!codes.length) return;
      const shift = o.align === 'right' ? 1 : o.align === 'center' ? 0.5 : 0, d = shift ? shift * textWidth(str, size, o.bold) : 0;
      const Y = this.H - y, m = o.up ? `0 1 -1 0 ${num(x)} ${num(Y - d)}` : `1 0 0 1 ${num(x - d)} ${num(Y)}`;
      this.ops.push(`BT ${rgb(o.color)} rg /F${o.bold ? 2 : 1} ${num(size)} Tf ${m} Tm <${codes.map(hex2).join('')}> Tj ET`);
    }
    clip(x, y, w, h, draw) {
      this.ops.push(`q ${num(x)} ${num(this.H - y - h)} ${num(w)} ${num(h)} re W n`);
      try { draw(); } finally { this.ops.push('Q'); }
    }
    textWidth(str, size, bold) { return textWidth(str, size, bold); }
  }

  class Doc {
    constructor(o = {}) { this.W = o.W || 595.28; this.H = o.H || 841.89; this.title = o.title || ''; this.pages = []; }
    addPage() { const p = new Page(this.H); this.pages.push(p); return p; }
    blob() {
      if (!this.pages.length) this.addPage();
      // every character of the file is one byte (all text is hex encoded), so string lengths are byte lengths
      const parts = [], offs = []; let pos = 0;
      const put = s => { parts.push(s); pos += s.length; };
      const obj = body => { offs.push(pos); put(`${offs.length} 0 obj\n${body}\nendobj\n`); };
      const n = this.pages.length, FIRST = 6, d = new Date(), p2 = v => String(v).padStart(2, '0');
      put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
      obj('<< /Type /Catalog /Pages 2 0 R >>');
      obj(`<< /Type /Pages /Count ${n} /Kids [${this.pages.map((_, i) => `${FIRST + i * 2} 0 R`).join(' ')}] >>`);
      ['Helvetica', 'Helvetica-Bold'].forEach(f => obj(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding ${DIFF} >> >>`));
      obj(`<< /Title ${utf16(this.title)} /Producer (ArmCtrl) /CreationDate (D:${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}) >>`);
      this.pages.forEach((p, i) => {
        const s = p.ops.join('\n');
        obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.W)} ${num(this.H)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${FIRST + i * 2 + 1} 0 R >>`);
        obj(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`);
      });
      const xref = pos;
      put(`xref\n0 ${offs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`);
      put(`trailer\n<< /Size ${offs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      const bytes = new Uint8Array(pos); let k = 0;
      parts.forEach(s => { for (let i = 0; i < s.length; i++) bytes[k++] = s.charCodeAt(i); });
      return new Blob([bytes], { type: 'application/pdf' });
    }
  }

  App.Pdf = { create: o => new Doc(o), textWidth, wrap, encode };
})();
