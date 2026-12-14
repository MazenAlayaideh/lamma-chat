/* Lamma - the rotating Earth on the login page.
   A big globe whose top edge curves across the frame like a horizon, with Gießen and
   Amman in view. It fades out at the bottom and the left. The photo is NASA's
   Blue Marble (public domain), drawn pixel by pixel with an orthographic projection. */
'use strict';

const EARTH = (() => {
  const VIEW = { W: 334, H: 220, R: 370, CX: 40.4, CY: 375.7, LAT0: -2, HOME: -4 };
  const CITIES = [
    { id: 'giessen', lat: 50.5841, lon: 8.6784, side: -1, zone: 'Europe/Berlin' },
    { id: 'amman', lat: 31.9539, lon: 35.9106, side: 1, zone: 'Asia/Amman' },
  ];
  const RAD = Math.PI / 180;

  // A full turn every 48 s that slows right down while Gießen and Amman face us.
  function spinLon(ms) {
    const s = (ms / 48000) % 1;
    const turn = s - (0.96 / (2 * Math.PI)) * Math.sin(2 * Math.PI * s);
    return VIEW.HOME - 360 * turn;
  }

  function project(c, lon0) {
    const p = c.lat * RAD, l = c.lon * RAD, p0 = VIEW.LAT0 * RAD, l0 = lon0 * RAD;
    const x = Math.cos(p) * Math.sin(l - l0);
    const y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l - l0);
    const z = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l - l0);
    return { x: VIEW.CX + VIEW.R * x, y: VIEW.CY - VIEW.R * y, z };
  }

  function fadeAt(x, y) {
    const fb = y > 0.72 * VIEW.H ? Math.max(0, 1 - (y - 0.72 * VIEW.H) / (0.28 * VIEW.H)) : 1;
    const fl = x < 0.1 * VIEW.W ? Math.max(0, x / (0.1 * VIEW.W)) : 1;
    return fb * fl;
  }

  class EarthView {
    constructor(canvas, img) {
      this.canvas = canvas;
      this.img = img;
      this.d = Math.min(2, window.devicePixelRatio || 1);
      this.w = canvas.width = Math.round(VIEW.W * this.d);
      this.h = canvas.height = Math.round(VIEW.H * this.d);
      this.ctx = canvas.getContext('2d');
      try {
        const tc = document.createElement('canvas');
        tc.width = img.naturalWidth;
        tc.height = img.naturalHeight;
        const tctx = tc.getContext('2d');
        tctx.drawImage(img, 0, 0);
        this.tex = tctx.getImageData(0, 0, tc.width, tc.height).data;
        this.tw = tc.width;
        this.th = tc.height;
        this.prepare();
        this.mode = 'pixels';
      } catch (e) {
        this.mode = 'strips'; // the photo can't be read pixel by pixel: draw it in strips instead
      }
    }

    // Work out, once, which spot of the globe every pixel shows
    prepare() {
      const { w, h, d, tw, th } = this;
      const R = VIEW.R * d, CX = VIEW.CX * d, CY = VIEW.CY * d;
      const p0 = VIEW.LAT0 * RAD, sp0 = Math.sin(p0), cp0 = Math.cos(p0);
      const L = [-0.55, 0.55, 0.63], ln = Math.hypot(...L);
      const idx = [], row = [], dl = [], shade = [], rim = [], alpha = [];
      this.frame = this.ctx.createImageData(w, h);
      const px = this.frame.data;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const nx = (x + 0.5 - CX) / R, ny = (CY - y - 0.5) / R, rho = Math.hypot(nx, ny);
          const fade = fadeAt(x / d, y / d);
          const i = y * w + x;
          if (rho > 1) { // thin blue atmosphere just outside the edge
            const g = (rho - 1) / 0.035;
            if (g < 1) {
              px[i * 4] = 150; px[i * 4 + 1] = 192; px[i * 4 + 2] = 236;
              px[i * 4 + 3] = 150 * (1 - g) * (1 - g) * fade;
            }
            continue;
          }
          const c = Math.asin(rho), sc = Math.sin(c), cc = Math.cos(c);
          const lat = rho === 0 ? p0 : Math.asin(cc * sp0 + (ny * sc * cp0) / rho);
          const dlon = Math.atan2(nx * sc, rho * cp0 * cc - ny * sp0 * sc);
          const nz = Math.sqrt(Math.max(0, 1 - rho * rho));
          const diff = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / ln);
          const edge = Math.min(1, (1 - rho) * R + 0.5);
          idx.push(i);
          row.push(Math.min(th - 1, Math.floor(((90 - lat / RAD) / 180) * th)) * tw);
          dl.push((dlon / RAD / 360) * tw);
          shade.push(0.5 + 0.62 * diff);
          rim.push(Math.max(0, (rho - 0.86) / 0.14) * 0.42);
          alpha.push(255 * fade * edge);
        }
      }
      this.idx = Int32Array.from(idx);
      this.row = Int32Array.from(row);
      this.dl = Float32Array.from(dl);
      this.shade = Float32Array.from(shade);
      this.rim = Float32Array.from(rim);
      this.alpha = Uint8ClampedArray.from(alpha);
    }

    draw(ms, lon0, overlay) {
      if (this.mode === 'pixels') this.drawPixels(lon0);
      else this.drawStrips(lon0);
      this.ctx.setTransform(this.d, 0, 0, this.d, 0, 0);
      drawOverlay(this.ctx, ms, lon0, overlay);
    }

    drawPixels(lon0) {
      const { tex, tw, idx, row, dl, shade, rim, alpha } = this;
      const out = this.frame.data, off = ((lon0 + 180) / 360) * tw;
      for (let k = 0; k < idx.length; k++) {
        let u = (dl[k] + off) % tw;
        if (u < 0) u += tw;
        const t = (row[k] + (u | 0)) * 4, o = idx[k] * 4, s = shade[k], m = rim[k];
        out[o] = tex[t] * s * (1 - m) + 165 * m;
        out[o + 1] = tex[t + 1] * s * (1 - m) + 200 * m;
        out[o + 2] = tex[t + 2] * s * (1 - m) + 240 * m;
        out[o + 3] = alpha[k];
      }
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.putImageData(this.frame, 0, 0);
    }

    drawStrips(lon0) {
      const { ctx, img, d } = this, tw = img.naturalWidth, th = img.naturalHeight;
      const { W, H, R, CX, CY } = VIEW;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, W, H);
      for (let y = 0; y < H; y++) {
        const ny = (CY - y - 0.5) / R;
        if (Math.abs(ny) >= 1) continue;
        const cl = Math.sqrt(1 - ny * ny), lat = Math.asin(ny), hw = cl * R;
        const x0 = Math.max(0, CX - hw), x1 = Math.min(W, CX + hw);
        if (x1 <= x0) continue;
        const v = Math.min(th - 1, Math.floor(((90 - lat / RAD) / 180) * th));
        const seg = 10, step = (x1 - x0) / seg;
        for (let k = 0; k < seg; k++) {
          const xa = x0 + k * step, xb = xa + step;
          const la = Math.asin(Math.max(-1, Math.min(1, (xa - CX) / R / cl))) / RAD + lon0;
          const lb = Math.asin(Math.max(-1, Math.min(1, (xb - CX) / R / cl))) / RAD + lon0;
          const ua = ((((la + 180) % 360) + 360) % 360) / 360 * tw, ub = ua + ((lb - la) / 360) * tw;
          if (ub > tw) continue;
          ctx.drawImage(img, ua, v, Math.max(0.5, ub - ua), 1, xa, y, step + 0.6, 1.2);
        }
      }
      const g = ctx.createRadialGradient(CX - R * 0.3, CY - R * 0.4, R * 0.2, CX, CY, R);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.85, 'rgba(10,25,50,0.12)');
      g.addColorStop(1, 'rgba(150,192,236,0.45)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(CX, CY, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      const fb = ctx.createLinearGradient(0, 0.72 * H, 0, H);
      fb.addColorStop(0, 'rgba(0,0,0,0)');
      fb.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = fb;
      ctx.fillRect(0, 0.72 * H, W, 0.28 * H);
      const fl = ctx.createLinearGradient(0, 0, 0.1 * W, 0);
      fl.addColorStop(0, 'rgba(0,0,0,1)');
      fl.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fl;
      ctx.fillRect(0, 0, 0.1 * W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // Flight path, the travelling message, pulsing cities, names and local times
  function drawOverlay(ctx, ms, lon0, o) {
    const pos = CITIES.map((c) => project(c, lon0));
    const inView = (p) => p.z > 0.05 && p.x > -20 && p.x < VIEW.W + 20 && p.y < VIEW.H;
    if (inView(pos[0]) && inView(pos[1])) {
      const [a, b] = pos;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      if (ny > 0) { nx = -nx; ny = -ny; }
      const c = { x: mx + nx * len * 0.35, y: my + ny * len * 0.35 };
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (o.moving) {
        const cyc = (ms / 2800) % 2, s = cyc < 1 ? cyc : 2 - cyc;
        const e = s < 0.5 ? 2 * s * s : 1 - Math.pow(-2 * s + 2, 2) / 2;
        const px = (1 - e) * (1 - e) * a.x + 2 * (1 - e) * e * c.x + e * e * b.x;
        const py = (1 - e) * (1 - e) * a.y + 2 * (1 - e) * e * c.y + e * e * b.y;
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath(); ctx.arc(px, py, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = o.colors.accent;
        ctx.beginPath(); ctx.arc(px, py, 3.4, 0, Math.PI * 2); ctx.fill();
      }
    }
    CITIES.forEach((c, i) => {
      const p = pos[i];
      if (!inView(p)) return;
      if (o.moving) {
        const ph = (ms / 2400 + i * 0.5) % 1;
        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = 0.8 * (1 - ph);
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(p.x, p.y, 5 + ph * 12, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = i === 0 ? '#22262D' : '#9A3B4A';
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.4, 0, Math.PI * 2); ctx.fill();
      const lab = o.labels[c.id], tx = p.x + c.side * 12;
      ctx.direction = 'ltr'; // labels sit to the left of Gießen and the right of Amman in every language
      ctx.textAlign = c.side < 0 ? 'right' : 'left';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = o.colors.halo;
      ctx.font = "600 13px 'Readex Pro', sans-serif";
      ctx.strokeText(lab.name, tx, p.y - 2);
      ctx.fillStyle = o.colors.ink;
      ctx.fillText(lab.name, tx, p.y - 2);
      ctx.font = "400 12px 'Readex Pro', sans-serif";
      ctx.strokeText(lab.time, tx, p.y + 13);
      ctx.fillStyle = o.colors.muted;
      ctx.fillText(lab.time, tx, p.y + 13);
    });
  }

  // Start the animation in a canvas. Returns a function to refresh labels (after a language change).
  function start(canvas, src) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let view = null, labels = null, colors = null, last = 0;
    const refresh = () => {
      const css = getComputedStyle(document.documentElement);
      const dark = Theme.isDark;
      colors = {
        ink: css.getPropertyValue('--ink').trim() || '#22262D',
        muted: dark ? '#C9CBD0' : '#3F4248',
        halo: dark ? 'rgba(23,24,27,0.85)' : 'rgba(248,247,243,0.92)',
        accent: '#9A3B4A',
      };
      const now = new Date();
      labels = {
        giessen: { name: I18N.city('Gießen'), time: I18N.time(now, 'Europe/Berlin') },
        amman: { name: I18N.city('Amman'), time: I18N.time(now, 'Asia/Amman') },
      };
      if (reduce && view) view.draw(0, spinLon(0), { moving: false, labels, colors });
    };
    const img = new Image();
    img.onload = () => {
      view = new EarthView(canvas, img);
      refresh();
      if (reduce) return;
      const loop = (now) => {
        if (now - last > 30) { // about 30 frames a second is plenty for a slow turn
          last = now;
          view.draw(now, spinLon(now), { moving: true, labels, colors });
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    };
    img.src = src;
    refresh();
    setInterval(refresh, 30000); // keep the clocks right
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', refresh);
    if (document.fonts) document.fonts.ready.then(refresh);
    return refresh;
  }

  return { start };
})();
