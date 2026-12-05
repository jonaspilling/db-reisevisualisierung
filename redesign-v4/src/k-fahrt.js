// Konzept G "Zugfahrt" (Lo-Fi): Blick schräg von oben hinter den Zug, er fährt eine echte Strecke mit Kurven,
// Terrain und Gebäuden und hält an jedem Bahnhof; jeder Halt zeigt eine andere Zahl.
import { init, nf, hm, short, dateLabel, summary } from "./k-common.js";

const data = await init(4);
const { trips, stations } = data;
const S = summary(data);
const app = document.getElementById("app");
app.innerHTML = `<div class="fh" id="fh"><canvas id="cv"></canvas>
  <div class="fh-hud"><select id="sel" aria-label="Fahrt wählen"></select><span class="read" id="read"></span></div>
  <span class="fh-lo">Lo-Fi-Prototyp</span>
  <div class="fh-card hide" id="card"></div><div class="fh-prog" id="prog"></div></div>`;
const cv = document.getElementById("cv"), ctx = cv.getContext("2d"), card = document.getElementById("card"), prog = document.getElementById("prog"), read = document.getElementById("read"), sel = document.getElementById("sel");
sel.innerHTML = trips.map((t) => `<option value="${t.no}">${dateLabel(t)} · ${t.label} · ${nf(t.km)} km</option>`).join("");

// ---------- Strecke vorbereiten ----------
const STEP = 0.3;
function resample(pts) {
  const out = [[pts[0][0], pts[0][1]]]; let cx = pts[0][0], cy = pts[0][1], need = STEP;
  for (let i = 1; i < pts.length; i++) {
    const bx = pts[i][0], by = pts[i][1]; let d = Math.hypot(bx - cx, by - cy);
    while (d >= need) { const k = need / d; cx += (bx - cx) * k; cy += (by - cy) * k; out.push([cx, cy]); d -= need; need = STEP; }
    need -= d; cx = bx; cy = by;
  }
  return out;
}
function smooth(a, passes = 3, r = 3) {
  for (let p = 0; p < passes; p++) {
    const b = a.map((q) => q.slice());
    for (let i = 1; i < a.length - 1; i++) { let x = 0, z = 0, n = 0; for (let k = -r; k <= r; k++) { const j = Math.min(a.length - 1, Math.max(0, i + k)); x += a[j][0]; z += a[j][1]; n++; } b[i] = [x / n, z / n]; }
    a = b;
  }
  return a;
}

const hash = (a, b) => { let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let T, P, stops, total, cells, G, grid;
const CELL = 0.4;

function load(no) {
  T = trips[no];
  P = smooth(resample(T.pts));
  total = (P.length - 1) * STEP;
  grid = new Map();
  P.forEach((p, i) => { const k = Math.floor(p[0] / 2) * 8192 + Math.floor(p[1] / 2); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  // Halte: je Bahnhof der nächste Punkt der Strecke, nur vorwärts
  let from = 0;
  stops = T.p.halte.map((name, j, arr) => {
    const st = stations.get(name), w = st.w;
    let bi = from, bd = Infinity;
    const hi = j === arr.length - 1 ? P.length - 1 : P.length - 1;
    for (let i = from; i <= hi; i++) { const d = (P[i][0] - w[0]) ** 2 + (P[i][1] - w[1]) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (j === 0) bi = 0;
    if (j === arr.length - 1) bi = P.length - 1;
    from = Math.min(P.length - 1, bi + 4);
    const s = bi * STEP, q = P[bi];
    return { name, short: short(st.name), s, x: q[0], z: q[1], visits: st.visits, key: name };
  });
  for (let j = 1; j < stops.length; j++) if (stops[j].s <= stops[j - 1].s) stops[j].s = stops[j - 1].s + STEP * 3;
  cells = new Map();
}

function trackDist(x, z) {
  const gx = Math.floor(x / 2), gz = Math.floor(z / 2); let best = 1e9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const arr = grid.get((gx + a) * 8192 + gz + b); if (arr) for (const i of arr) { const d = (P[i][0] - x) ** 2 + (P[i][1] - z) ** 2; if (d < best) best = d; } }
  return Math.sqrt(best);
}
function cellInfo(ix, iz) {
  const key = (ix + 8192) * 16384 + iz + 8192;
  let c = cells.get(key); if (c) return c;
  const px = (ix + 0.15 + hash(ix, iz) * 0.7) * CELL, pz = (iz + 0.15 + hash(iz, ix + 7) * 0.7) * CELL, r = hash(ix * 3 + 1, iz * 5 + 2), r2 = hash(ix + 91, iz - 17);
  const d = trackDist(px, pz);
  let sd = 1e9; for (const s of stops) sd = Math.min(sd, Math.hypot(s.x - px, s.z - pz));
  const n = vnoise(px * 0.13, pz * 0.13) * 0.7 + vnoise(px * 0.45, pz * 0.45) * 0.3;
  const y0 = Math.max(0, n - 0.42) * 2.6 * sstep(0.8, 2.2, d) * (sd < 3 ? sstep(1.5, 3, sd) : 1);
  const forest = vnoise(px * 0.3 + 40, pz * 0.3) > 0.56;
  c = { px, pz, y0, kind: 0, w: 0, l: 0, h: 0, d };
  if (d >= 0.5) {
    if (sd < 1.6) { if (r < 0.62) { c.kind = 2; c.w = 0.1 + r2 * 0.16; c.l = 0.1 + hash(ix, iz + 3) * 0.16; c.h = 0.07 + r2 * r2 * 0.26; } else if (r < 0.7) c.kind = 1; }
    else if (sd < 4) { if (r < 0.42) { c.kind = 2; c.w = 0.08 + r2 * 0.1; c.l = 0.08 + hash(ix, iz + 3) * 0.1; c.h = 0.04 + r2 * 0.1; } else if (r < 0.6) c.kind = 1; }
    else if (forest) { if (r < 0.75) c.kind = 1; }
    else if (r < 0.025) { c.kind = 2; c.w = 0.04; c.l = 0.05; c.h = 0.04; }
    else if (r < 0.06) c.kind = 1;
  }
  cells.set(key, c);
  return c;
}

// ---------- Strecke als Funktion der gefahrenen Länge ----------
function pos(s) {
  if (s <= 0) { const a = P[0], b = P[1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [a[0] + ((a[0] - b[0]) / d) * -s, a[1] + ((a[1] - b[1]) / d) * -s]; }
  const f = s / STEP, i = Math.floor(f);
  if (i >= P.length - 1) { const a = P[P.length - 2], b = P[P.length - 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = s - total; return [b[0] + ((b[0] - a[0]) / d) * e, b[1] + ((b[1] - a[1]) / d) * e]; }
  const k = f - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * k, P[i][1] + (P[i + 1][1] - P[i][1]) * k];
}
const heading = (s) => { const a = pos(s - 0.15), b = pos(s + 0.15), dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1; return [dx / d, dz / d]; };

// ---------- Kamera und Zeichnen ----------
let W = 0, H = 0, dpr = 1, F = 1, cam = null;
function resize() { const r = cv.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 1.5); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; F = Math.max(W, H * 1.2) * 0.95; }
addEventListener("resize", resize); resize();

let C = [0, 1, 0], Fw = [0, 0, 1], R = [1, 0, 0], U = [0, 1, 0];
function setCam(cp, tp) {
  let f = [tp[0] - cp[0], tp[1] - cp[1], tp[2] - cp[2]]; const l = Math.hypot(...f); f = f.map((v) => v / l);
  const rl = Math.hypot(f[2], f[0]) || 1;
  const r = [f[2] / rl, 0, -f[0] / rl];
  const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  C = cp; Fw = f; R = r; U = u;
}
function proj(x, y, z) {
  const vx = x - C[0], vy = y - C[1], vz = z - C[2], zc = vx * Fw[0] + vy * Fw[1] + vz * Fw[2];
  if (zc < 0.25) return null;
  return [W / 2 + (F * (vx * R[0] + vy * R[1] + vz * R[2])) / zc, H * 0.5 - (F * (vx * U[0] + vy * U[1] + vz * U[2])) / zc, zc];
}

// Quader mit Ausrichtung f (Länge) und r (Breite); Seitenflächen nur wenn sie zur Kamera zeigen
function box(cx, y0, cz, hw, hl, h, fx, fz, fill, stroke, band, topFill) {
  const rx = fz, rz = -fx, bot = [], top = [];
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = cx + rx * a * hw + fx * b * hl, z = cz + rz * a * hw + fz * b * hl, p = proj(x, y0, z), q = proj(x, y0 + h, z);
    if (!p || !q) return; bot.push(p); top.push(q);
  }
  ctx.lineWidth = 1; ctx.strokeStyle = stroke; ctx.fillStyle = fill;
  const normals = [[-fx, -fz], [rx, rz], [fx, fz], [-rx, -rz]];
  for (let k = 0; k < 4; k++) {
    const a = k, b = (k + 1) % 4, n = normals[k], mx = cx + n[0] * (k % 2 ? hw : hl), mz = cz + n[1] * (k % 2 ? hw : hl);
    if ((mx - C[0]) * n[0] + (mz - C[2]) * n[1] >= 0) continue;
    ctx.beginPath(); ctx.moveTo(bot[a][0], bot[a][1]); ctx.lineTo(bot[b][0], bot[b][1]); ctx.lineTo(top[b][0], top[b][1]); ctx.lineTo(top[a][0], top[a][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (band) {
      const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const A = lerp(bot[a], top[a], band[0]), B = lerp(bot[b], top[b], band[0]), Cc = lerp(bot[b], top[b], band[1]), D = lerp(bot[a], top[a], band[1]);
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(Cc[0], Cc[1]); ctx.lineTo(D[0], D[1]); ctx.closePath(); ctx.fill(); ctx.fillStyle = fill;
    }
  }
  ctx.fillStyle = topFill || fill; ctx.beginPath(); ctx.moveTo(top[0][0], top[0][1]); for (let k = 1; k < 4; k++) ctx.lineTo(top[k][0], top[k][1]); ctx.closePath(); ctx.fill(); ctx.stroke();
}

const RMAX = 17;
let items = [];
function drawScene(s) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
  // Horizont: feine Linie
  const hor = proj(C[0] + Fw[0] * 100, 0, C[2] + Fw[2] * 100);
  // Zellen sammeln
  items.length = 0;
  const hf = Math.hypot(Fw[0], Fw[2]) || 1, fx = Fw[0] / hf, fz = Fw[2] / hf, mx = C[0] + fx * RMAX * 0.45, mz = C[2] + fz * RMAX * 0.45, rad = RMAX * 0.62;
  const i0 = Math.floor((mx - rad) / CELL), i1 = Math.floor((mx + rad) / CELL), j0 = Math.floor((mz - rad) / CELL), j1 = Math.floor((mz + rad) / CELL);
  for (let ix = i0; ix <= i1; ix++) for (let iz = j0; iz <= j1; iz++) {
    const c = cellInfo(ix, iz);
    if (c.d < 0.3) continue;
    const zc = (c.px - C[0]) * Fw[0] + (c.y0 - C[1]) * Fw[1] + (c.pz - C[2]) * Fw[2];
    if (zc < 0.3 || zc > RMAX) continue;
    items.push({ z: zc, c });
  }
  // Bahnhöfe und Zugwagen als eigene Teile
  const tp = []; // Gleis-Stücke
  const a0 = Math.max(0, Math.floor((s - 5) / STEP)), a1 = Math.min(P.length - 2, Math.ceil((s + 22) / STEP));
  for (let i = a0; i <= a1; i++) {
    const m = P[i], zc = (m[0] - C[0]) * Fw[0] + (0 - C[1]) * Fw[1] + (m[1] - C[2]) * Fw[2];
    if (zc > 0.3 && zc < RMAX + 4) tp.push(i);
  }
  const extra = [];
  for (const st of stops) {
    const h = heading(st.s), zc = (st.x - C[0]) * Fw[0] + (st.z - C[2]) * Fw[2];
    if (zc < -2 || zc > RMAX + 6) continue;
    const rx = h[1], rz = -h[0];
    extra.push({ z: zc + 0.4, t: "plat", x: st.x + rx * 0.16, zz: st.z + rz * 0.16, h });
    extra.push({ z: zc + 0.2, t: "hall", x: st.x + rx * 0.75, zz: st.z + rz * 0.75, h });
  }
  const CAR = 0.125, NC = 8;
  for (let k = 0; k < NC; k++) {
    const cs = s - 0.07 - k * CAR, p = pos(cs), h = heading(cs), zc = (p[0] - C[0]) * Fw[0] + (p[1] - C[2]) * Fw[2];
    extra.push({ z: zc, t: "car", x: p[0], zz: p[1], h, k });
  }
  const all = items.concat(extra);
  all.sort((a, b) => b.z - a.z);

  // Gleis zuerst (liegt am Boden)
  ctx.lineCap = "round";
  for (const rail of [-1, 1]) {
    ctx.beginPath(); let pen = false;
    for (let i = a0; i <= a1 + 1; i++) {
      const m = P[Math.min(i, P.length - 1)], n = P[Math.min(i + 1, P.length - 1)], dx = n[0] - m[0], dz = n[1] - m[1], d = Math.hypot(dx, dz) || 1;
      const p = proj(m[0] + (dz / d) * 0.035 * rail, 0, m[1] - (dx / d) * 0.035 * rail);
      if (p) { if (!pen) { ctx.moveTo(p[0], p[1]); pen = true; } else ctx.lineTo(p[0], p[1]); }
    }
    ctx.lineWidth = 1.6; ctx.strokeStyle = "#111"; ctx.stroke();
  }
  ctx.lineWidth = 1; ctx.strokeStyle = "rgba(17,17,17,.55)";
  ctx.beginPath();
  for (let i = a0; i <= a1; i += 1) {
    const m = P[i], n = P[Math.min(i + 1, P.length - 1)], dx = n[0] - m[0], dz = n[1] - m[1], d = Math.hypot(dx, dz) || 1, nx = dz / d, nz = -dx / d;
    const p = proj(m[0] + nx * 0.06, 0, m[1] + nz * 0.06), q = proj(m[0] - nx * 0.06, 0, m[1] - nz * 0.06);
    if (p && q) { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  }
  ctx.stroke();

  for (const it of all) {
    const zc = it.z, fade = Math.max(0, 1 - Math.max(0, zc - 4) / (RMAX - 4));
    if (it.c) {
      const c = it.c;
      const base = proj(c.px, 0, c.pz);
      if (!base) continue;
      if (c.y0 > 0.05) { const top = proj(c.px, c.y0, c.pz); if (top) { ctx.strokeStyle = `rgba(17,17,17,${0.1 * fade})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]); ctx.stroke(); } }
      const p = proj(c.px, c.y0, c.pz); if (!p) continue;
      if (c.kind === 0) { const r = Math.max(0.8, Math.min(3.2, (0.014 * F) / zc)); ctx.fillStyle = `rgba(17,17,17,${0.1 + 0.5 * fade})`; ctx.fillRect(p[0] - r / 2, p[1] - r / 2, r, r); }
      else if (c.kind === 1) { const hh = proj(c.px, c.y0 + 0.13, c.pz), w = (0.035 * F) / zc; if (hh) { ctx.fillStyle = "#fff"; ctx.strokeStyle = `rgba(17,17,17,${0.35 + 0.65 * fade})`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hh[0], hh[1]); ctx.lineTo(p[0] + w, p[1]); ctx.lineTo(p[0] - w, p[1]); ctx.closePath(); ctx.fill(); ctx.stroke(); } }
      else { ctx.globalAlpha = 0.25 + 0.75 * fade; box(c.px, c.y0, c.pz, c.w / 2, c.l / 2, c.h, 0, 1, "#fff", "#111"); ctx.globalAlpha = 1; }
    } else if (it.t === "car") {
      box(it.x, 0.004, it.zz, 0.026, CAR / 2 - 0.012, it.k === 0 ? 0.05 : 0.045, it.h[0], it.h[1], "#111", "#111", [0.45, 0.78], it.k === 0 ? "#999" : "#e4e4e4");
    } else if (it.t === "plat") {
      box(it.x, 0, it.zz, 0.06, 0.85, 0.018, it.h[0], it.h[1], "#fff", "#111");
    } else if (it.t === "hall") {
      ctx.globalAlpha = 0.25 + 0.75 * fade;
      box(it.x, 0, it.zz, 0.22, 0.6, 0.2, it.h[0], it.h[1], "#fff", "#111");
      ctx.globalAlpha = 1;
    }
  }
  return hor;
}

// Namensschilder der Bahnhöfe (immer lesbar)
function labels(nextIdx) {
  ctx.textBaseline = "middle"; ctx.textAlign = "center";
  stops.forEach((st, j) => {
    const base = proj(st.x, 0, st.z), top = proj(st.x, 1.1, st.z);
    if (!base || !top || base[2] > 24) return;
    const next = j === nextIdx, a = Math.max(0.25, 1 - base[2] / 26);
    ctx.globalAlpha = next ? 1 : a;
    ctx.strokeStyle = "#111"; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `${next ? 600 : 500} ${next ? 13 : 12}px "IBM Plex Mono", monospace`;
    const w = ctx.measureText(st.short).width + 16;
    ctx.fillStyle = next ? "#111" : "#fff"; ctx.fillRect(top[0] - w / 2, top[1] - 12, w, 22); ctx.strokeRect(top[0] - w / 2, top[1] - 12, w, 22);
    ctx.fillStyle = next ? "#fff" : "#111"; ctx.fillText(st.short, top[0], top[1] - 1);
    ctx.globalAlpha = 1;
  });
}

// ---------- Fakten je Halt ----------
const COUNTRY = { "Liège-Guillemins": "Belgien", "Bruxelles-Nord": "Belgien", "Bruxelles-Midi": "Belgien", "Lille Europe": "Frankreich", "Kufstein": "Österreich", "Wörgl Hbf": "Österreich", "Jenbach": "Österreich", "Innsbruck Hbf": "Österreich" };
const country = (name) => COUNTRY[name] || "Deutschland";
const clock = (min) => { const d = new Date(T.t0 + min * 60000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const TYPES = ["km", "time", "visits", "co2", "etappe", "rest", "vergleich"];
function fact(j) {
  const st = stops[j], n = stops.length, frac = Math.min(1, st.s / total), kmDone = frac * T.km, min = frac * T.minutes, k = `Halt ${j + 1} von ${n}`;
  if (j === 0) return { k: `Abfahrt · ${st.short}`, big: `${nf(T.km)}<small>km</small>`, tx: `${T.p.datum}, ${T.p.abfahrt} Uhr. So weit ist es bis ${short(T.to.name)}, ${hm(T.minutes)} Fahrzeit.${T.story ? ` ${T.story.line}.` : ""}` };
  if (j === n - 1) return { k: `Angekommen · ${st.short}`, big: `${hm(T.minutes)}`, tx: `${nf(T.km)} Kilometer, ${n - 1} Halte, ${nf(T.co2)} kg CO₂ gespart gegenüber dem Auto.${T.story ? ` ${T.story.line}.` : ""}`, end: 1 };
  const prev = stops[j - 1];
  if (country(st.key) !== country(prev.key)) return { k: `${k} · ${st.short}`, big: country(st.key), tx: `Neues Land auf dieser Reise, ${nf(kmDone)} km nach der Abfahrt. Bisher: ${country(prev.key)}.` };
  switch (TYPES[(j - 1) % TYPES.length]) {
    case "km": return { k: `${k} · ${st.short}`, big: `${nf(kmDone)}<small>km</small>`, tx: `schon gefahren, das sind ${nf(frac * 100)} % der Strecke.` };
    case "time": return { k: `${k} · ${st.short}`, big: `${clock(min)}<small>Uhr</small>`, tx: `Geschätzte Uhrzeit hier. Seit der Abfahrt vergingen ${hm(min)}.` };
    case "visits": { const rank = S.topSt.findIndex((s) => s.key === st.key) + 1; return { k: `${k} · ${st.short}`, big: `${st.visits}<small>×</small>`, tx: `So oft habe ich 2026 hier gehalten. Platz ${rank} von ${stations.size} Bahnhöfen.` }; }
    case "co2": return { k: `${k} · ${st.short}`, big: `${nf(kmDone * 0.138)}<small>kg</small>`, tx: `CO₂ bisher gespart gegenüber dem Auto auf dieser Fahrt.` };
    case "etappe": { const seg = ((st.s - prev.s) / total) * T.km, m = ((st.s - prev.s) / total) * T.minutes; return { k: `${k} · ${st.short}`, big: `${nf(seg)}<small>km</small>`, tx: `seit ${prev.short}, rund ${nf(m)} Minuten. Das sind etwa ${nf(seg / (m / 60))} km/h.` }; }
    case "rest": return { k: `${k} · ${st.short}`, big: `${nf(T.km - kmDone)}<small>km</small>`, tx: `noch bis ${short(T.to.name)}. Ankunft planmäßig um ${T.p.ankunft} Uhr.` };
    default: { const x = kmDone / 876; return { k: `${k} · ${st.short}`, big: x >= 1 ? `${nf(x, 1)}<small>×</small>` : `${nf(x * 100)}<small>%</small>`, tx: `von Sylt bis zur Zugspitze, einmal quer durch Deutschland, wenn ich nur die Strecke bis hierher rechne.` }; }
  }
}

// ---------- Ablauf ----------
let st = { j: 0, moving: false, s: 0, u: 0, dur: 8, from: 0, to: 0 };
let auto = false, smC = null, smT = null;
function showCard(j) {
  const f = fact(j), n = stops.length;
  card.innerHTML = `<div class="k">${f.k}</div><div class="big">${f.big}</div><p class="tx">${f.tx}</p><div class="row">${f.end ? `<button class="pill dark" id="again">Nochmal fahren</button>` : `<button class="pill dark" id="go">${j === 0 ? "Losfahren" : "Weiterfahren"} ▸</button><span class="hint">Leertaste oder →</span>`}</div>`;
  card.classList.remove("hide");
  const g = document.getElementById("go"), a = document.getElementById("again");
  if (g) g.onclick = depart; if (a) a.onclick = () => start(T.no);
}
function depart() {
  if (st.moving || st.j >= stops.length - 1) return;
  st.from = stops[st.j].s; st.to = stops[st.j + 1].s; st.u = 0; st.dur = Math.min(11, Math.max(5, (st.to - st.from) / 9)); st.moving = true;
  card.classList.add("hide");
}
function arrive() { st.moving = false; st.j++; st.s = stops[st.j].s; showCard(st.j); if (auto && st.j < stops.length - 1) setTimeout(() => { if (!st.moving) depart(); }, 4500); }
function buildProg() {
  prog.innerHTML = `<div class="line"></div><div class="done" id="done"></div>` + stops.map((s, j) => `<button data-j="${j}" title="${s.short}" style="left:${(s.s / total) * 100}%"></button>`).join("");
  prog.querySelectorAll("button").forEach((b) => (b.onclick = () => { const j = +b.dataset.j; st.moving = false; st.j = j; st.s = stops[j].s; showCard(j); }));
}
function start(no) {
  load(no); sel.value = no; st = { j: 0, moving: false, s: 0, u: 0, dur: 8, from: 0, to: 0 }; smC = smT = null;
  buildProg(); showCard(0);
}
sel.onchange = () => start(+sel.value);
addEventListener("keydown", (e) => { if (e.target === sel) return; if (e.key === " " || e.key === "ArrowRight") { e.preventDefault(); if (!st.moving) { if (st.j >= stops.length - 1) start(T.no); else depart(); } } });

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (st.moving) {
    st.u = Math.min(1, st.u + dt / st.dur);
    const u = st.u, e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    st.s = st.from + (st.to - st.from) * e;
    if (st.u >= 1) arrive();
  }
  const s = st.s, cp = pos(s - 3.3), tp = pos(s + 1.0), wantC = [cp[0], 1.35, cp[1]], wantT = [tp[0], 0, tp[1]];
  if (!smC) { smC = wantC; smT = wantT; }
  const k = 1 - Math.exp(-dt * 7);
  smC = smC.map((v, i) => v + (wantC[i] - v) * k); smT = smT.map((v, i) => v + (wantT[i] - v) * k);
  setCam(smC, smT);
  drawScene(s);
  labels(st.moving ? st.j + 1 : Math.min(st.j + 1, stops.length - 1));
  // Anzeige
  const frac = Math.min(1, s / total);
  read.textContent = `${clock(frac * T.minutes)} Uhr · ${nf(frac * T.km)} / ${nf(T.km)} km`;
  document.getElementById("done").style.width = frac * 100 + "%";
  prog.querySelectorAll("button").forEach((b, j) => { b.classList.toggle("on", stops[j].s <= s + 0.01); b.classList.toggle("now", !st.moving && j === st.j); });
  requestAnimationFrame(frame);
}
start(14);
requestAnimationFrame(frame);
