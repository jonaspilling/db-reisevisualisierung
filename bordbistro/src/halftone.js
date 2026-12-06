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
    // im Arbeitsspeicher (nicht auf der Grafikkarte): wird jedes Bild ausgelesen, ein Rückkopieren von der GPU
    // würde den Prozessor jedes Mal warten lassen
    this.s = this.scene.getContext("2d", { willReadFrequently: true });
    this.buf = document.createElement("canvas");
    this.b = this.buf.getContext("2d", { willReadFrequently: true });
    this.cell = cell;
    this.ink = ink;
    this.paper = paper;
    this.maxDpr = maxDpr;
    this.W = this.H = 0;
    this.lastKey = null;
    // Punktgröße folgt der Fenstergröße (scale) und der gemessenen Rechenzeit (q): so sieht das Raster auf einem
    // Laptop genauso fein aus wie auf einem großen Bildschirm, und nur ein Gerät, das wirklich nicht hinterherkommt,
    // bekommt gröbere Punkte
    this.scale = 1;
    this.q = 1;
    this.perf = { n: 0, sum: 0, cool: 0 };
  }
  resize(w, h) {
    const dpr = Math.min(devicePixelRatio || 1, this.maxDpr);
    this.W = w; this.H = h; this.dpr = dpr;
    this.scale = Math.min(1, Math.max(0.6, Math.min(w / 1920, h / 1080))); // Bezug: PC-Bildschirm 1920 × 1080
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
    this.applyCell();
  }
  setCell(c, force = false) {
    if (!force && c === this.cell) return;
    this.cell = c;
    this.applyCell();
  }
  applyCell() {
    const c = this.cell * this.scale * this.q;
    this.lastKey = null;
    this.lastOKey = null;
    if (!this.W) return;
    // mindestens 3 Bildpunkte je Zelle: bei 2 gibt es nur noch "Punkt ganz oder gar nicht" (Schwarz-Weiß statt Grau)
    const cp = Math.max(3, Math.round(c * this.dpr));
    const CW = this.cv.width;
    this.cp = cp;
    this.bw = Math.floor(this.cv.width / cp);
    this.bh = Math.floor(this.cv.height / cp);
    this.buf.width = this.bw;
    this.buf.height = this.bh;
    this.ss = 0; // Szene wird beim nächsten Bild in passender Größe angelegt
    this.masks = [];
    for (let l = 0; l <= LEVELS; l++) {
      const r = Math.sqrt(l / LEVELS) * cp * 0.6, m = [], c0 = (cp - 1) / 2;
      for (let y = 0; y < cp; y++) for (let x = 0; x < cp; x++) if ((x - c0) ** 2 + (y - c0) ** 2 <= r * r) m.push(y * CW + x);
      this.masks.push(Int32Array.from(m));
    }
  }
  // Rechenzeit je Bild messen: erst im Mittel über 20 ms (das Bild ruckelt dann sichtbar) gröber, höchstens 1,35-fach;
  // unter 10 ms wieder feiner
  adapt(ms) {
    const p = this.perf;
    p.sum += ms;
    if (++p.n < 20) return;
    const avg = p.sum / p.n, now = performance.now();
    p.sum = p.n = 0;
    if (now < p.cool) return;
    if (avg > 20 && this.q < 1.35) { this.q = Math.min(1.35, this.q * 1.1); p.cool = now + 1500; this.applyCell(); console.info(`Raster gröber: Faktor ${this.q.toFixed(2)} (${avg.toFixed(1)} ms je Bild)`); }
    else if (avg < 10 && this.q > 1) { this.q = Math.max(1, this.q / 1.08); p.cool = now + 3000; this.applyCell(); }
  }
  // draw(ctx): Szene in CSS-Pixeln (dunkel = Tinte); key: ändert er sich, wird neu gezeichnet;
  // shift: Verschiebung in Zellen (Glitzern); after(ctx): scharfe Ebene darüber
  // lens: { x, y, r, k } in CSS-Pixeln: um den Mauszeiger werden die Punkte vergrößert (Lupe) und dunkler
  // holes: Maske in Zellauflösung (Uint8Array bw*bh); wo sie gesetzt ist, kommt kein Punkt (hinter Schrift)
  // ss: Proben pro Zelle (2 = fein, 1 = grob/schnell, z. B. während Kamerafahrten)
  render(draw, key, { noise = 0, time = 0, shift = [0, 0], lens = null, holes = null, ss = 2, okey = null } = {}, after) {
    if (!this.W) return;
    const t0 = performance.now();
    if (ss !== this.ss) {
      this.ss = ss;
      this.scene.width = this.bw * ss + 2 * M;
      this.scene.height = this.bh * ss + 2 * M;
      this.lastKey = null;
    }
    if (key !== this.lastKey) {
      const s = this.s;
      s.setTransform(1, 0, 0, 1, 0, 0);
      s.globalAlpha = 1;
      s.fillStyle = "#fff";
      s.fillRect(0, 0, this.scene.width, this.scene.height);
      s.setTransform((this.bw * ss) / this.W, 0, 0, (this.bh * ss) / this.H, M, M);
      draw(s);
      this.lastKey = key;
    }
    const b = this.b;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.imageSmoothingEnabled = true;
    b.fillStyle = "#fff";
    b.fillRect(0, 0, this.bw, this.bh);
    b.drawImage(this.scene, M + shift[0] * ss, M + shift[1] * ss, this.bw * ss, this.bh * ss, 0, 0, this.bw, this.bh);
    const data = b.getImageData(0, 0, this.bw, this.bh).data;
    const u = this.u32, CW = this.cv.width, cp = this.cp, masks = this.masks, ink = this.ink;
    u.fill(this.paper);
    const tq = Math.floor(time * 6);
    // Lupe in Zellkoordinaten
    const cx = this.bw / this.W, cy = this.bh / this.H;
    const lx = lens ? lens.x * cx : 0, ly = lens ? lens.y * cy : 0, lr = lens ? lens.r * cx : 0, lk = lens ? lens.k : 0;
    for (let y = 0; y < this.bh; y++) {
      const row = y * cp * CW;
      for (let x = 0; x < this.bw; x++) {
        if (holes && holes[y * this.bw + x]) continue;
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
        // die hellste Stufe nie zeichnen: auf dem PC ist ihr Punkt bei kleiner Zellgröße ohnehin leer, bei hoher
        // Pixeldichte (Laptop) würde sie als feiner Schleier über fast weißen Flächen sichtbar und mitflimmern
        if (l < 2) continue;
        if (l > LEVELS) l = LEVELS;
        const base = row + x * cp, m = masks[l];
        for (let k = 0; k < m.length; k++) u[base + m[k]] = ink;
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.adapt(performance.now() - t0);
    // obere Ebene nur neu zeichnen, wenn sich dort etwas ändert (okey); ohne okey jedes Bild
    if (after && this.octx && (okey === null || okey !== this.lastOKey)) {
      this.lastOKey = okey;
      const o = this.octx;
      o.setTransform(this.odpr, 0, 0, this.odpr, 0, 0);
      o.clearRect(0, 0, this.W, this.H);
      after(o);
    }
  }
}
