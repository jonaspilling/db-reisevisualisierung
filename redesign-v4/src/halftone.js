// Punktraster-Renderer (wie ein Halbtondruck): Die Szene wird in einen kleinen Graustufen-Puffer gemalt
// (eine Zelle pro Punkt), dann wird jede Zelle als schwarzer Punkt ausgegeben, dessen Größe der Dunkelheit
// entspricht. Das ist günstig (der Puffer ist winzig) und sieht aus wie gedruckt.
const LEVELS = 14;

export class Halftone {
  constructor(canvas, { cell = 6, ink = 0xff111111, paper = 0xffffffff, maxDpr = 2 } = {}) {
    this.maxDpr = maxDpr;
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.buf = document.createElement("canvas");
    this.b = this.buf.getContext("2d", { willReadFrequently: true });
    this.cell = cell;
    this.ink = ink;
    this.paper = paper;
    this.W = this.H = 0;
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
    this.setCell(this.cell, true);
  }
  setCell(c, force = false) {
    if (!force && c === this.cell) return;
    this.cell = c;
    if (!this.W) return;
    const cp = Math.max(2, Math.round(c * this.dpr));
    const CW = this.cv.width;
    this.cp = cp;
    this.bw = Math.floor(this.cv.width / cp);
    this.bh = Math.floor(this.cv.height / cp);
    this.buf.width = this.bw;
    this.buf.height = this.bh;
    // je Stufe die Pixel-Versätze innerhalb einer Zelle, die zum Punkt gehören
    this.masks = [];
    for (let l = 0; l <= LEVELS; l++) {
      const r = Math.sqrt(l / LEVELS) * cp * 0.6;
      const m = [];
      const c0 = (cp - 1) / 2;
      for (let y = 0; y < cp; y++) for (let x = 0; x < cp; x++) if ((x - c0) ** 2 + (y - c0) ** 2 <= r * r) m.push(y * CW + x);
      this.masks.push(Int32Array.from(m));
    }
  }
  // draw(b): malt die Szene in CSS-Pixel-Koordinaten (dunkel = viel Tinte); opts: noise, time, reveal
  render(draw, { noise = 0, time = 0, after } = {}) {
    if (!this.W) return;
    const b = this.b;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.globalAlpha = 1;
    b.fillStyle = "#fff";
    b.fillRect(0, 0, this.bw, this.bh);
    b.setTransform(this.bw / this.W, 0, 0, this.bh / this.H, 0, 0);
    draw(b);
    const data = b.getImageData(0, 0, this.bw, this.bh).data;
    const u = this.u32, CW = this.cv.width, cp = this.cp, masks = this.masks, ink = this.ink;
    u.fill(this.paper);
    const tq = Math.floor(time * 6);
    for (let y = 0; y < this.bh; y++) {
      const row = y * cp * CW;
      for (let x = 0; x < this.bw; x++) {
        let v = 1 - data[(y * this.bw + x) * 4] / 255;
        if (v <= 0.01) continue;
        if (noise) {
          // flimmerndes Rauschen wie bei einem Rasterbild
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
    if (after) {
      this.ctx.save();
      this.ctx.scale(this.dpr, this.dpr);
      after(this.ctx);
      this.ctx.restore();
    }
  }
}
