/* Ortho Painter çizim motoru.
 * Girdi: gri tonlama raster. Çıktı: mm cinsinden, SADECE yatay/dikey parçalardan oluşan polyline'lar.
 * Saf JS: tarayıcı, Web Worker ve Node'da aynı şekilde çalışır. */
(function (root) {
  'use strict';

  function rng(seed) { // mulberry32
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // Üç kez kutu bulanıklığı ≈ Gauss
  function blur(src, w, h, sigma) {
    if (sigma < 0.3) return Float32Array.from(src);
    const r = Math.max(1, Math.round(sigma));
    let a = Float32Array.from(src), b = new Float32Array(src.length);
    const n = 2 * r + 1;
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) {
        const o = y * w; let s = 0;
        for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, w - 1)];
        for (let x = 0; x < w; x++) {
          b[o + x] = s / n;
          s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let i = -r; i <= r; i++) s += b[clamp(i, 0, h - 1) * w + x];
        for (let y = 0; y < h; y++) {
          a[y * w + x] = s / n;
          s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
        }
      }
    }
    return a;
  }

  function percentile(arr, weight, p) {
    const hist = new Uint32Array(512); let n = 0;
    for (let i = 0; i < arr.length; i++) if (!weight || weight[i] > 0.5) { hist[clamp(arr[i] * 511 | 0, 0, 511)]++; n++; }
    let acc = 0;
    for (let i = 0; i < 512; i++) { acc += hist[i]; if (acc >= n * p) return i / 511; }
    return 1;
  }

  function prepare(gray, mask, w, h, p) {
    const n = w * h;
    const keep = new Float32Array(n).fill(1);
    const detail = new Float32Array(n);
    if (mask) for (let i = 0; i < n; i++) { if (mask[i] < 0) keep[i] *= 1 + mask[i]; else if (mask[i] > 0) { detail[i] = mask[i]; keep[i] = Math.max(keep[i], mask[i]); } }
    if (p.vignette > 0) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.48) * 2, d = Math.hypot(dx, dy);
      const r0 = 1.25 - p.vignette * 0.75;
      keep[y * w + x] *= 1 - clamp((d - r0) / 0.3, 0, 1) * Math.min(1, p.vignette * 3);
    }
    const soft = blur(keep, w, h, Math.max(1, w / 400));
    const lo = percentile(gray, keep, 0.015), hi = Math.max(lo + 0.08, percentile(gray, keep, 0.985));
    const L = new Float32Array(n);
    for (let i = 0; i < n; i++) L[i] = clamp((gray[i] - lo) / (hi - lo), 0, 1);
    const wide = blur(L, w, h, w / 14);
    for (let i = 0; i < n; i++) {
      const loc = L[i] + (L[i] - wide[i]) * (p.local * 1.4 + detail[i] * 0.8);
      L[i] = clamp((loc - 0.5) * (1 + p.contrast) + 0.5 + p.brightness * 0.5, 0, 1);
      if (p.invert) L[i] = 1 - L[i];
    }
    return { L, keep: soft, detail };
  }

  // Canny benzeri kontur zincirleri
  function contours(L, keep, detail, w, h, p, s) {
    const n = w * h;
    const b = blur(L, w, h, p.smooth * s);
    const masked = new Float32Array(n);
    for (let i = 0; i < n; i++) masked[i] = b[i] * keep[i] + (1 - keep[i]) * 1;
    const gx = new Float32Array(n), gy = new Float32Array(n), m = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const X = (masked[i + 1 - w] - masked[i - 1 - w]) + 2 * (masked[i + 1] - masked[i - 1]) + (masked[i + 1 + w] - masked[i - 1 + w]);
      const Y = (masked[i + w - 1] - masked[i - w - 1]) + 2 * (masked[i + w] - masked[i - w]) + (masked[i + w + 1] - masked[i - w + 1]);
      gx[i] = X; gy[i] = Y; m[i] = Math.hypot(X, Y) * (1 + detail[i]);
    }
    let peak = 0; { const a = []; for (let i = 0; i < n; i += 5) if (m[i] > 1e-3) a.push(m[i]); a.sort((q, c) => q - c); peak = a.length ? a[(a.length * 0.97) | 0] : 1; }
    const lm = blur(m, w, h, Math.max(2, w / 16)), str = Float32Array.from(m);
    for (let i = 0; i < n; i++) m[i] = m[i] / (lm[i] * 1.1 + 0.16 * peak); // yerel eşik: aydınlık çene hattı da yakalansın
    const all = []; for (let i = 0; i < n; i += 3) if (m[i] > 1e-3) all.push(m[i]);
    all.sort((a, c) => a - c);
    const top = all.length ? all[(all.length * 0.985) | 0] : 1;
    const hiT = top * (0.95 - 0.8 * p.edges), loT = hiT * 0.4;
    const thin = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (m[i] < loT) continue;
      const ax = Math.abs(gx[i]), ay = Math.abs(gy[i]); let d;
      if (ax > 2.414 * ay) d = 1; else if (ay > 2.414 * ax) d = w; else d = gx[i] * gy[i] > 0 ? w + 1 : w - 1;
      if (m[i] >= m[i - d] && m[i] > m[i + d]) thin[i] = m[i] >= hiT ? 2 : 1;
    }
    const seen = new Uint8Array(n), chains = [];
    const nb = [1, w, -1, -w, w + 1, w - 1, -w + 1, -w - 1];
    const walk = (i0) => { const out = []; let i = i0; for (;;) { let nx = -1; for (const d of nb) { const j = i + d; if (j >= 0 && j < n && thin[j] && !seen[j]) { nx = j; break; } } if (nx < 0) return out; seen[nx] = 1; out.push(nx); i = nx; } };
    const minLen = Math.max(4, p.minContour * s);
    for (let i = 0; i < n; i++) if (thin[i] === 2 && !seen[i]) {
      seen[i] = 1;
      const a = walk(i), c = walk(i);
      const chain = c.reverse().concat([i], a);
      if (chain.length < minLen * (detail[i] > 0.3 ? 0.4 : 1)) continue;
      let sum = 0;
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (const j of chain) { sum += str[j]; const x = j % w, y = (j / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      chains.push({ pts: chain, str: clamp(sum / chain.length / (peak || 1), 0, 1), size: Math.hypot(x1 - x0, y1 - y0) });
    }
    chains.sort((a, c) => c.pts.length * c.str - a.pts.length * a.str);
    return { chains, gx, gy, thin };
  }

  function simplify(P, eps) {
    const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
    const st = [[0, P.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let best = -1, bd = eps;
      const dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], len = Math.hypot(dx, dy);
      for (let i = a + 1; i < b; i++) {
        const ex = P[i][0] - P[a][0], ey = P[i][1] - P[a][1];
        const d = len < 1e-6 ? Math.hypot(ex, ey) : Math.abs(dx * ey - dy * ex) / len;
        if (d > bd) { bd = d; best = i; }
      }
      if (best > 0) { keep[best] = 1; st.push([a, best], [best, b]); }
    }
    return P.filter((_, i) => keep[i]);
  }

  /* Ana fonksiyon.
   * img: {gray: Float32Array 0..1, mask?: Float32Array -1..1, w, h}
   * p: parametreler (DEFAULTS), alan: p.areaW x p.areaH mm */
  function draw(img, params) {
    const p = Object.assign({}, DEFAULTS, params);
    const { w, h } = img, n = w * h, s = w / p.areaW; // piksel / mm
    const R = rng(p.seed);
    const { L, keep, detail } = prepare(img.gray, img.mask, w, h, p);
    const { chains, gx, gy, thin } = contours(L, keep, detail, w, h, p, s);

    // Hedef koyuluk; açık tonlar bilerek boş bırakılır
    const D = new Float32Array(n), Lb = blur(L, w, h, 0.25 * s);
    for (let i = 0; i < n; i++) {
      let d = clamp((1 - Lb[i] - p.empty) / (1 - p.empty), 0, 1);
      d = Math.pow(d, 1.25) * p.tone * keep[i] * (1 + 0.35 * detail[i]);
      D[i] = Math.min(d, 1.25);
    }
    const spacing = Math.max(p.hatch, p.pen) * s, r = Math.max(1, Math.round(spacing * 1.35));
    const amp = spacing / (2 * (r + 1));
    const occ = [new Uint8Array(n), new Uint8Array(n)];
    // aynı yöndeki iki gölge çizgisi arasında en az bu kadar boşluk kalır: dolgu oluşmaz, kağıt yıpranmaz
    const penR = Math.max(1, Math.round(Math.max(p.pen * 1.15, p.hatch * 0.6) * s) - 1);
    const penC = Math.max(0, Math.round(p.pen * s * 0.5) - 1); // kontur çizgisi gölgeyi daha az engeller
    const strokes = []; // {o:0 yatay|1 dikey, c, a, b} piksel

    function add(o, c, a, b, k, shade) {
      const A = o ? h : w, C = o ? w : h;
      c = Math.round(c); a = Math.round(a); b = Math.round(b);
      if (a > b) { const t = a; a = b; b = t; }
      a = Math.max(0, a); b = Math.min(A - 1, b);
      if (c < 0 || c >= C || b - a < 1) return false;
      // hedefin karşıladığı mürekkebi düş
      for (let d = -r; d <= r; d++) {
        const cc = c + d; if (cc < 0 || cc >= C) continue;
        const q = amp * (1 - Math.abs(d) / (r + 1)) * (k || 1), near = Math.abs(d) <= (shade ? penR : penC);
        for (let t = a; t <= b; t++) { const i = o ? t * w + cc : cc * w + t; D[i] -= q; if (near) occ[o][i] = 1; }
      }
      strokes.push({ o, c, a, b });
      return true;
    }
    function crowded(o, c, a, b) { // kontur tekrarları için: kalemin kendi genişliği kadar yakınlık yeterli
      c = Math.round(c); a = Math.round(a); b = Math.round(b);
      if (a > b) { const t = a; a = b; b = t; }
      const A = o ? h : w, C = o ? w : h;
      if (c < 0 || c >= C) return true;
      let k = 0, m = 0;
      for (let t = Math.max(0, a); t <= Math.min(A - 1, b); t++) { m++; if (occ[o][o ? t * w + c : c * w + t]) k++; }
      return m === 0 || k / m > 0.55;
    }

    // Çizgi en yakın başka konturda durur (gözün, ağzın içinden geçmez)
    function reachTo(o, x, y, dir, l) {
      const skip = Math.max(3, 0.9 * s); let k = 0;
      for (k = 1; k < l; k++) {
        const X = o ? x : x + dir * k, Y = o ? y + dir * k : y;
        if (X < 0 || Y < 0 || X >= w || Y >= h) break;
        if (k > skip && thin[Y * w + X]) return Math.max(1, k - 0.5 * s);
      }
      return k;
    }

    // 1) Konturlar: merdiven basamağı + taşma + konturu dik kesen uzun çizgiler
    const step = p.step * s, over = p.overshoot * s, maxDim = Math.max(w, h);
    for (const ch of chains) {
      if (p.contour <= 0) break;
      const raw = ch.pts.map((i) => [i % w, (i / w) | 0]);
      const len = raw.length;
      const big = Math.pow(clamp(ch.size / (maxDim * 0.55), 0.04, 1), 1.5); // küçük detayda küçük jest
      const det = detail[ch.pts[len >> 1]];
      const st = step * (0.38 + 0.62 * big) * (1 - 0.4 * det);
      const P = simplify(raw, Math.max(0.6, st * 0.3));
      const passes = 1 + (p.contour > 0.45 ? 1 : 0) + (p.contour > 0.8 && ch.str > 0.5 ? 1 : 0);
      for (let pass = 0; pass < passes; pass++) {
        let [cx, cy] = P[0], flip = R() < 0.5;
        const off = pass ? st * 0.45 : 0, jx = (R() - 0.5) * 2 * off, jy = (R() - 0.5) * 2 * off;
        for (let k = 1; k < P.length; k++) {
          const dx = P[k][0] - P[k - 1][0], dy = P[k][1] - P[k - 1][1];
          const seg = st * (pass ? 1.5 : 1);
          const m = Math.max(1, Math.round(Math.min(Math.abs(dx), Math.abs(dy)) / seg));
          for (let q = 0; q < m; q++) {
            const nx = P[k - 1][0] + dx * (q + 1) / m, ny = P[k - 1][1] + dy * (q + 1) / m;
            const ov = () => over * (0.08 + 0.5 * big) * (0.3 + R());
            const lim = (o, x, y, d) => reachTo(o, clamp(Math.round(x), 0, w - 1), clamp(Math.round(y), 0, h - 1), d, ov());
            const H = (y) => { if (Math.abs(nx - cx) < st * 0.25) return; const l = Math.min(cx, nx), r = Math.max(cx, nx), A = l - lim(0, l, y, -1), B = r + lim(0, r, y, 1); if (!pass || !crowded(0, y + jy, A, B)) add(0, y + jy, A + jx, B + jx); };
            const V = (x) => { if (Math.abs(ny - cy) < st * 0.25) return; const l = Math.min(cy, ny), r = Math.max(cy, ny), A = l - lim(1, x, l, -1), B = r + lim(1, x, r, 1); if (!pass || !crowded(1, x + jx, A, B)) add(1, x + jx, A + jy, B + jy); };
            if (flip) { V(cx); H(ny); } else { H(cy); V(nx); }
            cx = nx; cy = ny;
          }
        }
      }
      if (p.cross > 0) { // "kılçık"lar ve teğet uzun çizgiler
        const gap = Math.max(p.pen * 2 * s, st * (2.6 - 1.7 * p.cross));
        const reach = over * (0.1 + 1.5 * big) * (0.6 + p.cross);
        for (let t = gap * R(); t < len; t += gap * (0.6 + 0.8 * R())) {
          const i = ch.pts[t | 0], x = i % w, y = (i / w) | 0;
          const horiz = Math.abs(gx[i]) > Math.abs(gy[i]);        // yatay gradyan → konturu yatay çizgi keser
          const a = reachTo(horiz ? 0 : 1, x, y, -1, reach * (0.35 + R())), b = reachTo(horiz ? 0 : 1, x, y, 1, reach * (0.35 + R()));
          if (reach < 1.5) continue;
          if (horiz) { if (!crowded(0, y, x - a, x + b)) add(0, y, x - a, x + b, 0.6); }
          else if (!crowded(1, x, y - a, y + b)) add(1, x, y - a, y + b, 0.6);
          if (big > 0.35 && R() < p.cross * 0.55) {
            const o = (R() < 0.5 ? -a : b) * R() * 0.9, l = reach * (0.5 + 0.9 * R());
            if (horiz) { if (!crowded(1, x + o, y - l, y + l)) add(1, x + o, y - l, y + l, 0.6); }
            else if (!crowded(0, y + o, x - l, x + l)) add(0, y + o, x - l, x + l, 0.6);
          }
        }
      }
    }
    const contourCount = strokes.length;

    // 2) Ton: en koyudan başlayarak kalan farkı çizgilerle doldur
    if (p.tone > 0) {
      const gs = Math.max(1, Math.round(spacing * 0.5)), seeds = [];
      for (let y = gs >> 1; y < h; y += gs) for (let x = gs >> 1; x < w; x += gs) if (D[y * w + x] > 0.08) seeds.push(y * w + x);
      for (let i = seeds.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0, t = seeds[i]; seeds[i] = seeds[j]; seeds[j] = t; }
      const eff = (o, i) => D[i] - (occ[o][i] ? 2 : 0);
      const maxL = p.maxLine * s, minL = Math.max(2, p.minLine * s);
      const ladder = [0.85, 0.68, 0.54, 0.43, 0.34, 0.26, 0.19, 0.13];
      outer: for (const tau of ladder) for (let rep = 0; rep < 2; rep++) for (const sd of seeds) {
        if (strokes.length >= p.maxStrokes) break outer;
        if (D[sd] < tau) continue;
        const x = (sd % w), y = (sd / w) | 0; let best = null;
        for (let o = 0; o < 2; o++) {
          if (eff(o, sd) < tau * 0.5) continue;
          const c = o ? x : y, t0 = o ? y : x, A = o ? h : w;
          const lim = maxL * (0.25 + 0.75 * R() * R()) * (1 - 0.6 * detail[sd]), stop = tau * 0.42, hole = Math.max(1, s * 0.5);
          let a = t0, b = t0, sum = eff(o, sd), cnt = 1, miss = 0;
          for (let t = t0 + 1; t < A && t - t0 < lim; t++) { const e = eff(o, o ? t * w + c : c * w + t); if (e < stop) { if (++miss > hole) break; } else { miss = 0; b = t; } sum += e; cnt++; }
          miss = 0;
          for (let t = t0 - 1; t >= 0 && t0 - t < lim; t--) { const e = eff(o, o ? t * w + c : c * w + t); if (e < stop) { if (++miss > hole) break; } else { miss = 0; a = t; } sum += e; cnt++; }
          const l = b - a; if (l < minL * (1 - 0.5 * detail[sd])) continue;
          const along = o ? Math.abs(gx[sd]) : Math.abs(gy[sd]), perp = o ? Math.abs(gy[sd]) : Math.abs(gx[sd]);
          const bias = 1 + 0.5 * (along - perp) / (along + perp + 0.15);
          const score = (sum / cnt) * Math.sqrt(Math.min(l, maxL * 0.5)) * bias * (0.8 + 0.4 * R());
          if (!best || score > best.score) best = { o, c, a, b, l, score };
        }
        if (!best) continue;
        const tail = Math.min(over * 0.5, best.l * 0.3) * p.tail;
        add(best.o, best.c, best.a - tail * R(), best.b + tail * R(), 1, true);
      }
    }

    // 3) Uzatma: çizim bittikten sonra çizgi uçları dışarı uzar; ayar değişse de çizimin kendisi yerinde kalır
    if (p.extend > 0 && p.extendShare > 0) extend();
    function extend() { // extendTo: 'dis' önü sayfa kenarına kadar açık uçlar | 'kontur' ilk konturda durur | 'her' durmaz
      const E = rng(p.seed * 31 + 5), pad = Math.max(0, Math.round(p.pen * s * 0.8)), air = Math.max(pad, Math.round(p.extendGap * s));
      const ink = [new Uint8Array(n), new Uint8Array(n)], edge = new Uint8Array(n);
      for (const ch of chains) for (const i of ch.pts) edge[i] = 1;
      const mark = (o, c, a, b, r) => { const C = o ? w : h; for (let d = Math.max(0, c - r); d <= Math.min(C - 1, c + r); d++) for (let t = a; t <= b; t++) ink[o][o ? t * w + d : d * w + t] = 1; };
      for (const k of strokes) mark(k.o, k.c, k.a, k.b, pad);
      strokes.forEach((k, idx) => {
        const u = E(), ja = E(), jb = E(); // her çizgi için hep aynı sayıda zar: kaydırıcı oynarken çizgiler zıplamaz
        if (u >= p.extendShare || (idx >= contourCount && !p.extendShade)) return;
        const { o, c } = k, A = o ? h : w, at = (t) => (o ? t * w + c : c * w + t);
        const go = (t0, dir, j) => { // aynı doğrultuda mürekkebe gelince durur: üst üste çizip kağıdı yıpratmaz
          const l = Math.round(p.extend * s * (1 - p.extendVary * j)), skip = (p.extendTo === 'dis' ? 1.5 : 0.9) * s; let t = t0;
          if (p.extendTo === 'dis') for (let v = t0 + dir * Math.ceil(skip); v >= 0 && v < A; v += dir) if (edge[at(v)]) return t0;
          for (let q = 1; q <= l; q++) {
            const v = t0 + dir * q;
            if (v < 0 || v >= A || ink[o][at(v)]) break;
            if (p.extendTo === 'kontur' && q > skip && edge[at(v)]) break;
            t = v;
          }
          if (t !== t0) mark(o, c, Math.min(t, t0 + dir), Math.max(t, t0 + dir), air);
          return t;
        };
        k.a = go(k.a, -1, ja); k.b = go(k.b, 1, jb);
      });
    }

    // 4) mm'ye çevir
    const ink = strokes.map((k) => { const c = (k.c + 0.5) / s, a = (k.a + 0.5) / s, b = (k.b + 0.5) / s; return k.o ? [c, a, c, b] : [a, c, b, c]; });
    const lines = route(p.limit ? ink.slice(0, p.limit) : ink, p.join);
    return { lines, stats: stats(lines, p), strokes: strokes.length, contourStrokes: contourCount };
  }

  /* Kalem yolu: en yakın uç sıralaması + yakın uçları dik köşeli bağlantıyla birleştirme.
   * Eskizdeki "⊂" dönüşleri buradan doğar; kalem kaldırma sayısı ciddi düşer. */
  function route(segs, join) {
    const N = segs.length; if (!N) return [];
    const cell = 4, grid = new Map(), used = new Uint8Array(N);
    const key = (x, y) => Math.floor(x / cell) * 100003 + Math.floor(y / cell);
    const put = (x, y, i) => { const k = key(x, y); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i); };
    let maxX = 0, maxY = 0;
    segs.forEach((g, i) => { put(g[0], g[1], i * 2); put(g[2], g[3], i * 2 + 1); maxX = Math.max(maxX, g[0], g[2]); maxY = Math.max(maxY, g[1], g[3]); });
    const maxRing = Math.ceil(Math.max(maxX, maxY) / cell) + 1;
    const find = (x, y) => {
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell); let best = -1, bd = Infinity;
      for (let ring = 0; ring <= maxRing; ring++) {
        if (best >= 0 && bd <= (ring - 1) * cell) break;
        for (let ix = gx - ring; ix <= gx + ring; ix++) for (let iy = gy - ring; iy <= gy + ring; iy++) {
          if (Math.max(Math.abs(ix - gx), Math.abs(iy - gy)) !== ring) continue;
          const k = ix * 100003 + iy, arr = grid.get(k); if (!arr) continue;
          for (let q = arr.length - 1; q >= 0; q--) {
            const id = arr[q]; if (used[id >> 1]) { arr[q] = arr[arr.length - 1]; arr.pop(); continue; }
            const g = segs[id >> 1], px = id & 1 ? g[2] : g[0], py = id & 1 ? g[3] : g[1], d = Math.hypot(px - x, py - y);
            if (d < bd) { bd = d; best = id; }
          }
          if (!arr.length) grid.delete(k);
        }
      }
      return [best, bd];
    };
    const out = []; let cur = null, x = 0, y = 0;
    for (let k = 0; k < N; k++) {
      const [id, d] = find(x, y); if (id < 0) break;
      used[id >> 1] = 1;
      const g = segs[id >> 1], S = id & 1 ? [g[2], g[3]] : [g[0], g[1]], E = id & 1 ? [g[0], g[1]] : [g[2], g[3]];
      if (cur && join > 0 && d <= join) {
        const l = cur[cur.length - 1], prev = cur[cur.length - 2];
        if (l[0] !== S[0] && l[1] !== S[1]) cur.push(prev && prev[1] === l[1] ? [S[0], l[1]] : [l[0], S[1]]);
        if (l[0] !== S[0] || l[1] !== S[1]) cur.push(S);
        cur.push(E);
      } else out.push(cur = [S, E]);
      x = E[0]; y = E[1];
    }
    return out.map(tidy).filter((l) => l.length > 1);
  }
  // Üst üste binen/aynı doğrultudaki ardışık noktaları sadeleştir
  function tidy(l) {
    const o = [l[0]];
    for (let i = 1; i < l.length; i++) {
      const c = l[i], b = o[o.length - 1], a = o[o.length - 2];
      if (c[0] === b[0] && c[1] === b[1]) continue;
      if (a && ((a[0] === b[0] && b[0] === c[0] && (b[1] - a[1]) * (c[1] - b[1]) > 0) || (a[1] === b[1] && b[1] === c[1] && (b[0] - a[0]) * (c[0] - b[0]) > 0))) o[o.length - 1] = c;
      else o.push(c);
    }
    return o;
  }
  function stats(lines, p) {
    let down = 0, up = 0, x = 0, y = 0;
    for (const l of lines) {
      up += Math.hypot(l[0][0] - x, l[0][1] - y);
      for (let i = 1; i < l.length; i++) down += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
      [x, y] = l[l.length - 1];
    }
    return { paths: lines.length, down, up, seconds: down / p.speed + up / p.travel + lines.length * p.lift };
  }

  const DEFAULTS = {
    areaW: 180, areaH: 267, seed: 7,
    vignette: 0, brightness: 0, contrast: 0.15, local: 0.45, invert: false,
    smooth: 0.55, edges: 0.55, minContour: 4, contour: 0.6, step: 3.2, overshoot: 4, cross: 0.35,
    tone: 0.8, empty: 0.28, hatch: 1.0, maxLine: 38, minLine: 1.6, tail: 0.6,
    extend: 0, extendTo: 'dis', extendShare: 0.6, extendVary: 0.6, extendGap: 1.2, extendShade: false,
    pen: 0.5, maxStrokes: 9000, join: 1.6, speed: 60, travel: 250, lift: 0.6,
  };
  const PRESETS = {
    eskiz: { contour: 0.7, edges: 0.5, smooth: 0.7, step: 3.8, overshoot: 9, cross: 0.6, tone: 0.95, empty: 0.42, hatch: 1.15, maxLine: 24, local: 0.35, minContour: 9, maxStrokes: 5000 },
    portre: {},
    yogun: { contour: 0.4, edges: 0.6, step: 2.4, overshoot: 2.5, cross: 0.12, tone: 1, empty: 0.12, hatch: 0.8, maxLine: 55, smooth: 0.45, maxStrokes: 16000, local: 0.6 },
    iskele: { contour: 0.3, edges: 0.4, step: 3.6, overshoot: 14, cross: 0.4, tone: 0.95, empty: 0.28, hatch: 1.2, maxLine: 110, minLine: 2.5, tail: 1.1, smooth: 0.8, minContour: 12, maxStrokes: 5000 },
    az: { contour: 0.35, edges: 0.5, step: 3, overshoot: 2, cross: 0.05, tone: 0.6, empty: 0.5, hatch: 1.4, maxLine: 30, smooth: 0.8, minContour: 7, maxStrokes: 2500 },
  };
  root.Ortho = { draw, route, stats, rng, DEFAULTS, PRESETS };
  if (typeof module !== 'undefined') module.exports = root.Ortho;
})(typeof self !== 'undefined' ? self : globalThis);
