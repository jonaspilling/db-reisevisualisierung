// Konzept G "Zugfahrt": im Punktraster der echten Karte hinter dem ICE her, auf der echten Strecke, durch echte
// Gebäude, Wälder, Flüsse und Straßen aus OpenStreetMap (data/route, ausgeschnitten mit tools/extract_route.py).
// An jedem Halt kommt eine zufällige Zahl aus meinem Bahnjahr. Lange Abschnitte werden übersprungen ("… km später").
import { Halftone } from "./halftone.js";
import { buildMesh, fixHeight } from "./city.js";
import { buildICE, CAR, GAP } from "./train.js";
import { COS0 } from "./data.js";
import { createBursts } from "./sparkle.js";
import { init, nf, hm, short, dateLabel, summary, MONTHS } from "./k-common.js";

const data = await init(4);
const { trips, stations } = data;
const S = summary(data);
const LOW = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency || 8) <= 4;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const app = document.getElementById("app");
app.innerHTML = `<div class="fh" id="fh"><canvas id="cv"></canvas><canvas id="ov" aria-hidden="true"></canvas>
  <div class="fh-hud"><select id="sel" aria-label="Fahrt wählen"></select><span class="fh-read mono" id="read"></span></div>
  <div class="fh-card" id="card"></div>
  <div class="fh-jump" id="jump"><div><span class="mono" id="jk"></span><b id="jb"></b></div></div>
  <div class="fh-prog" id="prog"></div>
  <div class="fh-load mono" id="load">Lade die Strecke …</div></div>`;
const $ = (id) => document.getElementById(id);
const cv = $("cv"), ov = $("ov"), card = $("card"), prog = $("prog"), read = $("read"), sel = $("sel"), jump = $("jump"), loadEl = $("load");
sel.innerHTML = trips.map((t) => `<option value="${t.no}">${dateLabel(t)} · ${t.label} · ${nf(t.km)} km</option>`).join("");
const bursts = createBursts();

// ---------------- Kamera (wie auf der Karte) ----------------
const ht = new Halftone(cv, ov, { cell: LOW ? 4.5 : 3, maxDpr: LOW ? 1 : 1.5 });
let W = 0, H = 0, FOC = 1;
const cam = { tx: 0, ty: 0, tz: 0.003, dist: 0.2, pitch: 1.1, bearing: 0 };
let cb, sb, cp, sp, Cy, Cz, camX, camY, camZ;
const NEAR = 0.004, FAR = 6;
function setup() {
  cb = Math.cos(cam.bearing); sb = Math.sin(cam.bearing); cp = Math.cos(cam.pitch); sp = Math.sin(cam.pitch);
  Cy = -cam.dist * sp; Cz = cam.dist * cp;
  camX = cam.tx + Cy * sb; camY = cam.ty + Cy * cb; camZ = cam.tz + Cz;
}
function cs(x, y, z) {
  const dx = x - cam.tx, dy = y - cam.ty, x1 = dx * cb - dy * sb, y1 = dx * sb + dy * cb, vy = y1 - Cy, vz = z - cam.tz - Cz;
  return [x1, vy * cp + vz * sp, vy * sp - vz * cp];
}
const HYF = 0.56;
const sx = (c) => W / 2 + (FOC * c[0]) / c[2];
const sy = (c) => H * HYF - (FOC * c[1]) / c[2];
function resize() {
  const r = cv.parentElement.getBoundingClientRect();
  W = r.width; H = r.height; ht.resize(W, H); FOC = Math.max(W, H) * 0.9;
}
addEventListener("resize", resize);
resize();

// ---------------- Zeichen-Helfer (Graustufen, dunkel = Tinte) ----------------
const GRAYS = Array.from({ length: 256 }, (_, v) => `rgb(${v},${v},${v})`);
const gray = (ink) => GRAYS[Math.round(255 * (1 - clamp(ink, 0, 1)))];
const CLIPM = 80;
const outCode = (X, Y) => (X < -CLIPM ? 1 : X > W + CLIPM ? 2 : 0) | (Y < -CLIPM ? 4 : Y > H + CLIPM ? 8 : 0);
function pathLine(b, g) {
  let pen = false, has = false, pX = 0, pY = 0, pC = 0;
  for (let i = 0; i < g.length; i += 2) {
    const c = cs(g[i], g[i + 1], 0);
    if (c[2] < NEAR || c[2] > FAR) { pen = false; has = false; continue; }
    const X = sx(c), Y = sy(c), C = outCode(X, Y);
    if (has && (pC & C) === 0) { if (!pen) { b.moveTo(pX, pY); pen = true; } b.lineTo(X, Y); } else if (has) pen = false;
    pX = X; pY = Y; pC = C; has = true;
  }
}
// Flächen (Wald, Wasser) an der Nahebene abschneiden, damit nichts hinter der Kamera umklappt
function pathPoly(b, g) {
  const n = g.length / 2, out = [];
  let prev = cs(g[2 * n - 2], g[2 * n - 1], 0), far = true;
  for (let i = 0; i < n; i++) {
    const c = cs(g[2 * i], g[2 * i + 1], 0), pin = prev[2] >= NEAR, cin = c[2] >= NEAR;
    if (pin !== cin) { const k = (NEAR - prev[2]) / (c[2] - prev[2]); out.push([prev[0] + (c[0] - prev[0]) * k, prev[1] + (c[1] - prev[1]) * k, NEAR]); }
    if (cin) { out.push(c); if (c[2] < FAR + 3) far = false; }
    prev = c;
  }
  if (out.length < 3 || far) return;
  b.moveTo(sx(out[0]), sy(out[0]));
  for (let i = 1; i < out.length; i++) b.lineTo(sx(out[i]), sy(out[i]));
  b.closePath();
}
const LIGHT = (() => { const l = [-0.45, 0.55, 0.7], n = Math.hypot(...l); return l.map((v) => v / n); })();
let PX = new Float64Array(512), PY = new Float64Array(512), PZ = new Float64Array(512);
function projectInto(V) {
  const n = V.length / 3;
  if (PX.length < n) { PX = new Float64Array(n * 2); PY = new Float64Array(n * 2); PZ = new Float64Array(n * 2); }
  for (let i = 0; i < n; i++) {
    const dx = V[3 * i] - cam.tx, dy = V[3 * i + 1] - cam.ty, x1 = dx * cb - dy * sb, vy = dx * sb + dy * cb - Cy, vz = V[3 * i + 2] - cam.tz - Cz, z = vy * sp - vz * cp;
    if (z < NEAR) return false;
    PZ[i] = z; PX[i] = W / 2 + (FOC * x1) / z; PY[i] = H * HYF - (FOC * (vy * cp + vz * sp)) / z;
  }
  return true;
}

// ---------------- Kacheln entlang der Strecke ----------------
const K = (6371 * Math.PI) / 180, TX = 0.05, TY = 0.035;
const lonOf = (X) => X / (K * COS0), latOf = (Y) => Y / K;
const tiles = new Map(); // key -> { st: "load"|"ok"|"none", recs, b: [], f, w, wl, r, rl }
let builtN = 0;
function loadTile(key) {
  if (tiles.has(key)) return tiles.get(key).p;
  const t = { st: "load", b: [], f: [], w: [], wl: [], r: [], rl: [], recs: [], ri: 0, near: 9 };
  tiles.set(key, t);
  t.p = fetch(`data/route/${key}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d) { t.st = "none"; return; }
    const [lon0, lat0] = d.o, kx = 111320 * Math.cos(((lat0 + TY / 2) * Math.PI) / 180);
    t.toW = (x, y) => [(lon0 + x / kx) * K * COS0, (lat0 + y / 111320) * K];
    t.mid = t.toW(1750, 1950);
    const conv = (a, off = 0) => { const g = new Float64Array(a.length - off); for (let i = off; i < a.length; i += 2) { const [X, Y] = t.toW(a[i], a[i + 1]); g[i - off] = X; g[i - off + 1] = Y; } return g; };
    t.f = d.f.map((a) => conv(a)); t.w = d.w.map((a) => conv(a)); t.wl = d.wl.map((a) => conv(a)); t.rl = d.rl.map((a) => conv(a));
    t.r = d.r.map((a) => ({ cls: a[0], g: conv(a, 1) }));
    t.recs = d.b.map((rec) => [rec[0], rec[1], rec[2], rec[3], rec[4], rec[5], rec[6], rec[7], []]);
    t.st = "ok"; builtN++;
    build();
  }).catch(() => { t.st = "none"; });
  return t.p;
}
// Gebäude im Leerlauf bauen, Kacheln nahe am Zug zuerst
let building = false;
function build() {
  if (building) return;
  building = true;
  const step = () => {
    const t0 = performance.now();
    const order = [...tiles.values()].filter((t) => t.st === "ok" && t.ri < t.recs.length).sort((a, b) => a.near - b.near);
    for (const t of order) {
      while (t.ri < t.recs.length && performance.now() - t0 < 8) {
        const rec = t.recs[t.ri++];
        try { fixHeight(rec, {}); const m = buildMesh(rec, t.toW); m.st = rec[6]; t.b.push(m); builtN++; } catch { /* kaputte Geometrie */ }
      }
      if (performance.now() - t0 >= 8) break;
    }
    if (order.length) setTimeout(step, 0); else building = false;
  };
  step();
}
// Kacheln um ein Stück der Strecke (von s0 bis s1 km)
function tilesAlong(s0, s1) {
  const keys = new Set();
  for (let s = s0; s <= s1; s += 0.4) {
    const p = posAt(s), lo = lonOf(p[0]) / TX, la = latOf(p[1]) / TY, ix = Math.floor(lo), iy = Math.floor(la), fx = lo - ix, fy = la - iy;
    keys.add(`${ix}_${iy}`);
    if (fx < 0.4) keys.add(`${ix - 1}_${iy}`); if (fx > 0.6) keys.add(`${ix + 1}_${iy}`);
    if (fy < 0.4) keys.add(`${ix}_${iy - 1}`); if (fy > 0.6) keys.add(`${ix}_${iy + 1}`);
  }
  return keys;
}
const want = (s0, s1) => Promise.all([...tilesAlong(s0, s1)].map(loadTile));
function gcTiles(s) {
  const keep = tilesAlong(s - 3, s + 8);
  for (const p of stops.slice(st.j, st.j + 2)) for (const k of tilesAlong(p.s - 3, p.s + 1.5)) keep.add(k);
  for (const k of tiles.keys()) if (!keep.has(k) && tiles.get(k).st !== "load") tiles.delete(k);
}

// ---------------- Strecke ----------------
let T = null, stops = [];
function posAt(s) {
  const n = T.pts.length;
  if (s <= 0 || s >= T.len) {
    const [a, b] = s <= 0 ? [T.pts[0], T.pts[Math.min(3, n - 1)]] : [T.pts[Math.max(0, n - 4)], T.pts[n - 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = s <= 0 ? s : s - T.len, o = s <= 0 ? a : b;
    return [o[0] + ((b[0] - a[0]) / l) * d, o[1] + ((b[1] - a[1]) / l) * d];
  }
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T.cum[m] < s) lo = m; else hi = m; }
  const k = (s - T.cum[lo]) / (T.cum[hi] - T.cum[lo] || 1);
  return [T.pts[lo][0] + (T.pts[hi][0] - T.pts[lo][0]) * k, T.pts[lo][1] + (T.pts[hi][1] - T.pts[lo][1]) * k];
}
function dirWin(s, a, b) { const p = posAt(s - a), q = posAt(s + b), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }
const kmOf = (s) => (s / T.len) * T.km; // gezeichnete Länge -> echte Kilometer

function setTrip(no) {
  T = trips[no];
  let from = 0;
  stops = T.p.halte.map((name, j, arr) => {
    const sta = stations.get(name);
    let bi = from, bd = Infinity;
    for (let i = from; i < T.pts.length; i++) { const d = (T.pts[i][0] - sta.w[0]) ** 2 + (T.pts[i][1] - sta.w[1]) ** 2; if (d < bd) { bd = d; bi = i; } }
    if (j === 0) bi = 0;
    if (j === arr.length - 1) bi = T.pts.length - 1;
    from = Math.min(T.pts.length - 1, bi + 1);
    return { sta, name: short(sta.name), s: clamp(T.cum[bi], 0.25, T.len - 0.12) };
  });
  for (let j = 1; j < stops.length; j++) if (stops[j].s < stops[j - 1].s + 0.3) stops[j].s = stops[j - 1].s + 0.3;
}

// ---------------- Zug (der ICE der Karte) ----------------
const ICE = buildICE(), TRAIN_KM = (ICE.length * (CAR + GAP)) / 1000;
function trainFaces(sHead) {
  const items = [];
  const toWorld = (sf, x, y, z) => {
    const s = sf - (CAR - x) / 1000, p = posAt(s), q = posAt(s + 0.002), r = posAt(s - 0.002);
    let dx = q[0] - r[0], dy = q[1] - r[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    return [p[0] - dy * (y / 1000), p[1] + dx * (y / 1000), z / 1000];
  };
  for (let ci = 0; ci < ICE.length; ci++) {
    const car = ICE[ci], V = car.V, nv = V.length / 3, sf = sHead - (ci * (CAR + GAP)) / 1000, Wp = new Array(nv);
    for (let i = 0; i < nv; i++) Wp[i] = toWorld(sf, V[3 * i], V[3 * i + 1], V[3 * i + 2]);
    for (const f of car.F) {
      const pts = f.i.map((i) => Wp[i]);
      let nx = 0, ny = 0, nz = 0;
      for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]); }
      if (nx * (camX - pts[0][0]) + ny * (camY - pts[0][1]) + nz * (camZ - pts[0][2]) <= 0) continue;
      const C = pts.map((p) => cs(...p));
      if (C.some((c) => c[2] < NEAR)) continue;
      const nl = Math.hypot(nx, ny, nz) || 1, lam = Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nl);
      let d = 0; for (const c of C) d += c[2];
      items.push({ C, lam, d: d / C.length, polys: (f.polys || []).map((pg) => ({ dark: pg.fill === "#2b2b2b", C: pg.pts.map((p) => cs(...toWorld(sf, ...p))) })) });
    }
  }
  return items.sort((p, q) => q.d - p.d);
}
function drawTrain(b, items) {
  b.lineJoin = "round";
  for (const it of items) {
    b.fillStyle = gray(0.06 + 0.26 * (1 - it.lam)); b.strokeStyle = gray(0.9); b.lineWidth = 1.5;
    b.beginPath(); it.C.forEach((c, k) => (k ? b.lineTo(sx(c), sy(c)) : b.moveTo(sx(c), sy(c)))); b.closePath(); b.fill(); b.stroke();
    for (const pg of it.polys) {
      if (pg.C.some((c) => c[2] < NEAR)) continue;
      b.fillStyle = gray(pg.dark ? 1 : 0.82);
      b.beginPath(); pg.C.forEach((c, k) => (k ? b.lineTo(sx(c), sy(c)) : b.moveTo(sx(c), sy(c)))); b.closePath(); b.fill();
    }
  }
}

// ---------------- Szene ----------------
const fog = (z) => clamp(1 - (z - 0.9) / 4.2, 0.15, 1);
function drawScene(b, sHead) {
  b.lineJoin = b.lineCap = "round";
  const vis = [...tiles.values()].filter((t) => t.st === "ok");
  // Wald: dunkle Flächen; Wasser: hell mit Rand; Flüsse
  b.fillStyle = gray(0.16);
  b.beginPath(); for (const t of vis) for (const g of t.f) pathPoly(b, g); b.fill();
  b.fillStyle = gray(0.05); b.strokeStyle = gray(0.32); b.lineWidth = 1.2;
  b.beginPath(); for (const t of vis) for (const g of t.w) pathPoly(b, g); b.fill(); b.stroke();
  b.strokeStyle = gray(0.3); b.lineWidth = 3;
  b.beginPath(); for (const t of vis) for (const g of t.wl) pathLine(b, g); b.stroke();
  // Straßen und andere Gleise
  b.strokeStyle = gray(0.2); b.lineWidth = 4;
  b.beginPath(); for (const t of vis) for (const r of t.r) if (r.cls >= 3) pathLine(b, r.g); b.stroke();
  b.lineWidth = 2;
  b.beginPath(); for (const t of vis) for (const r of t.r) if (r.cls < 3) pathLine(b, r.g); b.stroke();
  b.strokeStyle = gray(0.4); b.lineWidth = 1.4;
  b.beginPath(); for (const t of vis) for (const g of t.rl) pathLine(b, g); b.stroke();
  // meine Strecke: breiter Schein, darin das Gleis
  const g = [];
  for (let s = sHead - 1.2; s < sHead + 5.5; s += 0.03) { const p = posAt(clamp(s, 0, T.len)); g.push(p[0], p[1]); }
  b.strokeStyle = gray(0.22); b.lineWidth = 16; b.beginPath(); pathLine(b, g); b.stroke();
  b.strokeStyle = gray(0.8); b.lineWidth = 2.4; b.beginPath(); pathLine(b, g); b.stroke();

  // Gebäude und der Zug dazwischen, von hinten nach vorn
  const list = [];
  for (const t of vis) {
    if (t.mid && Math.hypot(t.mid[0] - cam.tx, t.mid[1] - cam.ty) > 7) continue;
    for (const bd of t.b) {
      const c = cs(bd.c[0], bd.c[1], bd.c[2]);
      if (c[2] < NEAR || c[2] > 3.6) continue;
      const X = sx(c), Y = sy(c), pr = ((bd.rad + bd.h) * FOC) / c[2];
      if (X + pr < 0 || X - pr > W || Y + pr < 0 || Y - pr > H || pr < (LOW ? 3 : 1.6)) continue;
      list.push([bd, c[2]]);
    }
  }
  const tr = trainFaces(sHead), tp = posAt(sHead - TRAIN_KM / 2);
  list.push([null, cs(tp[0], tp[1], 0)[2]]);
  list.sort((p, q) => q[1] - p[1]);
  const stopPts = stops.map((p) => posAt(p.s));
  for (const [bd, z] of list) {
    if (!bd) { drawTrain(b, tr); continue; }
    if (!projectInto(bd.V)) continue;
    if (bd.isSt === undefined) bd.isSt = bd.st === 1 && stopPts.some((p) => Math.hypot(bd.c[0] - p[0], bd.c[1] - p[1]) < 0.45);
    const isSt = bd.isSt, fade = fog(z), faces = [];
    for (const f of bd.F) {
      const i0 = f.i[0], n = f.n, V = bd.V;
      if (f.kind === 2 ? camZ < V[3 * i0 + 2] : n[0] * (camX - V[3 * i0]) + n[1] * (camY - V[3 * i0 + 1]) + n[2] * (camZ - V[3 * i0 + 2]) <= 0) continue;
      let d = 0; for (const i of f.i) d += PZ[i];
      faces.push([f, (f.kind === 0 ? 1e6 : 0) + d / f.i.length]);
    }
    faces.sort((p, q) => q[1] - p[1]);
    for (const [f] of faces) {
      const lam = Math.max(0, f.n[0] * LIGHT[0] + f.n[1] * LIGHT[1] + f.n[2] * LIGHT[2]);
      let ink = f.kind === 0 ? 0.62 - 0.42 * lam : 0.22 - 0.14 * lam;
      ink = isSt ? Math.min(0.85, ink * 1.15 + 0.06) : ink * 0.62;
      b.fillStyle = gray(ink * fade);
      b.beginPath(); const ix = f.i; b.moveTo(PX[ix[0]], PY[ix[0]]); for (let k = 1; k < ix.length; k++) b.lineTo(PX[ix[k]], PY[ix[k]]); b.closePath();
      b.fill();
      if (isSt) {
        b.strokeStyle = gray(Math.min(1, ink + 0.35)); b.lineWidth = 2; b.stroke();
        if (f.lines) { b.strokeStyle = gray(Math.min(1, ink + 0.5)); b.lineWidth = 1.3; b.beginPath(); for (const [p, q] of f.lines) { b.moveTo(PX[p], PY[p]); b.lineTo(PX[q], PY[q]); } b.stroke(); }
      }
    }
  }
}

// Scharfe Ebene: Namen der Bahnhöfe über ihren Punkten, der nächste schwarz
function drawLabels(o, nextIdx) {
  o.textAlign = "center"; o.textBaseline = "middle";
  stops.forEach((p, j) => {
    const w = posAt(p.s), c0 = cs(w[0], w[1], 0), c1 = cs(w[0], w[1], 0.11);
    if (c0[2] < 0.05 || c0[2] > 7) return;
    const X = sx(c1), Y = sy(c1), next = j === nextIdx;
    o.globalAlpha = next ? 1 : clamp(1.2 - c0[2] / 6, 0.3, 1);
    o.strokeStyle = "#111"; o.lineWidth = 1; o.setLineDash([2, 3]); o.beginPath(); o.moveTo(sx(c0), sy(c0)); o.lineTo(X, Y + 12); o.stroke(); o.setLineDash([]);
    o.font = `500 ${next ? 12 : 11}px "IBM Plex Mono", ui-monospace, monospace`;
    const tw = o.measureText(p.name).width + 20;
    o.fillStyle = next ? "#111" : "rgba(255,255,255,.95)";
    o.beginPath(); o.roundRect(X - tw / 2, Y - 12, tw, 24, 12); o.fill();
    if (!next) { o.strokeStyle = "rgba(0,0,0,.14)"; o.stroke(); }
    o.fillStyle = next ? "#fff" : "#111"; o.fillText(p.name, X, Y + 0.5);
    o.globalAlpha = 1;
  });
}

// ---------------- Zufällige Zahlen aus dem Jahr (nicht über die laufende Fahrt) ----------------
const byDep = [...trips].sort((a, b) => a.p.abfahrt.localeCompare(b.p.abfahrt));
const byArr = [...trips].sort((a, b) => b.p.ankunft.localeCompare(a.p.ankunft));
const used = Object.keys(S.months).map(Number), empty = MONTHS.filter((_, i) => !used.includes(i));
const busiest = Object.entries(S.months).sort((a, b) => b[1].n - a[1].n)[0];
const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const dayCount = {}; trips.forEach((t) => { const d = DAYS[new Date(t.t0).getDay()]; dayCount[d] = (dayCount[d] || 0) + 1; });
const topDay = Object.entries(dayCount).sort((a, b) => b[1] - a[1])[0];
const halts = trips.reduce((a, t) => a + t.p.halte.length - 2, 0);
const berlin = trips.find((t) => t.p.ziel === "Berlin Südkreuz");
const FACTS = [
  { k: "Das ganze Jahr", big: `${nf(S.km)}<small>km</small>`, tx: "mit dem Fernzug, 2026. Weiter als von Frankfurt nach New York." },
  { k: "Zeit im Zug", big: `${nf(S.hours, 1)}<small>h</small>`, tx: "zusammengerechnet, also zweieinhalb Tage am Stück. Genug für 30 Kinofilme." },
  { k: "Lieblingsbahnhof", big: `${S.topSt[0].visits}<small>×</small>`, tx: `${short(S.topSt[0].name)} Hbf. Kein Bahnhof hat mich öfter gesehen.` },
  { k: "CO₂ gespart", big: `${nf(S.co2.auto - S.co2.zug)}<small>kg</small>`, tx: "weniger als mit dem Auto, übers ganze Jahr gerechnet." },
  { k: "Früh dran", big: `${byDep[0].p.abfahrt}<small>Uhr</small>`, tx: `Meine früheste Abfahrt: ${byDep[0].label}, am Morgen nach dem Karneval.` },
  { k: "Spät dran", big: `${byArr[0].p.ankunft}<small>Uhr</small>`, tx: `Die späteste Ankunft des Jahres: ${byArr[0].label}.` },
  { k: "Längste Fahrt", big: `${nf(S.byKm[0].km)}<small>km</small>`, tx: "München ↔ Lille, mit zwei Umstiegen. Zu meiner Freundin ins Auslandssemester." },
  { k: "Schnellste Fahrt", big: `${nf(S.byKmh[0].kmh)}<small>km/h</small>`, tx: `im Schnitt, ${S.byKmh[0].label}. Halte eingerechnet.` },
  { k: "Pendeln", big: `${S.pendel.length}<small>×</small>`, tx: "Frankfurt ↔ München, zwischen Uni und Zuhause. Fast jede zweite Fahrt." },
  { k: "Reisemonat", big: MONTHS[busiest[0]], tx: `${busiest[1].n} Fahrten in einem Monat, mehr als in jedem anderen.` },
  { k: "Pause", big: `${empty.length}<small>Monate</small>`, tx: `ganz ohne Fernzug: ${empty.join(", ")}.` },
  { k: "Lieblingstag", big: topDay[0], tx: `${topDay[1]} meiner 16 Fahrten fingen an einem ${topDay[0]} an.` },
  { k: "Bahnhöfe", big: `${S.nSt}`, tx: "verschiedene Bahnhöfe in vier Ländern: Deutschland, Österreich, Belgien, Frankreich." },
  { k: "Zwischenhalte", big: `${halts}`, tx: "Mal hielt mein Zug unterwegs, ohne dass ich ausgestiegen bin." },
  { k: "1. Mai", big: `${berlin.p.abfahrt}<small>Uhr</small>`, tx: "ging es los nach Berlin Südkreuz, zum 1. Mai. 536 km am Stück." },
  { k: "Erdumfang", big: `${nf((S.km / 40075) * 100)}<small>%</small>`, tx: "des Wegs einmal um die Erde, nur auf Schienen." },
  { k: "Ø pro Fahrt", big: `${nf(S.km / S.n)}<small>km</small>`, tx: `in ${hm(S.min / S.n)}. Meine durchschnittliche Fernzugfahrt.` },
];
let deck = [];
const nextFact = () => { if (!deck.length) deck = FACTS.map((f) => [Math.random(), f]).sort((a, b) => a[0] - b[0]).map((x) => x[1]); return deck.pop(); };

// ---------------- Ablauf ----------------
const st = { j: 0, s: 0, plan: null, pi: 0, pt0: 0 };
const clock = (s) => { const d = new Date(T.t0 + (T.t1 - T.t0) * clamp(s / T.len, 0, 1)); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function showCard(j) {
  const n = stops.length, last = j === n - 1, f = nextFact(), p = stops[j];
  const kick = j === 0 ? `Abfahrt · ${p.name} · ${T.p.abfahrt} Uhr` : last ? `Endstation · ${p.name} · ${T.p.ankunft} Uhr` : `Halt ${j} von ${n - 2} · ${p.name}`;
  card.innerHTML = `<p class="c-kick">${kick}</p><p class="fh-k mono">${f.k}</p><div class="fh-big">${f.big}</div><p class="fh-tx">${f.tx}</p>
    <div class="fh-row">${last ? `<button class="pill dark" id="again">Nochmal fahren</button><button class="pill" id="other">Nächste Fahrt</button>` : `<button class="pill dark" id="go">${j === 0 ? "Losfahren" : "Weiterfahren"} ▸</button><span class="fh-hint mono">Leertaste</span>`}</div>`;
  card.classList.add("on");
  const g = $("go"); if (g) g.onclick = depart;
  const a = $("again"); if (a) a.onclick = () => start(T.no);
  const o = $("other"); if (o) o.onclick = () => start((T.no + 1) % trips.length);
  // Funken an der großen Zahl
  setTimeout(() => {
    const big = card.querySelector(".fh-big");
    if (!big || !card.classList.contains("on")) return;
    bursts.at(big, { corner: "tr", size: 1.1, sats: 3 });
    setTimeout(() => bursts.at(big, { corner: "r", dx: 40, dy: 20, size: 0.7 }), 650);
  }, 420);
}
// Fahrplan eines Abschnitts: kurze Strecken ganz, lange mit Sprung in der Mitte
const V = 0.28; // km pro Sekunde in voller Fahrt (Zeitraffer)
function makePlan(a, b) {
  const L = b - a, acc = 0.7, accT = (2 * acc) / V, seg = [];
  const io = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
  if (L <= 5.5) seg.push({ dur: 3.5 + L * 1.7, f: (k) => a + L * io(k) });
  else {
    const cr = 1.2, cT = cr / V, p1 = a + acc + cr, p2 = b - acc - cr;
    seg.push({ dur: accT, f: (k) => a + acc * k * k });
    seg.push({ dur: cT, f: (k) => a + acc + cr * k });
    seg.push({ dur: 1.7, jump: [p1, p2], f: (k) => (k < 0.5 ? p1 + V * 1.7 * k : p2 - V * 1.7 * (1 - k)) });
    seg.push({ dur: cT, f: (k) => p2 + cr * k });
    seg.push({ dur: accT, f: (k) => b - acc + acc * (1 - (1 - k) ** 2) });
  }
  return seg;
}
function depart() {
  if (st.plan || st.j >= stops.length - 1) return;
  card.classList.remove("on");
  const a = stops[st.j].s, b = stops[st.j + 1].s;
  want(a - 1, a + 5); want(b - 3.2, b + 1.5);
  st.plan = makePlan(a, b); st.pi = 0; st.pt0 = performance.now();
}
function arrive() { st.plan = null; st.j++; st.s = stops[st.j].s; showCard(st.j); gcTiles(st.s); }
function buildProg() {
  prog.innerHTML = `<div class="line"></div><div class="done" id="done"></div>` + stops.map((p, j) => `<button data-j="${j}" title="${p.name}" style="left:${(p.s / T.len) * 100}%"></button>`).join("");
  prog.querySelectorAll("button").forEach((b) => (b.onclick = () => { st.plan = null; jump.classList.remove("on"); jumpTo(+b.dataset.j); }));
}
let jumpGen = 0;
async function jumpTo(j) {
  const my = ++jumpGen;
  st.j = j; st.s = stops[j].s; smooth = null;
  card.classList.remove("on");
  loadEl.classList.add("on");
  await Promise.race([want(st.s - 1.5, st.s + 5), new Promise((r) => setTimeout(r, 5000))]);
  if (my !== jumpGen) return;
  await new Promise((r) => setTimeout(r, 350)); // erste Gebäude bauen lassen
  loadEl.classList.remove("on");
  gcTiles(st.s);
  showCard(j);
}
function start(no) {
  st.plan = null; jump.classList.remove("on");
  setTrip(no); sel.value = no; deck = [];
  buildProg();
  jumpTo(0);
}
sel.onchange = () => start(+sel.value);
addEventListener("keydown", (e) => {
  if (e.target === sel) return;
  if (e.key === " " || e.key === "ArrowRight") { e.preventDefault(); if (!st.plan && card.classList.contains("on")) { if (st.j >= stops.length - 1) start(T.no); else depart(); } }
});

// ---------------- Bild für Bild ----------------
let smooth = null, last = performance.now(), lastKey = "";
function follow(sHead, dt) {
  const [dx, dy] = dirWin(clamp(sHead - 0.05, 0.6, T.len - 0.6), 0.55, 0.55);
  const b = Math.atan2(dx, dy) + 0.72; // leicht seitlich hinter dem Zug
  const p = posAt(sHead - TRAIN_KM * 0.45);
  if (!smooth) smooth = { b, x: p[0], y: p[1] };
  const kb = 1 - Math.exp(-dt * 2.4), kp = 1 - Math.exp(-dt * 10);
  smooth.b += Math.atan2(Math.sin(b - smooth.b), Math.cos(b - smooth.b)) * kb;
  smooth.x += (p[0] - smooth.x) * kp; smooth.y += (p[1] - smooth.y) * kp;
  cam.tx = smooth.x; cam.ty = smooth.y; cam.bearing = smooth.b;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (st.plan) {
    let seg = st.plan[st.pi], k = (now - st.pt0) / 1000 / seg.dur;
    while (seg && k >= 1) {
      st.pi++; st.pt0 += seg.dur * 1000;
      if (seg.jump) jump.classList.remove("on");
      seg = st.plan[st.pi];
      if (!seg) { arrive(); break; }
      k = (now - st.pt0) / 1000 / seg.dur;
    }
    if (seg && st.plan) {
      if (seg.jump) {
        if (!jump.classList.contains("on")) {
          const [p1, p2] = seg.jump;
          $("jk").textContent = `${clock(p2)} Uhr`; $("jb").textContent = `${nf(kmOf(p2 - p1))} km später`;
          jump.classList.add("on");
          setTimeout(() => { const r = jump.querySelector("b").getBoundingClientRect(); bursts.burst(r.left - 30, r.top + 10, { size: 1.2, sats: 3 }); bursts.burst(r.right + 30, r.bottom - 10, { size: 0.9 }); }, 280);
        }
        if (k >= 0.5 && st.s < seg.jump[1] - 0.5) smooth = null; // Kamera nach dem Sprung neu ansetzen
      }
      st.s = seg.f(clamp(k, 0, 1));
    }
  }
  const s = st.s, sHead = s + TRAIN_KM / 2;
  follow(sHead, dt);
  setup();
  for (const t of tiles.values()) t.near = t.mid ? Math.hypot(t.mid[0] - cam.tx, t.mid[1] - cam.ty) : 9;
  const key = `${cam.tx.toFixed(6)},${cam.ty.toFixed(6)},${cam.bearing.toFixed(5)}|${s.toFixed(5)}|${builtN}|${W}x${H}`;
  const changed = key !== lastKey; lastKey = key;
  ht.render((b) => drawScene(b, sHead), key, {
    noise: LOW ? 0 : 0.05, time: now / 1000,
    shift: st.plan ? [0, 0] : [Math.sin(now / 1250) * 0.35, Math.cos(now / 1660) * 0.35],
    ss: st.plan ? 1 : 2, okey: changed ? key + Math.random() : key,
  }, (o) => drawLabels(o, Math.min(st.j + (st.plan ? 1 : 0), stops.length - 1)));
  read.textContent = `${clock(s)} Uhr · ${nf(kmOf(s))} / ${nf(T.km)} km`;
  const dn = $("done"); if (dn) dn.style.width = clamp(s / T.len, 0, 1) * 100 + "%";
  prog.querySelectorAll("button").forEach((b, j) => { b.classList.toggle("on", stops[j].s <= s + 0.01); b.classList.toggle("now", !st.plan && j === st.j); });
  requestAnimationFrame(frame);
}
// ab und zu ein Funke neben der Karte, solange sie steht
setInterval(() => {
  if (document.hidden || !card.classList.contains("on")) return;
  const r = card.getBoundingClientRect();
  bursts.burst(r.right + 22, r.top + 40 + Math.random() * (r.height - 80), { size: 0.55 + Math.random() * 0.5, sats: 1 });
}, 2400);

const q = new URLSearchParams(location.search).get("fahrt");
start(q !== null && trips[+q] ? +q : trips.findIndex((t) => t.p.ziel === "Lille Europe"));
requestAnimationFrame(frame);
