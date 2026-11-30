(function () {
  'use strict';
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const { DEFAULTS, PRESETS } = Ortho;
  const LABELS = { eskiz: 'Eskiz', portre: 'Portre', yogun: 'Yoğun', iskele: 'İskele', az: 'Az çizgi' };
  const pct = (v) => Math.round(v * 100) + '%', mm = (v) => String(v).replace('.', ',') + ' mm';
  const GROUPS = [
    ['Çizgi', true, [['contour', 'Kontur', 0, 1, .05, pct], ['step', 'Basamak', 1.5, 10, .1, mm], ['overshoot', 'Taşma', 0, 20, .5, mm], ['cross', 'Dik kesen çizgi', 0, 1, .05, pct], ['tone', 'Gölge', 0, 1.2, .05, pct], ['hatch', 'Tarama aralığı', .6, 3, .1, mm], ['empty', 'Boş bırakma', 0, .8, .02, pct]]],
    ['Uzatma', true, [['extend', 'Uzunluk', 0, 80, 1, mm], ['extendShare', 'Uzayan çizgi', .05, 1, .05, pct], ['extendVary', 'Boy farkı', 0, 1, .05, pct], ['extendGap', 'Uzantı aralığı', .4, 6, .2, mm]]],
    ['Fotoğraf', true, [['vignette', 'Kenarı boşalt', 0, 1, .02, pct], ['brightness', 'Işık', -.6, .6, .02, pct], ['contrast', 'Kontrast', -.3, 1, .05, pct], ['local', 'Yerel kontrast', 0, 1, .05, pct]]],
    ['İnce ayar', false, [['edges', 'Kontur hassasiyeti', .1, 1, .05, pct], ['smooth', 'Yumuşatma', .2, 2, .05, mm], ['minContour', 'En kısa kontur', 1, 25, 1, mm], ['maxLine', 'En uzun çizgi', 5, 150, 1, mm], ['minLine', 'En kısa çizgi', .8, 8, .2, mm], ['tail', 'Gölge taşması', 0, 2, .1, pct], ['join', 'Uçları birleştir', 0, 5, .1, mm], ['maxStrokes', 'Çizgi sınırı', 200, 20000, 100, (v) => v]]],
  ];
  const PAGESL = [['margin', 'Kenar boşluğu', 5, 40, 1, mm], ['pen', 'Kalem ucu', .2, 1.5, .1, mm]];
  const PAGES = { a4: ['A4 dikey', 210, 297], a4y: ['A4 yatay', 297, 210], a5: ['A5 dikey', 148, 210], kare: ['Kare 200 mm', 200, 200], ozel: ['Özel ölçü'] };
  const PLOT = [300, 255]; // H2S kalem çizim alanı, mm
  const HINTS = { move: 'Kağıdın üstünde sürükle, tekerlekle ya da iki parmakla yakınlaştır.', erase: 'Boyadığın yere çizgi gelmez. Dağınık arka plan için.', detail: 'Göz, ağız gibi yerleri boya. Orası daha sık ve ince çizilir.', photo: 'Çizimin altındaki fotoğraf gösteriliyor.' };

  const S = { preset: 'portre', p: Object.assign({}, DEFAULTS, PRESETS.portre), margin: 15, page: 'a4', src: null, mask: null, crop: { z: 1, x: .5, y: .5 }, tool: 'move', result: null, live: false, facing: 'user', anim: 0 };
  const view = $('#view'), ctx = view.getContext('2d'), sheet = $('#sheet'), mat = $('#mat'), cam = $('#cam');
  const tmp = document.createElement('canvas'), tctx = tmp.getContext('2d', { willReadFrequently: true });
  let pxmm = 2, name = 'cizim';

  // ---- kağıt ----
  function page() {
    const d = PAGES[S.page], w = S.page === 'ozel' ? num('#pw') : d[1], h = S.page === 'ozel' ? num('#ph') : d[2];
    const m = Math.min(S.margin, w / 2 - 15, h / 2 - 15);
    return { w, h, ox: m, oy: m, aw: w - 2 * m, ah: h - 2 * m };
  }
  const num = (q) => Math.max(40, Math.min(300, +$(q).value || 200));
  function layout() {
    const pg = page(), W = mat.clientWidth, H = mat.clientHeight - (S.live ? $('#livebar').offsetHeight + 8 : 0), pad = Math.min(36, W * .05);
    pxmm = Math.max(.2, Math.min((W - 2 * pad) / pg.w, (H - 2 * pad) / pg.h));
    const cw = pg.w * pxmm, ch = pg.h * pxmm, dpr = Math.min(3, window.devicePixelRatio || 1);
    Object.assign(sheet.style, { width: cw + 'px', height: ch + 'px', left: (W - cw) / 2 + 'px', top: (H - ch) / 2 + 'px' });
    mat.style.backgroundSize = [100, 100, 10, 10].map((v) => `${v * pxmm}px ${v * pxmm}px`).join(',');
    mat.style.backgroundPosition = `${(W - cw) / 2}px ${(H - ch) / 2}px`;
    view.width = Math.round(cw * dpr); view.height = Math.round(ch * dpr);
    paint();
    const fits = (pg.aw <= PLOT[0] && pg.ah <= PLOT[1]) || (pg.ah <= PLOT[0] && pg.aw <= PLOT[1]);
    const turn = fits && !(pg.aw <= PLOT[0] && pg.ah <= PLOT[1]);
    $('#fit').className = fits ? '' : 'bad';
    $('#fit').textContent = fits ? `Çizim ${pg.aw} × ${pg.ah} mm, H2S alanına sığıyor${turn ? ' (90° çevir)' : ''}.` : `Çizim ${pg.aw} × ${pg.ah} mm, H2S alanına (300 × 255 mm) sığmıyor. Kenar boşluğunu artır.`;
  }
  function paint(lines, frac) {
    const k = view.width / page().w, pg = page(); lines = lines || (S.result && S.result.lines);
    render(ctx, k, pg, lines, frac);
  }
  function render(c, k, pg, lines, frac) {
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#fbfbf8'; c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    if (S.src && S.tool === 'photo' && c === ctx) { c.setTransform(k, 0, 0, k, pg.ox * k, pg.oy * k); place(c, S.src, pg.aw, pg.ah); return; }
    if (S.src && c === ctx && (S.tool === 'erase' || S.tool === 'detail')) { c.save(); c.globalAlpha = .28; c.setTransform(k, 0, 0, k, pg.ox * k, pg.oy * k); place(c, S.src, pg.aw, pg.ah); c.globalAlpha = .45; if (S.mask) place(c, S.mask, pg.aw, pg.ah); c.restore(); }
    if (!lines) return;
    c.setTransform(k, 0, 0, k, pg.ox * k, pg.oy * k);
    c.strokeStyle = $('#ink').value; c.lineWidth = Math.max(S.p.pen, .7 / k); c.lineCap = 'round'; c.lineJoin = 'round';
    let left = frac == null ? Infinity : frac * S.result.stats.down; c.beginPath();
    for (const l of lines) {
      if (left <= 0) break; c.moveTo(l[0][0], l[0][1]);
      for (let i = 1; i < l.length && left > 0; i++) { const d = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]), t = Math.min(1, left / d); c.lineTo(l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t); left -= d; }
    }
    c.stroke();
  }
  // Fotoğrafı kadraja yerleştir: crop.x/y fotoğrafın merkeze gelen noktası, z yakınlaştırma
  function frame(W, H, iw, ih) { const s = Math.max(W / iw, H / ih) * S.crop.z; return { s, x: W / 2 - S.crop.x * iw * s, y: H / 2 - S.crop.y * ih * s }; }
  function place(c, im, W, H) {
    const ref = S.src, f = frame(W, H, ref.width, ref.height);
    c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip(); c.drawImage(im, f.x, f.y, ref.width * f.s, ref.height * f.s); c.restore();
  }
  function clampCrop() {
    if (!S.src) return; const pg = page(), c = S.crop; c.z = Math.max(1, Math.min(8, c.z));
    const s = Math.max(pg.aw / S.src.width, pg.ah / S.src.height) * c.z, hx = pg.aw / s / S.src.width / 2, hy = pg.ah / s / S.src.height / 2;
    c.x = Math.max(hx, Math.min(1 - hx, c.x)); c.y = Math.max(hy, Math.min(1 - hy, c.y));
  }

  // ---- motor ----
  let worker = null, job = 0, busy = false, again = null, fail = null;
  try { if (location.protocol !== 'file:') { worker = new Worker('js/worker.js'); worker.onerror = (e) => { e.preventDefault(); worker = null; if (fail) fail(new Error('yeniden deneniyor')); schedule(60); }; } } catch (e) { worker = null; }
  function run(img, params) {
    const id = ++job;
    return new Promise((res, rej) => {
      if (!worker) return setTimeout(() => { try { res(Ortho.draw(img, params)); } catch (e) { rej(e); } }, 20);
      fail = rej; worker.onmessage = (e) => { if (e.data.id !== id) return; e.data.error ? rej(new Error(e.data.error)) : res(e.data.result); };
      worker.postMessage({ id, img, params });
    });
  }
  function grab(W) {
    const pg = page(), H = Math.round(W * pg.ah / pg.aw), n = W * H;
    tmp.width = W; tmp.height = H; tctx.fillStyle = '#fff'; tctx.fillRect(0, 0, W, H); tctx.imageSmoothingQuality = 'high';
    place(tctx, S.src, W, H);
    const d = tctx.getImageData(0, 0, W, H).data, gray = new Float32Array(n);
    for (let i = 0; i < n; i++) gray[i] = (.12 * d[i * 4] + .66 * d[i * 4 + 1] + .22 * d[i * 4 + 2]) / 255; // yeşil ağırlıklı: dudak ve kaş tenden daha iyi ayrışır
    let mask = null;
    if (S.mask) { tctx.clearRect(0, 0, W, H); place(tctx, S.mask, W, H); const q = tctx.getImageData(0, 0, W, H).data; mask = new Float32Array(n); for (let i = 0; i < n; i++) { const a = q[i * 4 + 3] / 255; mask[i] = q[i * 4] > q[i * 4 + 2] ? -a : a; } }
    return { gray, mask, w: W, h: H };
  }
  let timer = 0;
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(compute, ms == null ? 120 : ms); }
  async function compute() {
    if (!S.src || S.live) return;
    if (busy) { again = true; return; }
    busy = true; again = null; cancelAnimationFrame(S.anim);
    const t = setTimeout(() => { $('#busy').hidden = false; }, 250), pg = page();
    try {
      const W = Math.max(240, Math.min(1400, Math.round(pg.aw * 5)));
      const r = await run(grab(W), Object.assign({}, S.p, { areaW: pg.aw, areaH: pg.ah }));
      if (!S.live) { S.result = r; report(); paint(); }
    } catch (e) { toast('Çizim tamamlanamadı: ' + e.message); }
    clearTimeout(t); $('#busy').hidden = true; busy = false;
    if (again) schedule(0);
  }
  function report() {
    const r = S.result; $$('[data-act=pdf],[data-act=svg],[data-act=png],[data-act=play],[data-act=share]').forEach((b) => { b.disabled = !r; });
    if (!r) { $('#stats').textContent = ''; return; }
    const t = Math.round(r.stats.seconds / 60);
    $('#stats').textContent = `${r.stats.paths} kalem inişi, ${(r.stats.down / 1000).toFixed(1).replace('.', ',')} m çizgi, kabaca ${t < 1 ? '1 dakikadan az' : t < 90 ? t + ' dakika' : (t / 60).toFixed(1).replace('.', ',') + ' saat'}.`;
  }

  // ---- kaynak ----
  function setSource(im, keepName) {
    const max = 1800, k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    S.src = c; S.mask = null; S.crop = { z: 1, x: .5, y: .5 }; S.result = null; $('#empty').hidden = true; if (!keepName) name = 'cizim';
    report(); paint(); schedule(0);
  }
  function viaImg(file) { return new Promise((res, rej) => { const i = new Image(), u = URL.createObjectURL(file); i.onload = () => { res(i); setTimeout(() => URL.revokeObjectURL(u), 3000); }; i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('açılamadı')); }; i.src = u; }); }
  async function load(file) {
    if (!file) return; stopCam();
    try {
      let im; try { im = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { im = await viaImg(file); } // eski telefon tarayıcıları
      setSource(im); if (im.close) im.close(); name = (file.name || 'cizim').replace(/\.[^.]+$/, '') || 'cizim';
    } catch (e) { toast('Bu dosya açılamadı. JPG veya PNG dene.'); if (!S.src) $('#empty').hidden = false; }
  }

  // ---- kamera ----
  let camTry = 0, resume = false;
  const CAMERR = { NotAllowedError: 'Kamera izni verilmedi. Tarayıcının site ayarlarından kameraya izin ver.', NotFoundError: 'Bu cihazda kamera bulunamadı. Fotoğraf seçerek devam edebilirsin.', NotReadableError: 'Kamerayı başka bir uygulama kullanıyor. Onu kapatıp yeniden dene.' };
  const INAPP = /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|BytedanceWebview|Snapchat/i.test(navigator.userAgent);
  async function startCam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast(INAPP ? 'Bu pencerede kamera kapalı. Sayfayı Safari veya Chrome ile aç.' : 'Canlı kamera için sayfa localhost veya https üzerinden açılmalı. Fotoğraf seçerek devam edebilirsin.'); return; }
    const mine = ++camTry; haltCam();
    let st; try { st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: S.facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }); }
    catch (e) { if (mine === camTry) { stopCam(); if (!S.src) $('#empty').hidden = false; toast(INAPP ? 'Bu pencerede kamera açılmadı. Sayfayı Safari veya Chrome ile aç.' : CAMERR[e.name] || 'Kameraya erişilemedi. Tarayıcının kamera iznini kontrol et.'); } return; }
    if (mine !== camTry) { st.getTracks().forEach((t) => t.stop()); return; } // bu arada vazgeçildi
    cam.srcObject = st; st.getVideoTracks()[0].onended = () => { if (cam.srcObject === st) { stopCam(); if (!S.result) { S.src = null; paint(); $('#empty').hidden = false; } toast('Kamera kapandı.'); } };
    try { await cam.play(); } catch (e) { /* kare gelince döngü başlar */ }
    if (mine !== camTry) return;
    S.live = true; S.result = null; S.mask = null; S.crop = { z: 1, x: .5, y: .5 }; if (S.tool !== 'move') setTool('move');
    $('#empty').hidden = true; $('#livebar').hidden = false; document.body.classList.add('live'); report(); layout(); if (!looping) liveLoop();
  }
  const liveCv = document.createElement('canvas');
  function camFrame(max, into) { // canlıda hep aynı küçük tuval: telefonda tuval belleği çabuk doluyor
    const k = Math.min(1, max / Math.max(cam.videoWidth, cam.videoHeight)), c = into || document.createElement('canvas'), w = Math.round(cam.videoWidth * k), h = Math.round(cam.videoHeight * k);
    if (c.width !== w) c.width = w; if (c.height !== h) c.height = h; const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0);
    if (S.facing === 'user') { x.translate(w, 0); x.scale(-1, 1); } x.drawImage(cam, 0, 0, w, h); return c;
  }
  let looping = false, liveW = 300, pace = 70;
  async function liveLoop() {
    looping = true;
    while (S.live) {
      if (cam.videoWidth && !busy && !$('#share').open) {
        busy = true; const t0 = performance.now(); S.src = camFrame(640, liveCv); clampCrop(); const pg = page();
        // Canlıda kaba ızgara: az piksel, seyrek tarama, akıcı önizleme
        try { const r = await run(grab(liveW), Object.assign({}, S.p, { areaW: pg.aw, areaH: pg.ah, hatch: Math.max(S.p.hatch, pg.aw / 120), maxStrokes: 2600, join: 0 })); if (S.live) { paint(r.lines); OrthoShare.liveFrame(r.lines); } } catch (e) { /* sonraki kare */ }
        busy = false;
        // Telefonun hızına göre ızgarayı ayarla; her karede oynamasın diye yalnızca belirgin farkta
        pace = pace * .85 + (performance.now() - t0) * .15;
        if (pace > 125 && liveW > 170) { liveW = Math.max(170, liveW - 30); pace = 90; } else if (pace < 45 && liveW < 330) { liveW += 30; pace = 70; }
      }
      const s = OrthoShare.recording(); if (s) $('#recbtn').textContent = `Durdur ${Math.floor(s)} sn`;
      await new Promise((f) => setTimeout(f, 15));
    }
    looping = false;
    if (again) schedule(0); // canlı kare sürerken istenen tam çizim
  }
  function haltCam() { OrthoShare.liveStop(true); if (cam.srcObject) { const s = cam.srcObject; cam.srcObject = null; s.getTracks().forEach((t) => t.stop()); } }
  function stopCam() { camTry++; const was = S.live; S.live = false; haltCam(); $('#livebar').hidden = true; document.body.classList.remove('live'); if (was) layout(); }
  function record() {
    if (OrthoShare.recording()) { OrthoShare.liveStop(); return; }
    const ok = OrthoShare.liveStart((bad) => { $('#recbtn').textContent = 'Video çek'; $('#recbtn').classList.remove('on'); $('#recbtn').disabled = false; if (bad) toast('Video kaydedilemedi. Yeniden dene.'); });
    if (!ok) { toast('Bu tarayıcı video kaydını desteklemiyor.'); return; } $('#recbtn').classList.add('on');
  }
  document.addEventListener('visibilitychange', () => { // arka planda kamera açık kalmasın
    if (document.hidden && S.live) { resume = true; stopCam(); } else if (!document.hidden && resume) { resume = false; startCam(); }
  });

  // ---- dışa aktar ----
  function save(data, type, ext) {
    const b = data instanceof Blob ? data : new Blob([data], { type });
    if (navigator.standalone && navigator.canShare) { const f = new File([b], `${name}-ortho.${ext}`, { type }); if (navigator.canShare({ files: [f] })) { navigator.share({ files: [f] }).catch(() => {}); return; } } // iPhone ana ekran uygulamasında indirme yok, paylaş menüsünden Dosyalar'a kaydedilir
    const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = `${name}-ortho.${ext}`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 20000); }
  function play(ms, done) {
    cancelAnimationFrame(S.anim); const t0 = performance.now();
    const f = (t) => { const k = Math.min(1, (t - t0) / ms); paint(null, k); if (k < 1) S.anim = requestAnimationFrame(f); else { paint(); if (done) setTimeout(done, 1200); } };
    S.anim = requestAnimationFrame(f);
  }
  const ACT = {
    open() { $('#file').click(); }, camera: startCam, stop() { stopCam(); S.src = null; S.result = null; report(); paint(); $('#empty').hidden = false; }, flip() { if (OrthoShare.recording()) return; S.facing = S.facing === 'user' ? 'environment' : 'user'; startCam(); },
    shoot() { if (!cam.videoWidth) return; const f = camFrame(1800); stopCam(); const c = Object.assign({}, S.crop); setSource(f); S.crop = c; name = 'portre'; },
    seed() { S.p.seed = (Math.random() * 1e9) | 0; schedule(0); }, clearmask() { S.mask = null; paint(); schedule(0); },
    pdf() { save(OrthoExport.pdf(S.result.lines, page(), S.p.pen), 'application/pdf', 'pdf'); }, svg() { save(OrthoExport.svg(S.result.lines, page(), S.p.pen), 'image/svg+xml', 'svg'); },
    png() { const pg = page(), c = document.createElement('canvas'), k = 2000 / Math.max(pg.w, pg.h); c.width = Math.round(pg.w * k); c.height = Math.round(pg.h * k); render(c.getContext('2d'), k, pg, S.result.lines); c.toBlob((b) => save(b, 'image/png', 'png')); },
    play() { play(7000); }, rec: record, share() { cancelAnimationFrame(S.anim); paint(); OrthoShare.open(); },
    async copy() { try { await navigator.clipboard.writeText(location.href); toast('Link kopyalandı. Safari veya Chrome’a yapıştır.'); } catch (e) { toast(location.href); } },
  };
  let tt = 0; function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 5000); }

  // ---- kontroller ----
  const sync = [];
  function slider(host, [key, label, min, max, step, fmt], obj, on) {
    const l = document.createElement('label'); l.className = 'sl'; l.innerHTML = `<span></span><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`; l.firstChild.textContent = label;
    const i = l.children[1], o = l.children[2], show = () => { i.value = obj()[key]; o.textContent = fmt(+i.value); };
    i.addEventListener('input', () => { obj()[key] = +i.value; o.textContent = fmt(+i.value); on(); }); sync.push(show); show(); host.append(l);
  }
  function extendExtras(d) { // uzatmanın yönü ve gölge çizgilerinin katılıp katılmayacağı
    const l = document.createElement('label'); l.className = 'sl'; l.innerHTML = '<span>Yön</span><select></select>';
    const q = l.lastChild; [['dis', 'Dışa, yüz temiz kalır'], ['kontur', 'Her yöne, konturda durur'], ['her', 'Her yöne, durmaz']].forEach(([v, n]) => q.add(new Option(n, v)));
    q.onchange = () => { S.p.extendTo = q.value; schedule(); };
    const c = document.createElement('label'); c.className = 'check'; c.innerHTML = '<input type="checkbox">Gölge çizgileri de uzasın';
    const i = c.firstChild; i.onchange = () => { S.p.extendShade = i.checked; schedule(); };
    const show = () => { q.value = S.p.extendTo; i.checked = S.p.extendShade; }; sync.push(show); show(); d.append(l, c);
  }
  for (const [title, open, rows] of GROUPS) { const d = document.createElement('details'); d.open = open; d.innerHTML = '<summary></summary>'; d.firstChild.textContent = title; rows.forEach((r) => slider(d, r, () => S.p, () => schedule())); if (title === 'Fotoğraf') { const c = document.createElement('label'); c.className = 'check'; c.innerHTML = '<input type="checkbox">Açık ve koyuyu ters çevir'; const i = c.firstChild; i.onchange = () => { S.p.invert = i.checked; schedule(); }; d.append(c); } if (title === 'Uzatma') extendExtras(d); $('#sliders').append(d); }
  slider($('#liveext'), ['extend', 'Uzatma', 0, 80, 1, mm], () => S.p, () => sync.forEach((f) => f()));
  PAGESL.forEach((r) => slider($('#pagesl'), r, () => (r[0] === 'pen' ? S.p : S), () => { clampCrop(); layout(); schedule(); }));
  for (const k of Object.keys(PRESETS)) {
    for (const host of ['#presets .seg', '#livepresets']) { const b = document.createElement('button'); b.textContent = LABELS[k]; b.dataset.preset = k; b.setAttribute('aria-pressed', k === S.preset);
    b.onclick = () => { // stil yalnızca çizgi dilini değiştirir; ışık, kalem ve fırça ayarların kalır
      const keep = {}; ['seed', 'vignette', 'brightness', 'contrast', 'invert', 'pen', 'join', 'extend', 'extendTo', 'extendShare', 'extendVary', 'extendGap', 'extendShade'].forEach((q) => { keep[q] = S.p[q]; });
      S.preset = k; S.p = Object.assign({}, DEFAULTS, PRESETS[k], keep); sync.forEach((f) => f()); $$('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.preset === k)); schedule(0);
    }; $(host).append(b); }
  }
  for (const k in PAGES) $('#page').add(new Option(PAGES[k][0], k));
  $('#page').onchange = () => { S.page = $('#page').value; $('#custom').hidden = S.page !== 'ozel'; clampCrop(); layout(); schedule(); };
  ['#pw', '#ph'].forEach((q) => { $(q).onchange = () => { $(q).value = num(q); clampCrop(); layout(); schedule(); }; });
  $('#ink').oninput = () => paint(); $('#brush').oninput = (e) => { e.target.nextElementSibling.textContent = e.target.value + ' mm'; };
  function setTool(t) { S.tool = t; $$('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === t)); $('#toolhint').textContent = HINTS[t]; $('#brushrow').hidden = t !== 'erase' && t !== 'detail'; view.style.cursor = t === 'move' ? 'grab' : t === 'photo' ? 'default' : 'crosshair'; paint(); }
  $$('[data-tool]').forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) ACT[b.dataset.act](); });
  $('#file').onchange = (e) => { load(e.target.files[0]); e.target.value = ''; };
  mat.addEventListener('dragover', (e) => e.preventDefault()); mat.addEventListener('drop', (e) => { e.preventDefault(); load(e.dataTransfer.files[0]); });
  window.addEventListener('paste', (e) => { const f = [...(e.clipboardData ? e.clipboardData.files : [])][0]; if (f) load(f); });

  // ---- işaretçi: kadraj ve fırça ----
  const pts = new Map(); let last = null;
  const pos = (e) => { const r = view.getBoundingClientRect(), pg = page(); return { x: (e.clientX - r.left) / pxmm - pg.ox, y: (e.clientY - r.top) / pxmm - pg.oy }; };
  function dab(a, b) {
    if (!S.mask) { S.mask = document.createElement('canvas'); S.mask.width = S.src.width; S.mask.height = S.src.height; }
    const pg = page(), f = frame(pg.aw, pg.ah, S.src.width, S.src.height), c = S.mask.getContext('2d'), q = (v) => [(v.x - f.x) / f.s, (v.y - f.y) / f.s];
    c.lineCap = 'round'; c.lineWidth = +$('#brush').value / f.s; c.strokeStyle = S.tool === 'erase' ? '#e02000' : '#0040ff'; c.beginPath(); c.moveTo(...q(a)); const t = q(b); c.lineTo(t[0] + .01, t[1]); c.stroke();
  }
  view.addEventListener('pointerdown', (e) => { if (!S.src || S.live || S.tool === 'photo') return; view.setPointerCapture(e.pointerId); const v = pos(e); pts.set(e.pointerId, v); last = v; cancelAnimationFrame(S.anim); if (S.tool !== 'move') { dab(v, v); paint(); } });
  view.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return; const v = pos(e), old = pts.get(e.pointerId);
    if (S.tool !== 'move') { dab(old, v); pts.set(e.pointerId, v); paint(); return; }
    const pg = page(), f = frame(pg.aw, pg.ah, S.src.width, S.src.height);
    if (pts.size === 2) { const o = [...pts.entries()].find(([k]) => k !== e.pointerId)[1]; S.crop.z *= Math.hypot(v.x - o.x, v.y - o.y) / (Math.hypot(old.x - o.x, old.y - o.y) || 1); }
    const n = pts.size; S.crop.x -= (v.x - old.x) / n / f.s / S.src.width; S.crop.y -= (v.y - old.y) / n / f.s / S.src.height; pts.set(e.pointerId, v); clampCrop(); schedule(40);
  });
  const up = (e) => { if (pts.delete(e.pointerId) && S.tool !== 'move') schedule(0); }; view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { if (!S.src || S.live || S.tool !== 'move') return; e.preventDefault(); S.crop.z *= Math.exp(-e.deltaY * .0015); clampCrop(); schedule(40); }, { passive: false });

  OrthoShare.init({ page, lines: () => S.result && S.result.lines, total: () => S.result.stats.down, style: () => ({ ink: $('#ink').value, pen: S.p.pen }), name: () => name, save, saving: () => { $('#recbtn').disabled = true; $('#recbtn').textContent = 'Hazırlanıyor'; }, photo: (c, pg) => { if (S.src) place(c, S.src, pg.aw, pg.ah); } });
  $('#inapp').hidden = !INAPP; $('#recbtn').hidden = !OrthoShare.canRecord();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || /[?&]sw=1/.test(location.search))) navigator.serviceWorker.register('sw.js').catch(() => {});
  new ResizeObserver(layout).observe(mat); setTool('move'); report(); layout();
  window.__ortho = { S, load, page };
})();
