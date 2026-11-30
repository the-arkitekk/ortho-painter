/* Instagram/TikTok çıktısı: 9:16 Story ya da 4:5 gönderi. Video gerçek zamanlı kaydedilir.
 * Paylaşma ikinci bir dokunuş ister: tarayıcılar paylaş menüsünü yalnızca taze bir dokunuşla açar. */
(function (root) {
  'use strict';
  const $ = (s) => document.querySelector(s), PAPER = '#fbfbf8', MAX = 20; // Story videosu en çok 20 sn
  const FORMATS = { story: { w: 1080, h: 1920, mx: 60, my: 230 }, post: { w: 1080, h: 1350, mx: 60, my: 50 } };
  const MIME = ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const mime = () => (root.MediaRecorder && HTMLCanvasElement.prototype.captureStream ? MIME.find((m) => MediaRecorder.isTypeSupported(m)) : null);

  // Çizim alanını biçimin ortasına, Story düğmelerinin altında kalmayacak şekilde oturtur
  function fit(F, pg) { const k = Math.min((F.w - 2 * F.mx) / pg.aw, (F.h - 2 * F.my) / pg.ah); return { k, x: (F.w - pg.aw * k) / 2, y: (F.h - pg.ah * k) / 2 }; }
  function blank(c, F, pg, o) {
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.fillStyle = PAPER; c.fillRect(0, 0, F.w, F.h);
    const t = fit(F, pg); c.setTransform(t.k, 0, 0, t.k, t.x, t.y);
    c.strokeStyle = o.ink; c.lineWidth = Math.max(o.pen, 2 / t.k); c.lineCap = 'round'; c.lineJoin = 'round';
  }
  function all(c, lines) { c.beginPath(); for (const l of lines) { c.moveTo(l[0][0], l[0][1]); for (let i = 1; i < l.length; i++) c.lineTo(l[i][0], l[i][1]); } c.stroke(); }
  // Her karede yalnızca yeni çizgiyi ekler; telefonda bütün çizimi yeniden boyamaya gerek kalmaz
  function tracer(c, lines) {
    let li = 0, i = 1, at = 0, done = 0;
    return (goal) => {
      c.beginPath(); let open = false;
      while (li < lines.length && done < goal) {
        const l = lines[li]; if (i >= l.length) { li++; i = 1; at = 0; open = false; continue; }
        const a = l[i - 1], b = l[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), go = Math.min(d - at, goal - done);
        const p = (t) => [a[0] + (b[0] - a[0]) * t / (d || 1), a[1] + (b[1] - a[1]) * t / (d || 1)];
        if (!open) { c.moveTo(...p(at)); open = true; }
        if (at + go >= d) c.lineTo(b[0], b[1]); else c.lineTo(...p(at + go));
        at += go; done += go; if (at >= d - 1e-9) { i++; at = 0; }
      }
      c.stroke();
    };
  }
  function recorder(canvas) {
    const type = mime(); if (!type) return null;
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 10e6 }), parts = [];
    let drop = false, fin; const blob = new Promise((r) => { fin = r; });
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => { rec.stream.getTracks().forEach((t) => t.stop()); fin(drop ? null : new Blob(parts, { type: type.split(';')[0] })); };
    rec.onerror = () => { drop = true; if (rec.state !== 'inactive') rec.stop(); };
    rec.start(500);
    return { blob, stop(cancel) { drop = drop || !!cancel; if (rec.state !== 'inactive') { rec.stop(); setTimeout(() => fin(drop || !parts.length ? null : new Blob(parts, { type: type.split(';')[0] })), 8000); } /* kodlayıcı takılırsa ekran kilitli kalmasın */ } };
  }

  let app, dlg, cv, clip, fmt = 'story', state = 'pick', file = null, url = '', rec = null, raf = 0;
  const still = () => { const F = FORMATS[fmt], c = cv.getContext('2d'); cv.width = F.w; cv.height = F.h; blank(c, F, app.page(), app.style()); all(c, app.lines()); };
  function show(s, msg) {
    state = s; dlg.dataset.state = s; $('#sharemsg').textContent = msg || '';
    clip.hidden = !(s === 'ready' && file && file.type.startsWith('video')); cv.hidden = !clip.hidden;
    if (clip.hidden) { clip.pause(); clip.removeAttribute('src'); } else { clip.src = url; clip.play().catch(() => {}); }
    const can = s === 'ready' && navigator.canShare && navigator.canShare({ files: [file] });
    dlg.querySelector('[data-sh=send]').hidden = !can; dlg.querySelector('[data-sh=keep]').classList.toggle('primary', s === 'ready' && !can);
    dlg.querySelectorAll('.seg button, [name=intro]').forEach((b) => { b.disabled = s === 'rec'; });
  }
  function ready(blob) {
    const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'image/png': 'png' }[blob.type] || 'bin';
    file = new File([blob], `${app.name()}-ortho.${ext}`, { type: blob.type }); if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(file);
    show('ready', ext === 'webm' ? 'Bu tarayıcı WebM kaydediyor. Instagram kabul etmezse Safari veya güncel Chrome ile kaydet.' : '');
  }
  async function makeVideo() {
    const F = FORMATS[fmt], pg = app.page(), c = cv.getContext('2d'), lines = app.lines(), total = app.total(), intro = dlg.querySelector('[name=intro]').checked ? 1200 : 0, ms = 9000, hold = 1500;
    cv.width = F.w; cv.height = F.h; blank(c, F, pg, app.style()); if (intro) app.photo(c, pg);
    show('rec', 'Çizim kaydediliyor…'); rec = recorder(cv);
    if (!rec) { show('pick', 'Bu tarayıcı video kaydedemiyor. Görsel hazırlayabilirsin.'); still(); return; }
    const t0 = performance.now(), mine = rec; let draw = intro ? null : tracer(c, lines);
    const step = (t) => {
      if (rec !== mine) return;
      const e = Math.max(0, t - t0);
      if (e < intro) { blank(c, F, pg, app.style()); app.photo(c, pg); } else {
        if (!draw) { blank(c, F, pg, app.style()); draw = tracer(c, lines); }
        draw(Math.min(1, (e - intro) / ms) * total + (e - intro >= ms ? 1 : 0));
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = PAPER; c.fillRect(0, 0, 1, 1); c.restore(); // son karede de kare üretmeye devam et
      }
      $('#sharemsg').textContent = `Çizim kaydediliyor, %${Math.min(100, Math.round(e / (intro + ms + hold) * 100))}`;
      if (e < intro + ms + hold) raf = requestAnimationFrame(step); else mine.stop();
    };
    raf = requestAnimationFrame(step);
    const blob = await mine.blob; if (rec === mine) rec = null;
    if (blob && blob.size) ready(blob); else if (dlg.open && state === 'rec') { still(); show('pick', 'Kayıt durdu. Yeniden başlatabilirsin.'); }
  }
  const ACT = {
    video: makeVideo, image() { still(); cv.toBlob((b) => { if (b) ready(b); else show('pick', 'Görsel hazırlanamadı.'); }, 'image/png'); },
    async send() { try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') { app.save(file, file.type, file.name.split('.').pop()); show('ready', 'Paylaş menüsü açılamadı, dosya indirildi.'); } } },
    keep() { app.save(file, file.type, file.name.split('.').pop()); }, cancel() { if (rec) rec.stop(true); }, again() { if (app.lines()) { still(); show('pick'); } else dlg.close(); }, close() { dlg.close(); },
  };
  function init(a) {
    app = a; dlg = $('#share'); cv = $('#shot'); clip = $('#clip');
    dlg.addEventListener('click', (e) => { if (e.target === dlg) return dlg.close(); const b = e.target.closest('[data-sh]'); if (b) ACT[b.dataset.sh](); const f = e.target.closest('[data-fmt]'); if (f) setFmt(f.dataset.fmt); });
    dlg.addEventListener('close', () => { if (rec) { const r = rec; rec = null; r.stop(true); } cancelAnimationFrame(raf); clip.pause(); clip.removeAttribute('src'); cv.width = cv.height = 1; file = null; if (url) { URL.revokeObjectURL(url); url = ''; } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && rec) rec.stop(true); });
  }
  function setFmt(f) { fmt = f; dlg.querySelectorAll('[data-fmt]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.fmt === f)); still(); show('pick'); }
  function open() { dlg.showModal(); dlg.dataset.from = 'draw'; setFmt(fmt); }

  // Canlı filtre kaydı: her canlı kare Story tuvaline basılır
  let live = null, cut = false;
  function liveStart(onEnd) {
    const c = $('#reccv'), F = FORMATS.story; c.width = F.w; c.height = F.h; blank(c.getContext('2d'), F, app.page(), app.style());
    const r = recorder(c); if (!r) return false; const t0 = performance.now();
    live = { r, t0, timer: setTimeout(() => liveStop(), MAX * 1000) };
    r.blob.then((b) => { const ok = b && b.size && performance.now() - t0 > 800; onEnd(!ok && !cut); c.width = c.height = 1; if (ok) { dlg.showModal(); dlg.dataset.from = 'live'; ready(b); } });
    return true;
  }
  function liveFrame(lines) { if (!live) return; const c = $('#reccv').getContext('2d'); blank(c, FORMATS.story, app.page(), app.style()); all(c, lines); }
  function liveStop(cancel) { if (!live) return; clearTimeout(live.timer); const l = live; live = null; cut = !!cancel; l.r.stop(cancel); if (!cancel) app.saving(); }
  root.OrthoShare = { init, open, liveStart, liveFrame, liveStop, recording: () => (live ? (performance.now() - live.t0) / 1000 : 0), canRecord: () => !!mime(), tracer };
  if (typeof module !== 'undefined') module.exports = root.OrthoShare;
})(typeof self !== 'undefined' ? self : globalThis);
