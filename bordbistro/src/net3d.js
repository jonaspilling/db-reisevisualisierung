// Stats, erste Folie: mein Streckennetz als 3D-Relief. Jeder Abschnitt ist eine Wand, ihre Höhe = wie oft ich
// dort gefahren bin. Die Wände wachsen beim Ankommen von West nach Ost hoch, die Ansicht dreht leicht mit der Maus,
// Darüberfahren zeigt die Fahrten auf dem Abschnitt und hebt ihre ganzen Strecken hervor.
import { proj } from "./data.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (k) => 1 - Math.pow(1 - k, 3);
const DEG = Math.PI / 180;
const GRID = 2.2; // km: Punkte auf ein Raster, damit gleiche Gleise verschiedener Fahrten zusammenfallen

export function createNet3D(wrap, { trips, stations, short, showTip, hideTip, onTrip, touch, klick }) {
  const cv = document.createElement("canvas");
  cv.className = "net3d";
  cv.setAttribute("role", "img");
  cv.setAttribute("aria-label", "Mein Streckennetz in 3D: je höher die Wand, desto öfter bin ich dort gefahren");
  wrap.append(cv);
  const ctx = cv.getContext("2d");

  // ---- Abschnitte zählen ----
  const segMap = new Map(), segs = [];
  trips.forEach((t, ti) => {
    let prev = null;
    const P = t.pts, m = P.length;
    for (let k = 0; k < m; k++) {
      const p = P[k];
      const q = [Math.round(p[0] / GRID), Math.round(p[1] / GRID)];
      if (prev && (q[0] !== prev[0] || q[1] !== prev[1])) {
        const ka = prev.join(), kb = q.join(), key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
        let s = segMap.get(key);
        if (!s) { s = { i: segs.length, ax: prev[0] * GRID, ay: prev[1] * GRID, bx: q[0] * GRID, by: q[1] * GRID, trips: [] }; segMap.set(key, s); segs.push(s);
          // Richtung über ein längeres Stück (gegen Zickzack vom Raster), für eine ruhige Schattierung
          const u = P[Math.max(0, k - 12)], v = P[Math.min(m - 1, k + 12)]; s.dx = v[0] - u[0]; s.dy = v[1] - u[1]; }
        if (!s.trips.includes(ti)) s.trips.push(ti);
      }
      prev = q;
    }
  });
  segs.forEach((s) => { s.n = s.trips.length; s.key = s.trips.slice().sort((a, b) => a - b).join(); s.len = Math.hypot(s.bx - s.ax, s.by - s.ay); });
  // Gruppen: Abschnitte mit genau denselben Fahrten (z. B. Köln–Frankfurt), für Hervorheben und Beschriftung
  const groups = new Map();
  segs.forEach((s, i) => { let g = groups.get(s.key); if (!g) groups.set(s.key, (g = { n: s.n, len: 0, idx: [] })); g.len += s.len; g.idx.push(i); });
  const label = [...groups.values()].filter((g) => g.len > 40).sort((a, b) => b.n - a.n || b.len - a.len)[0];
  const maxN = Math.max(...segs.map((s) => s.n));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) { x0 = Math.min(x0, s.ax, s.bx); x1 = Math.max(x1, s.ax, s.bx); y0 = Math.min(y0, s.ay, s.by); y1 = Math.max(y1, s.ay, s.by); }
  const cx0 = (x0 + x1) / 2, cy0 = (y0 + y1) / 2, span = Math.max(x1 - x0, y1 - y0);
  const NH = label.n; // kurze Spitzen (Bahnhofsvorfeld, wo alles zusammenläuft) nicht höher als die meistgefahrene Strecke
  const UNIT = (span * 0.3) / NH; // Höhe je Fahrt (km)
  segs.forEach((s) => { s.delay = ((s.ax + s.bx) / 2 - x0) / (x1 - x0) * 900 + (maxN - s.n) * 40; s.h = Math.min(s.n, NH) * UNIT; });
  // Wände nach Licht schattieren (Licht von links oben)
  const L = [-0.6, 0.8];
  segs.forEach((s) => { const dx = s.dx, dy = s.dy, l = Math.hypot(dx, dy) || 1; s.lam = Math.abs((-dy / l) * L[0] + (dx / l) * L[1]); });
  // Beschriftung an die Mitte der längsten meistgefahrenen Strecke
  const peak = label.idx.map((i) => segs[i]).sort((a, b) => b.len - a.len)[0];
  const pairs = [...new Set(peak.trips.map((ti) => [short(trips[ti].p.start), short(trips[ti].p.ziel)].sort().join(" – ")))];
  const peakTxt = `${peak.n}× ${pairs.length === 1 ? pairs[0] : "GEFAHREN"}`.toUpperCase();

  const big = [...stations.values()].filter((s) => s.terminal && s.visits >= 4);
  let borders = [];
  fetch("data/borders.json").then((r) => (r.ok ? r.json() : [])).then((arr) => {
    borders = arr.map((a) => { const g = []; for (let i = 0; i < a.length; i += 2) g.push(proj([a[i], a[i + 1]])); return g; })
      .filter((g) => g.some(([x, y]) => x > x0 - span * 0.3 && x < x1 + span * 0.3 && y > y0 - span * 0.3 && y < y1 + span * 0.3));
    need();
  }).catch(() => {});

  // ---- Kamera ----
  const YAW = -12, PITCH = 63;
  const cam = { yaw: YAW, pitch: PITCH, ty: YAW, tp: PITCH };
  let W = 0, H = 0, dpr = 1, S = 1, OX = 0, OY = 0;
  const ro = new ResizeObserver(() => {
    const r = wrap.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    need();
  });
  ro.observe(wrap);
  let cy = 1, sy = 0, cp = 1, sp = 0;
  const setCam = () => {
    cy = Math.cos(cam.yaw * DEG); sy = Math.sin(cam.yaw * DEG); cp = Math.cos(cam.pitch * DEG); sp = Math.sin(cam.pitch * DEG);
    // passend einpassen: Ecken des Netzes plus Höhe
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      const rx = (x - cx0) * cy - (y - cy0) * sy, ry = (x - cx0) * sy + (y - cy0) * cy;
      a = Math.min(a, rx); b = Math.max(b, rx); c = Math.min(c, -ry * cp); d = Math.max(d, -ry * cp);
    }
    c -= NH * UNIT * sp;
    S = Math.min((W - 24) / (b - a), (H - 24) / (d - c));
    OX = W / 2 - ((a + b) / 2) * S; OY = H / 2 - ((c + d) / 2) * S;
  };
  // Welt -> Bildschirm (z = Höhe); gibt auch die Tiefe (größer = weiter hinten)
  const P = (x, y, z = 0) => {
    const rx = (x - cx0) * cy - (y - cy0) * sy, ry = (x - cx0) * sy + (y - cy0) * cy;
    return [OX + rx * S, OY + (-ry * cp - z * sp) * S, ry];
  };

  // ---- Zeichnen ----
  let t0 = 0, raf = 0, hover = null, hiSet = null, started = false, hiK = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function need() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(now) {
    raf = 0;
    if (!W) return;
    cam.yaw += (cam.ty - cam.yaw) * 0.08; cam.pitch += (cam.tp - cam.pitch) * 0.08;
    hiK += ((hiSet ? 1 : 0) - hiK) * 0.2;
    setCam();
    const el = started ? (reduced ? 1e9 : now - t0) : 0;
    let busy = Math.abs(cam.ty - cam.yaw) > 0.02 || Math.abs(cam.tp - cam.pitch) > 0.02 || Math.abs(hiK - (hiSet ? 1 : 0)) > 0.01;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // Boden: Landesgrenzen ganz dezent
    ctx.strokeStyle = "rgba(17,17,17,0.13)"; ctx.lineWidth = 0.8; ctx.beginPath();
    for (const g of borders) g.forEach(([x, y], i) => { const p = P(x, y); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
    ctx.stroke();
    // Boden: Grundlinie aller Strecken
    ctx.strokeStyle = "rgba(17,17,17,0.28)"; ctx.lineWidth = 1; ctx.beginPath();
    for (const s of segs) { const a = P(s.ax, s.ay), b = P(s.bx, s.by); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();

    // Wände: hinten zuerst
    const list = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const k = clamp((el - s.delay) / 1100, 0, 1);
      if (k < 1) busy = started;
      if (k <= 0) continue;
      const z = s.h * ease(k);
      const a = P(s.ax, s.ay), b = P(s.bx, s.by), at = P(s.ax, s.ay, z), bt = P(s.bx, s.by, z);
      s.scr = [at[0], at[1], bt[0], bt[1]];
      list.push([s, a, b, at, bt, (a[2] + b[2]) / 2, i]);
    }
    list.sort((p, q) => q[5] - p[5]);
    for (const [s, a, b, at, bt, , i] of list) {
      const on = hiSet && hiSet.has(i);
      const dim = hiSet && !on ? hiK : 0;
      // abgeblendet: Farbe Richtung Weiß statt Transparenz (sonst Streifen an den Nahtstellen)
      const g0 = on ? 70 - 45 * s.lam : 225 - 120 * s.lam, g = Math.round(g0 + (246 - g0) * 0.85 * dim);
      ctx.fillStyle = ctx.strokeStyle = `rgb(${g},${g},${g})`; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(bt[0], bt[1]); ctx.lineTo(at[0], at[1]); ctx.closePath(); ctx.fill(); ctx.stroke();
      const e = Math.round(17 + (225 - 17) * 0.85 * dim); ctx.strokeStyle = `rgb(${e},${e},${e})`; ctx.lineWidth = on ? 2.2 : 1.4;
      ctx.beginPath(); ctx.moveTo(at[0], at[1]); ctx.lineTo(bt[0], bt[1]); ctx.stroke();
    }

    // Bahnhöfe und Namen
    ctx.font = "500 11px 'IBM Plex Mono', ui-monospace, monospace";
    ctx.textBaseline = "middle";
    for (const st of big) {
      const p = P(st.w[0], st.w[1]);
      ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(p[0], p[1], 3.2 + Math.sqrt(st.visits) * 0.9, 0, Math.PI * 2); ctx.fill();
      const txt = short(st.key).toUpperCase();
      const right = p[0] < W - 90;
      ctx.textAlign = right ? "left" : "right";
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.strokeText(txt, p[0] + (right ? 9 : -9), p[1] + 1);
      ctx.fillStyle = "#111"; ctx.fillText(txt, p[0] + (right ? 9 : -9), p[1] + 1);
    }
    // höchste Wand beschriften
    if (peak.scr && !hiSet) {
      const mx = (peak.scr[0] + peak.scr[2]) / 2, my = (peak.scr[1] + peak.scr[3]) / 2;
      const k = clamp((el - peak.delay - 900) / 500, 0, 1);
      if (k > 0) {
        ctx.globalAlpha = k;
        ctx.strokeStyle = "#111"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(mx, my - 4); ctx.lineTo(mx, my - 26); ctx.stroke();
        ctx.textAlign = "center"; ctx.font = "500 12px 'IBM Plex Mono', ui-monospace, monospace";
        const txt = peakTxt, w = ctx.measureText(txt).width + 14;
        ctx.fillStyle = "#111"; ctx.fillRect(mx - w / 2, my - 44, w, 20);
        ctx.fillStyle = "#fff"; ctx.fillText(txt, mx, my - 33);
        ctx.globalAlpha = 1;
      }
    }
    if (busy) need();
  }

  // ---- Zeiger ----
  const pickSeg = (X, Y) => {
    let best = null, bd = touch ? 22 : 12;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (!s.scr) continue;
      const [ax, ay, bx, by] = s.scr, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
      const k = clamp(((X - ax) * dx + (Y - ay) * dy) / l2, 0, 1);
      const d = Math.hypot(ax + dx * k - X, ay + dy * k - Y);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  const routeOf = (ti) => `${short(trips[ti].p.start)} ↔ ${short(trips[ti].p.ziel)}`;
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect(), X = e.clientX - r.left, Y = e.clientY - r.top;
    if (e.pointerType === "mouse") { cam.ty = YAW + (X / W - 0.5) * 30; cam.tp = PITCH - (Y / H - 0.5) * 12; }
    const i = pickSeg(X, Y);
    if (i !== hover) {
      hover = i;
      hiSet = i === null ? null : new Set(groups.get(segs[i].key).idx);
    }
    if (i === null) { hideTip(); cv.style.cursor = ""; }
    else {
      const s = segs[i], routes = [...new Set(s.trips.map(routeOf))];
      showTip(e, `<b>${s.n}× auf diesem Abschnitt</b><span>${routes.slice(0, 4).join("<br>")}${routes.length > 4 ? `<br>+ ${routes.length - 4} weitere` : ""}<br>${klick}: mitfahren</span>`);
      cv.style.cursor = "pointer";
    }
    need();
  });
  cv.addEventListener("pointerleave", () => { hover = null; hiSet = null; cam.ty = YAW; cam.tp = PITCH; hideTip(); need(); });
  cv.addEventListener("click", () => { if (hover !== null) onTrip(trips[segs[hover].trips[0]].no); });

  return {
    start() { if (!started) { started = true; t0 = performance.now(); } need(); },
    peakN: maxN,
  };
}
