/* PDF ve SVG yazıcı: mm cinsinden gerçek ölçü, tek konturlu vektör çizgi, dolgu/raster/font yok. */
(function (root) {
  'use strict';
  const K = 72 / 25.4, f = (v) => (Math.round(v * 1000) / 1000).toString();
  // page: {w,h,ox,oy} mm — ox,oy çizim alanının sol üst köşesi
  function pdf(lines, page, pen) {
    const X = (v) => f((v + page.ox) * K), Y = (v) => f((page.h - v - page.oy) * K);
    let c = `${f(pen * K)} w 1 J 1 j 0 0 0 RG\n`;
    for (const l of lines) { c += `${X(l[0][0])} ${Y(l[0][1])} m`; for (let i = 1; i < l.length; i++) c += ` ${X(l[i][0])} ${Y(l[i][1])} l`; c += ' S\n'; }
    const obj = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(page.w * K)} ${f(page.h * K)}] /Resources << >> /Contents 4 0 R >>`,
      `<< /Length ${c.length} >>\nstream\n${c}\nendstream`, '<< /Producer (Ortho Painter) >>'];
    let o = '%PDF-1.4\n'; const pos = [];
    obj.forEach((b, i) => { pos.push(o.length); o += `${i + 1} 0 obj\n${b}\nendobj\n`; });
    const xr = o.length;
    o += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n` + pos.map((q) => String(q).padStart(10, '0') + ' 00000 n \n').join('');
    return o + `trailer\n<< /Size ${obj.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xr}\n%%EOF\n`;
  }
  function svg(lines, page, pen) {
    const X = (v) => f(v + page.ox), Y = (v) => f(v + page.oy);
    const d = lines.map((l) => 'M' + l.map((q) => X(q[0]) + ' ' + Y(q[1])).join('L')).map((s) => `<path d="${s}"/>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${f(page.w)}mm" height="${f(page.h)}mm" viewBox="0 0 ${f(page.w)} ${f(page.h)}">\n<g fill="none" stroke="#000" stroke-width="${pen}" stroke-linecap="round" stroke-linejoin="round">\n${d}\n</g>\n</svg>\n`;
  }
  root.OrthoExport = { pdf, svg };
  if (typeof module !== 'undefined') module.exports = root.OrthoExport;
})(typeof self !== 'undefined' ? self : globalThis);
