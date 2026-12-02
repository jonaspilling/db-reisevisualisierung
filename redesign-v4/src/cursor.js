// Pixel um den Mauszeiger, auf der ganzen Seite: kleine eckige Pixel auf einem 4-px-Raster schwirren um den
// Zeiger, mehr bei schneller Bewegung, ruhig flackernd beim Stehen. Die Ebene liegt über allem und arbeitet mit
// "difference": auf Weiß erscheinen die Pixel schwarz, auf Schwarz weiß.
export function cursorPixels() {
  if (matchMedia("(pointer: coarse)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = document.createElement("canvas");
  cv.className = "px-layer";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d");
  const G = 4; // Rastergröße in CSS-Pixeln
  let W = 0, H = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
  };
  resize();
  addEventListener("resize", resize);

  const m = { x: -999, y: -999, px: -999, py: -999, last: 0, in: false };
  const parts = [];
  let raf = 0;
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    m.x = e.clientX; m.y = e.clientY; m.last = performance.now(); m.in = true;
    if (!raf) raf = requestAnimationFrame(frame);
  }, { passive: true });
  document.addEventListener("pointerleave", () => (m.in = false));
  addEventListener("blur", () => (m.in = false));

  // nur vereinzelte, winzige Pixel auf festen Rasterplätzen nahe am Zeiger, die kurz aufblitzen
  function spawn(n, spread) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 6 + Math.random() ** 1.3 * spread;
      parts.push({
        x: Math.round((m.x + Math.cos(a) * r) / G) * G, y: Math.round((m.y + Math.sin(a) * r) / G) * G,
        t0: performance.now(), life: 140 + Math.random() * 260,
      });
    }
  }
  let acc = 0;
  function frame(now) {
    raf = 0;
    const speed = Math.hypot(m.x - m.px, m.y - m.py);
    m.px = m.x; m.py = m.y;
    const idle = now - m.last;
    // im Stand etwa ein Pixel alle paar Bilder, in Bewegung ein paar mehr
    if (m.in && idle < 2500) { acc += idle < 120 ? 0.35 + Math.min(1.6, speed / 18) : 0.18; while (acc >= 1) { spawn(1, 30); acc -= 1; } }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], k = (now - p.t0) / p.life;
      if (k >= 1) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = k < 0.6 ? 0.85 : 0.4;
      ctx.fillRect(p.x, p.y, 2, 2);
    }
    ctx.globalAlpha = 1;
    if (parts.length > 40) parts.splice(0, parts.length - 40);
    if (parts.length || (m.in && idle < 2500)) raf = requestAnimationFrame(frame);
    else ctx.clearRect(0, 0, W, H);
  }
}

// Text kurz in Block-Pixel zerfallen lassen und wieder zusammensetzen (Logo, Überschriften)
const GLYPHS = "█▓▒░▚▞▖▗▘▝";
export function scramble(el, dur = 520) {
  if (!el || el.dataset.scr === "1" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const nodes = [];
  const walk = (n) => n.childNodes.forEach((c) => (c.nodeType === 3 ? c.textContent.trim() && nodes.push([c, c.textContent]) : walk(c)));
  walk(el);
  if (!nodes.length) return;
  el.dataset.scr = "1";
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    for (const [node, txt] of nodes) {
      let out = "";
      for (let i = 0; i < txt.length; i++) {
        const ch = txt[i];
        // von links nach rechts wieder lesbar, davor zufällige Blockzeichen
        out += ch === " " || i / txt.length < k * 1.25 - 0.25 + Math.random() * 0.1 ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
      node.textContent = out;
    }
    if (k < 1) requestAnimationFrame(step);
    else { for (const [node, txt] of nodes) node.textContent = txt; el.dataset.scr = ""; }
  };
  requestAnimationFrame(step);
}

// Feines Rauschen über der ganzen Seite, wie beim Laden der Karte: vereinzelte kleine Pixel auf dem 4-px-Raster,
// die langsam kommen und gehen. "difference": auf Weiß schwarz, auf Schwarz weiß.
export function grain({ density = 0.0035, fps = 10 } = {}) {
  const cv = document.createElement("canvas");
  cv.className = "grain-layer";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);
  const ctx = cv.getContext("2d");
  const G = 4;
  let W = 0, H = 0, dpr = 1, parts = [];
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const spawn = (now, n) => {
    for (let i = 0; i < n; i++) parts.push({ x: ((Math.random() * W) / G | 0) * G, y: ((Math.random() * H) / G | 0) * G, t0: now - Math.random() * 1200, life: 700 + Math.random() * 1600, a: 0.35 + Math.random() * 0.45 });
  };
  const target = () => Math.round((W / G) * (H / G) * density);
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    parts = [];
    spawn(performance.now(), target());
    draw(performance.now());
  };
  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    let dead = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], k = (now - p.t0) / p.life;
      if (k >= 1 && !still) { parts.splice(i, 1); dead++; continue; }
      ctx.globalAlpha = p.a * (still ? 1 : Math.sin(Math.PI * Math.max(0, k)) > 0.25 ? 1 : 0.45);
      ctx.fillRect(p.x, p.y, 2, 2);
    }
    ctx.globalAlpha = 1;
    if (dead) spawn(now, dead);
  }
  addEventListener("resize", resize);
  resize();
  if (still) return;
  let last = 0;
  const loop = (now) => {
    if (!document.hidden && now - last > 1000 / fps) { last = now; draw(now); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
