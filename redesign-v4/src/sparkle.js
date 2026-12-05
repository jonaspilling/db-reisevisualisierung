// Glitzer im Halbton-Look: ein Punktraster, in dem vierzackige Sterne auftauchen, funkeln und langsam aufsteigen.
// Die Größe jedes Punktes folgt der Helligkeit des Sterns an dieser Stelle (wie beim Druckraster). Um den Mauszeiger
// schwellen die Punkte an. Läuft nur, solange der Abschnitt im Bild ist, und steht still bei "weniger Bewegung".
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const instances = new Set();
let raf = 0, last = 0;
const mouse = { x: -9999, y: -9999 };
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") { mouse.x = e.clientX; mouse.y = e.clientY; } }, { passive: true });

function loop(now) {
  raf = 0;
  if (!instances.size) return;
  if (now - last > 32) { last = now; for (const s of instances) s.frame(now); }
  raf = requestAnimationFrame(loop);
}

export function attachSparkle(section, { ink = "17,17,17", cell = 9, stars = 16 } = {}) {
  const cv = document.createElement("canvas");
  cv.className = "sparkle";
  cv.setAttribute("aria-hidden", "true");
  section.classList.add("has-sparkle");
  section.prepend(cv);
  const ctx = cv.getContext("2d");
  let W = 0, H = 0, cols = 0, rows = 0, dpr = 1, field = new Float32Array(0);
  // Sterne: Lage 0..1, Größe, Phase und Tempo des Funkelns, Aufstiegsgeschwindigkeit
  const S = Array.from({ length: stars }, () => ({ x: Math.random(), y: Math.random(), size: 0.6 + Math.random() * 1.3, ph: Math.random() * 6.28, sp: 0.5 + Math.random() * 1.1, rise: 0.004 + Math.random() * 0.012 }));
  function size() {
    const r = section.getBoundingClientRect();
    W = Math.max(1, section.clientWidth || r.width); H = Math.max(1, section.clientHeight || r.height);
    dpr = Math.min(devicePixelRatio || 1, 1.5);
    cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(H * dpr);
    cv.style.height = H + "px";
    W = innerWidth;
    cols = Math.ceil(W / cell); rows = Math.ceil(H / cell);
    field = new Float32Array(cols * rows);
  }
  function frame(now) {
    const t = now / 1000, r = cv.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    field.fill(0);
    for (const s of S) {
      const tw = 0.5 + 0.5 * Math.sin(t * s.sp + s.ph), cy = ((s.y - (t * s.rise) % 1 + 1) % 1);
      const L = s.size * (4.2 + 4.2 * tw), cx = s.x * cols, cyy = cy * rows;
      const x0 = Math.max(0, Math.floor(cx - L)), x1 = Math.min(cols - 1, Math.ceil(cx + L)), y0 = Math.max(0, Math.floor(cyy - L)), y1 = Math.min(rows - 1, Math.ceil(cyy + L));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const a = Math.abs(x - cx) / L, b = Math.abs(y - cyy) / L, v = 1 - (Math.sqrt(a) + Math.sqrt(b));
        if (v > 0) field[y * cols + x] += Math.pow(v, 1.15) * (0.35 + 0.65 * tw);
      }
    }
    // Lupe um den Mauszeiger: Punkte schwellen an
    const mx = (mouse.x - r.left) / cell, my = (mouse.y - r.top) / cell, mr = 11;
    if (mx > -mr && mx < cols + mr && my > -mr && my < rows + mr) {
      for (let y = Math.max(0, Math.floor(my - mr)); y <= Math.min(rows - 1, Math.ceil(my + mr)); y++) for (let x = Math.max(0, Math.floor(mx - mr)); x <= Math.min(cols - 1, Math.ceil(mx + mr)); x++) {
        const d = Math.hypot(x - mx, y - my) / mr;
        if (d < 1) field[y * cols + x] += 0.55 * (1 - d) * (1 - d);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const maxR = cell * 0.5;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const f = Math.min(1, field[y * cols + x]);
      // Grundraster ganz fein, Sterne und Lupe darüber
      const rad = 0.7 + f * (maxR - 0.7);
      ctx.fillStyle = `rgba(${ink},${f > 0.02 ? 0.9 : 0.1})`;
      ctx.beginPath(); ctx.arc(x * cell + cell / 2, y * cell + cell / 2, rad, 0, 6.2832); ctx.fill();
    }
  }
  const inst = { frame };
  size();
  new ResizeObserver(() => { size(); frame(performance.now()); }).observe(section);
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (e.isIntersecting && !reduced) { instances.add(inst); if (!raf) raf = requestAnimationFrame(loop); }
      else instances.delete(inst);
      if (e.isIntersecting) frame(performance.now());
    }
  }, { threshold: 0 });
  io.observe(section);
  return inst;
}
