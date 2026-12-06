// Funkeln im Pixel-Look (nach deiner Referenz): ein kleiner Funke wächst zum Stern mit Strahlen, die Strahlen lösen sich
// in Striche und Punkte auf, ein Ring weitet sich, alles verblasst. Sieben Bilder, fünf Varianten, jeder Funke nimmt
// eine zufällige. Die Funken werden an bestimmten Stellen der Statistik ausgelöst (neben Zahlen, Überschriften,
// Tafelzeilen), nicht als Hintergrund.
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Farbverlauf der sieben Bilder: einfarbig (passt zum Rest der Seite) oder warm wie in der Referenz (weiß, gelb, orange, rot)
const WARM = false;
const MONO_ALPHA = [1, 1, 1, 0.95, 0.85, 0.65, 0.45];
const WARM_COLORS = ["#fff", "#fff", "#fff3a0", "#ffd23f", "#ff9f2e", "#f0561c", "#d12a1c"];
const FRAME_MS = 105;

// Bausteine je Bild: c = Mittelpunkt, ax = Strahlen nach oben/unten/links/rechts von a bis b, dg = diagonale Strahlen,
// dm = Raute mit Radius r, rg = Kreis mit Radius r; die 1 am Ende macht daraus Striche bzw. Punkte (jedes zweite Pixel)
const VARIANTS = [
  [[["c"], ["ax", 1, 1]], [["c"], ["ax", 1, 2]], [["c"], ["ax", 1, 3], ["dg", 1, 1]], [["c"], ["ax", 2, 4], ["dg", 2, 2]], [["ax", 4, 7, 1], ["dg", 3, 3]], [["ax", 6, 8, 1], ["dg", 4, 4]], [["ax", 8, 9, 1], ["dg", 5, 5, 1]]],
  [[["dg", 0, 1]], [["c"], ["dg", 1, 2]], [["c"], ["dg", 1, 2], ["ax", 2, 3]], [["dg", 2, 3, 1], ["ax", 2, 4, 1]], [["ax", 3, 5, 1], ["dm", 4]], [["ax", 5, 6, 1], ["dm", 5]], [["ax", 6, 7, 1], ["dm", 6, 1]]],
  [[["dm", 1]], [["c"], ["dm", 2]], [["c"], ["ax", 1, 5], ["dm", 2]], [["ax", 2, 6], ["dm", 3]], [["ax", 3, 6, 1], ["dm", 4]], [["ax", 5, 7, 1], ["dm", 5]], [["ax", 7, 8, 1], ["dm", 6, 1]]],
  [[["c"], ["ax", 1, 1]], [["c"], ["ax", 1, 2], ["dg", 1, 1]], [["c"], ["ax", 1, 3], ["dg", 1, 3]], [["ax", 2, 4, 1], ["dg", 2, 4, 1]], [["ax", 3, 6, 1], ["dg", 3, 5, 1]], [["ax", 5, 8, 1], ["dg", 4, 6, 1]], [["ax", 7, 9, 1], ["dg", 5, 7, 1]]],
  [[["dm", 1]], [["c"], ["dm", 2]], [["c"], ["dm", 2], ["ax", 3, 4, 1]], [["ax", 2, 5], ["rg", 3]], [["ax", 3, 6, 1], ["rg", 4]], [["ax", 5, 7, 1], ["rg", 5]], [["ax", 7, 8, 1], ["rg", 5, 1]]],
];

// Pixel (Versatz zum Mittelpunkt) eines Bildes, einmal berechnet und gemerkt
const cache = new Map();
function pixels(v, f) {
  const key = v * 10 + f;
  if (cache.has(key)) return cache.get(key);
  const out = [], seen = new Set(), add = (x, y) => { const k = x + "," + y; if (!seen.has(k)) { seen.add(k); out.push([x, y]); } };
  for (const [op, a, b, dash] of VARIANTS[v][f]) {
    if (op === "c") add(0, 0);
    else if (op === "ax") for (let k = a; k <= b; k++) { if (dash && (k - a) % 2) continue; add(k, 0); add(-k, 0); add(0, k); add(0, -k); }
    else if (op === "dg") for (let k = a; k <= b; k++) { if (dash && (k - a) % 2) continue; add(k, k); add(-k, k); add(k, -k); add(-k, -k); }
    else if (op === "dm") for (let x = -a; x <= a; x++) { const y = a - Math.abs(x); if (b && (x + a) % 2) continue; add(x, y); add(x, -y); }
    else if (op === "rg") for (let x = -a - 1; x <= a + 1; x++) for (let y = -a - 1; y <= a + 1; y++) if (Math.round(Math.hypot(x, y)) === a && !(b && (x + y) % 2) && (Math.abs(x) + Math.abs(y) >= a)) add(x, y);
  }
  cache.set(key, out);
  return out;
}

export { pixels, VARIANTS };
export function createBursts() {
  const cv = document.createElement("canvas");
  cv.className = "burst-layer";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d");
  let W = 0, H = 0, dpr = 1, raf = 0;
  const live = [];
  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
  };
  size();
  addEventListener("resize", size);

  function frame(now) {
    raf = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (let i = live.length - 1; i >= 0; i--) {
      const s = live[i], f = Math.floor((now - s.t0) / FRAME_MS);
      if (f >= 7) { live.splice(i, 1); continue; }
      if (f < 0) continue;
      const cx = Math.round(s.x / s.u) * s.u, cy = Math.round(s.y / s.u) * s.u;
      ctx.fillStyle = WARM ? WARM_COLORS[f] : `rgba(${s.ink},${MONO_ALPHA[f]})`;
      for (const [x, y] of pixels(s.v, f)) ctx.fillRect(cx + x * s.u - s.u / 2, cy + y * s.u - s.u / 2, s.u, s.u);
    }
    if (live.length) raf = requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, W, H);
  }

  // Ein Funke (Größe über die Pixelgröße) mit kleinen Begleitern in der Nähe
  function burst(x, y, { size = 1, ink = "17,17,17", sats = 2 } = {}) {
    if (reduced) return;
    const now = performance.now(), u = Math.max(2, Math.round(4 * size));
    let v = Math.floor(Math.random() * VARIANTS.length);
    live.push({ x, y, u, ink, v, t0: now });
    for (let i = 0; i < sats; i++) {
      const a = Math.random() * 6.28, d = (7 + Math.random() * 5) * u;
      v = (v + 1 + Math.floor(Math.random() * 3)) % VARIANTS.length;
      live.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8, u: Math.max(2, Math.round(u * (0.5 + Math.random() * 0.25))), ink, v, t0: now + 90 + Math.random() * 450 });
    }
    if (!raf) raf = requestAnimationFrame(frame);
  }

  // Funke neben einem Element: corner "r" rechts mittig, "l" links, "tr" rechts oben, "tl" links oben
  function at(el, { corner = "r", dx = 0, dy = 0, ...opts } = {}) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) return;
    const px = corner.includes("l") ? r.left - 22 : r.right + 22, py = corner.startsWith("t") ? r.top + 6 : r.top + r.height * 0.4;
    burst(px + dx, py + dy, opts);
  }
  return { burst, at };
}
