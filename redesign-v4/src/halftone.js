// Punktraster-Renderer (wie ein Halbtondruck).
// 1. Die Szene wird in eine kleine Graustufen-Szene gemalt (2 Proben pro Rasterzelle). Das passiert nur, wenn sich
//    etwas ändert (Schlüssel); steht das Bild, wird die fertige Szene wiederverwendet.
// 2. Jedes Bild wird die Szene leicht verschoben in den Zellpuffer gezogen (Glitzern ohne Neuzeichnen) und jede
//    Zelle als schwarzer Punkt ausgegeben, dessen Größe der Dunkelheit entspricht.
// Scharfe Linien und Schrift kommen auf eine zweite Leinwand darüber (volle Auflösung).
const clampI = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);
const LEVELS = 14, M = 4; // Stufen der Punktgröße, Rand der Szene in Szenenpixeln (für das Verschieben)

export class Halftone {
  constructor(canvas, overlay, { cell = 6, ink = 0xff111111, paper = 0xffffffff, maxDpr = 1.5 } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.ov = overlay || null;
    this.octx = overlay ? overlay.getContext("2d") : null;
    this.scene = document.createElement("canvas");
    this.s = this.scene.getContext("2d");
    this.buf = document.createElement("canvas");
    this.b = this.buf.getContext("2d", { willReadFrequently: true });
    this.cell = cell;
    this.ink = ink;
    this.paper = paper;
    this.maxDpr = maxDpr;
    this.W = this.H = 0;
    this.lastKey = null;
  }
  resize(w, h) {
    const dpr = Math.min(devicePixelRatio || 1, this.maxDpr);
    this.W = w; this.H = h; this.dpr = dpr;
    this.cv.width = Math.round(w * dpr);
    this.cv.height = Math.round(h * dpr);
    this.cv.style.width = w + "px";
    this.cv.style.height = h + "px";
    this.img = this.ctx.createImageData(this.cv.width, this.cv.height);
    this.u32 = new Uint32Array(this.img.data.buffer);
    if (this.ov) {
      this.odpr = Math.min(devicePixelRatio || 1, 2);
      this.ov.width = Math.round(w * this.odpr);
      this.ov.height = Math.round(h * this.odpr);
      this.ov.style.width = w + "px";
      this.ov.style.height = h + "px";
    }
    this.setCell(this.cell, true);
  }
  setCell(c, force = false) {
    if (!force && c === this.cell) return;
    this.cell = c;
    this.lastKey = null;
    if (!this.W) return;
    const cp = Math.max(2, Math.round(c * this.dpr));
    const CW = this.cv.width;
    this.cp = cp;
    this.bw = Math.floor(this.cv.width / cp);
    this.bh = Math.floor(this.cv.height / cp);
    this.buf.width = this.bw;
    this.buf.height = this.bh;
    this.scene.width = this.bw * 2 + 2 * M;
    this.scene.height = this.bh * 2 + 2 * M;
    this.masks = [];
    for (let l = 0; l <= LEVELS; l++) {
      const r = Math.sqrt(l / LEVELS) * cp * 0.6, m = [], c0 = (cp - 1) / 2;
      for (let y = 0; y < cp; y++) for (let x = 0; x < cp; x++) if ((x - c0) ** 2 + (y - c0) ** 2 <= r * r) m.push(y * CW + x);
      this.masks.push(Int32Array.from(m));
    }
  }
  // draw(ctx): Szene in CSS-Pixeln (dunkel = Tinte); key: ändert er sich, wird neu gezeichnet;
  // shift: Verschiebung in Zellen (Glitzern); after(ctx): scharfe Ebene darüber
  // lens: { x, y, r, k } in CSS-Pixeln: um den Mauszeiger werden die Punkte vergrößert (Lupe) und dunkler
  // holes: Rechtecke [x0, y0, x1, y1] in CSS-Pixeln, in denen keine Punkte gesetzt werden (hinter Schrift)
  render(draw, key, { noise = 0, time = 0, shift = [0, 0], lens = null, holes = null } = {}, after) {
    if (!this.W) return;
    if (key !== this.lastKey) {
      const s = this.s;
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.globalAlpha = 1;
      s.fillStyle = "#fff";
      s.fillRect(0, 0, this.scene.width, this.scene.height);
      s.setTransform((this.bw * 2) / this.W, 0, 0, (this.bh * 2) / this.H, M, M);
      draw(s);
      this.lastKey = key;
    }
    const b = this.b;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.imageSmoothingEnabled = true;
    b.fillStyle = "#fff";
    b.fillRect(0, 0, this.bw, this.bh);
    b.drawImage(this.scene, M + shift[0] * 2, M + shift[1] * 2, this.bw * 2, this.bh * 2, 0, 0, this.bw, this.bh);
    const data = b.getImageData(0, 0, this.bw, this.bh).data;
    const u = this.u32, CW = this.cv.width, cp = this.cp, masks = this.masks, ink = this.ink;
    u.fill(this.paper);
    const tq = Math.floor(time * 6);
    // Lupe in Zellkoordinaten
    const cx = this.bw / this.W, cy = this.bh / this.H;
    const lx = lens ? lens.x * cx : 0, ly = lens ? lens.y * cy : 0, lr = lens ? lens.r * cx : 0, lk = lens ? lens.k : 0;
    const hc = holes && holes.length ? holes.map(([a, b2, c, d]) => [Math.floor(a * cx), Math.floor(b2 * cy), Math.ceil(c * cx), Math.ceil(d * cy)]) : null;
    for (let y = 0; y < this.bh; y++) {
      const row = y * cp * CW;
      let hx = null;
      if (hc) for (const h of hc) if (y >= h[1] && y < h[3]) (hx || (hx = [])).push(h[0], h[2]);
      for (let x = 0; x < this.bw; x++) {
        if (hx) { let skip = false; for (let q = 0; q < hx.length; q += 2) if (x >= hx[q] && x < hx[q + 1]) { skip = true; break; } if (skip) continue; }
        let v;
        const dx = x - lx, dy = y - ly, d2 = dx * dx + dy * dy;
        if (lk > 0.01 && d2 < lr * lr) {
          // innen näher am Zeiger abtasten (vergrößert), nach außen weich auslaufen; dazu etwas mehr Tinte
          const f = (1 - Math.sqrt(d2) / lr) ** 2, s = 1 - 0.55 * lk * f;
          const sxp = Math.round(lx + dx * s), syp = Math.round(ly + dy * s);
          v = 1 - data[(clampI(syp, this.bh) * this.bw + clampI(sxp, this.bw)) * 4] / 255;
          v = v * (1 + 1.4 * lk * f);
        } else v = 1 - data[(y * this.bw + x) * 4] / 255;
        if (v <= 0.01) continue;
        if (noise) {
          let h = (x * 374761393 + y * 668265263 + tq * 2147483647) | 0;
          h = Math.imul(h ^ (h >>> 13), 1274126177);
          v += (((h ^ (h >>> 16)) & 1023) / 1023 - 0.5) * noise;
        }
        let l = Math.round(v * LEVELS);
        if (l <= 0) continue;
        if (l > LEVELS) l = LEVELS;
        const base = row + x * cp, m = masks[l];
        for (let k = 0; k < m.length; k++) u[base + m[k]] = ink;
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
    if (after && this.octx) {
      const o = this.octx;
      o.setTransform(this.odpr, 0, 0, this.odpr, 0, 0);
      o.clearRect(0, 0, this.W, this.H);
      after(o);
    }
  }
}
