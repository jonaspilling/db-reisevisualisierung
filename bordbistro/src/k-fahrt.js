// Konzept G "Zugfahrt": im Punktraster der echten Karte hinter dem ICE her, auf meiner längsten Fahrt (München →
// Lille, fest), durch echte Gebäude, Wälder, Flüsse und Straßen aus OpenStreetMap (data/route). Die Strecke ist um
// jeden Halt übers echte Gleisnetz nachgeroutet (data/fahrt.json, tools/fahrt_route.mjs); an Kopfbahnhöfen hält der
// Zug am Prellbock und fährt in Gegenrichtung weiter. Zwischen den Halten steigt die Kamera auf und fliegt über die
// Karte; an jedem Halt steht eine Zahl aus meinem Bahnjahr im Mittelpunkt.
import { Halftone } from "./halftone.js";
import { buildMesh, fixHeight, axisOf, addBoxes, canopyBoxes, addFacade } from "./city.js";
import { buildICE, CAR, GAP } from "./train.js";
import { COS0, proj } from "./data.js";
import { createBursts } from "./sparkle.js";
import { init, nf, hm, nice, short, dateLabel, summary, barsHTML, MONTHS, fastLines } from "./k-common.js";
import { scramble } from "./cursor.js";

// Startseite der V4 (index.html) oder Konzeptseite G (konzept-fahrt.html)
const MAIN = document.body.classList.contains("fh-main");
const data = await init(MAIN ? -1 : 4);
const MAP_URL = MAIN ? "karte.html#karte" : "index.html";
if (MAIN) {
  const brand = document.querySelector(".brand");
  brand.addEventListener("pointerenter", () => scramble(brand));
  document.querySelectorAll(".tabs a").forEach((a) => a.addEventListener("pointerenter", () => scramble(a, 360)));
}
const { trips, stations } = data;
const S = summary(data);
const LOW = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches; // nur ohne Maus/Trackpad // Handy; die Punktgröße passt sich sonst der gemessenen Rechenzeit an (halftone.js)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sm = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

const app = document.getElementById("app");
app.innerHTML = `<div class="fh" id="fh"><canvas id="cv"></canvas><canvas id="ov" aria-hidden="true"></canvas>
  <div class="fh-hud"><span class="fh-trip mono" id="trip"></span><span class="fh-read mono" id="read"></span></div>
  <div class="fh-card" id="card"></div>
  <div class="fh-next" id="next"><span class="mono" id="nk"></span><b id="nb"></b></div>
  <div class="fh-ride" id="ride" aria-live="off"><div class="fh-top mono"><span id="rk"></span><span id="rn"></span></div>
    <div class="fh-ride-row">
      <div><p class="fh-k mono">Uhrzeit</p><div class="fh-ride-v"><b id="rclk"></b><small>Uhr</small></div></div>
      <div><p class="fh-k mono">Gefahren</p><div class="fh-ride-v"><b id="rkm"></b><small>km</small></div><p class="fh-ride-of mono" id="rof"></p></div>
    </div>
    <div class="fh-spd" id="spd"><p class="fh-k mono fh-spd-k">Höchstgeschwindigkeit</p><div class="fh-ride-v fh-spd-v"><b id="spv"></b><small>km/h</small></div><p class="fh-spd-n" id="spn"></p><p class="fh-spd-t" id="spt"></p></div>
  </div>
  <div class="fh-st" id="sth" aria-live="polite"></div>
  <div class="fh-prog" id="prog"></div>
  <div class="fh-load mono" id="load">Lade die Strecke …</div></div>`;
const $ = (id) => document.getElementById(id);
const rideEl = $("ride"), sthEl = $("sth");
// Bahnhofskopf oben rechts (wie auf der Karte, kleiner): Name, Stadt · Land, wie oft ich hier war
const TOWN = { "München Hbf": "München", "München-Pasing": "München", "Augsburg Hbf": "Augsburg", "Ulm Hbf": "Ulm", "Stuttgart Hbf": "Stuttgart",
  "Mannheim Hbf": "Mannheim", "Frankfurt(Main)Hbf": "Frankfurt am Main", "Frankfurt(M) Flughafen Fernbf": "Frankfurt am Main", "Köln Hbf": "Köln",
  "Aachen Hbf": "Aachen", "Liège-Guillemins": "Lüttich · Belgien", "Bruxelles-Nord": "Brüssel · Belgien", "Bruxelles-Midi": "Brüssel · Belgien", "Lille Europe": "Lille · Frankreich" };
function stationHead(sta) {
  const t = TOWN[sta.key] || TOWN[sta.name] || "", town = t.includes(" · ") ? t : `${t || nice(sta.name)} · Deutschland`;
  const a = trips.filter((x) => x.from === sta).length, e = trips.filter((x) => x.to === sta).length, pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const d = Math.max(0, sta.visits - a - e);
  const sub = [`${sta.visits}× hier gewesen`, a && pl(a, "Abfahrt", "Abfahrten"), e && pl(e, "Ankunft", "Ankünfte"), d && pl(d, "Durchfahrt", "Durchfahrten")].filter(Boolean).join(" · ");
  sthEl.innerHTML = `<h2 class="sh-name">${nice(sta.name)}</h2><p class="sh-land">${town}</p><p class="mono sh-sub">${sub}</p>`;
}
const cv = $("cv"), ov = $("ov"), card = $("card"), prog = $("prog"), read = $("read"), nextEl = $("next"), loadEl = $("load");
const bursts = createBursts();

// ---------------- Kamera (wie auf der Karte) ----------------
const ht = new Halftone(cv, ov, { cell: LOW ? 4.5 : 2.8, maxDpr: LOW ? 1 : 2 });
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
let hyf = 0.56; // Höhe des Bildmittelpunkts (auf dem Handy rückt der Zug über die Karte)
let ox = 0; // Bildversatz: steht die Faktenkarte links, rückt der Zug nach rechts
const sx = (c) => W / 2 + ox + (FOC * c[0]) / c[2];
const sy = (c) => H * hyf - (FOC * c[1]) / c[2];
function resize() {
  // die Navigation bricht auf schmalen Bildschirmen um: Fläche direkt darunter beginnen lassen
  const nav = document.querySelector(".k-nav");
  if (nav) cv.parentElement.style.top = nav.getBoundingClientRect().height + "px";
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
let PX = new Float64Array(512), PY = new Float64Array(512), PZ = new Float64Array(512), QX = new Float64Array(512), QV = new Float64Array(512);
// projiziert alle Punkte eines Netzes; gibt zurück, wie viele hinter der Kamera liegen (große Gebäude wie The Squaire
// am Flughafen ragen oft hinter die Kamera: deren Flächen werden dann an der Nahebene abgeschnitten statt weggelassen)
function projectInto(V) {
  const n = V.length / 3;
  if (PX.length < n) { PX = new Float64Array(n * 2); PY = new Float64Array(n * 2); PZ = new Float64Array(n * 2); QX = new Float64Array(n * 2); QV = new Float64Array(n * 2); }
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const dx = V[3 * i] - cam.tx, dy = V[3 * i + 1] - cam.ty, x1 = dx * cb - dy * sb, vy = dx * sb + dy * cb - Cy, vz = V[3 * i + 2] - cam.tz - Cz, z = vy * sp - vz * cp, v = vy * cp + vz * sp;
    PZ[i] = z; QX[i] = x1; QV[i] = v;
    if (z < NEAR) { bad++; continue; }
    PX[i] = W / 2 + ox + (FOC * x1) / z; PY[i] = H * hyf - (FOC * v) / z;
  }
  return bad;
}
// Fläche als Pfad; mit Punkten hinter der Kamera an der Nahebene abgeschnitten (false: nichts sichtbar)
function facePath(b, ix, clip) {
  b.beginPath();
  if (!clip || ix.every((i) => PZ[i] >= NEAR)) {
    b.moveTo(PX[ix[0]], PY[ix[0]]); for (let k = 1; k < ix.length; k++) b.lineTo(PX[ix[k]], PY[ix[k]]); b.closePath();
    return true;
  }
  let m = 0, p = ix[ix.length - 1];
  const pt = (x, v, z) => { const X = W / 2 + ox + (FOC * x) / z, Y = H * hyf - (FOC * v) / z; if (m++) b.lineTo(X, Y); else b.moveTo(X, Y); };
  for (const c of ix) {
    const pin = PZ[p] >= NEAR, cin = PZ[c] >= NEAR;
    if (pin !== cin) { const k = (NEAR - PZ[p]) / (PZ[c] - PZ[p]); pt(QX[p] + (QX[c] - QX[p]) * k, QV[p] + (QV[c] - QV[p]) * k, NEAR); }
    if (cin) pt(QX[c], QV[c], PZ[c]);
    p = c;
  }
  b.closePath();
  return m >= 3;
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
    t.recs = d.b.filter((rec) => !inHbf(...t.toW(...mid(rec[7])))).map((rec) => { const r = [rec[0], rec[1], rec[2], rec[3], rec[4], rec[5], rec[6], rec[7], []]; r.part = rec[8] === 1; return r; });
    t.st = "ok"; builtN++;
    build();
  }).catch(() => { t.st = "none"; });
  return t.p;
}
// Dächer: flach erfasste Bahnhofsbauten bekommen sonst automatisch eine Bogenhalle. Die gibt es auf dieser Fahrt nur in
// Frankfurt (in OSM flach erfasst); Köln und Lüttich haben ihre Bögen schon in den Daten. Augsburg, Stuttgart, Ulm …
// haben flache Bahnsteigdächer.
const HALLS = [["Frankfurt(Main)Hbf", 0.48], ["Köln Hbf", 0.38]].map(([n, rise]) => ({ w: stations.get(n).w, rise }));
// Frankfurt Hbf wie auf der Karte: die Kacheln haben dort nur einen flachen Umriss. tools/station_city.mjs schneidet den
// Bahnhof mit allen Gebäudeteilen (fünf Bogenhallen, Empfangsgebäude mit Mittelbau und Ecktürmen) aus den Stadtdaten
// der Karte aus; gebaut wird er mit denselben Einstellungen wie dort (SPOT in map.js).
const mid = (o) => { let x = 0, y = 0; const n = o.length / 2; for (let i = 0; i < n; i++) { x += o[2 * i]; y += o[2 * i + 1]; } return [x / n, y / n]; };
const HBF = (await Promise.all([["Frankfurt(Main)Hbf", { rise: 0.48, boost: [{ c: [38, 40], r: 12, h: 27 }, { c: [80, -60], r: 45, h: 24 }] }]].map(async ([key, opts]) => {
  const d = await fetch(`data/route/hbf_${key.replace(/[() ]/g, "_")}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null), s = stations.get(key);
  return d && s && { ...d, opts, s, toW: (x, y) => [s.w[0] + (x / 1000) * s.kx, s.w[1] + y / 1000] };
}))).filter(Boolean);
const inHbf = (X, Y) => HBF.some((h) => Math.hypot(((X - h.s.w[0]) / h.s.kx) * 1000 - h.c[0], (Y - h.s.w[1]) * 1000 - h.c[1]) < h.r);
for (const h of HBF) {
  tiles.set("hbf:" + h.key, { st: "ok", b: [], f: [], w: [], wl: [], r: [], rl: [], ri: 0, near: 9, toW: h.toW, mid: h.toW(...h.c), hbf: h.opts,
    recs: h.b.map((rec) => rec.slice()) });
}
function roofOpts(p) {
  const h = HALLS.find((h) => Math.hypot(p[0] - h.w[0], p[1] - h.w[1]) < 0.6);
  return h ? { rise: h.rise } : { halls: false };
}
// ---------- Bahnhofsdetails: woran man den Bahnhof erkennt ----------
// (Dächer auf Stützen, Bahnsteige, Fassaden: city.js; hier nur nahe den Halten)
let stopW = null;
const nearStop = (p, r) => (stopW ??= FAHRT.stops.map((s) => stations.get(s.name).w)).some((w) => Math.hypot(p[0] - w[0], p[1] - w[1]) < r);
// einzelne Wahrzeichen nach dem echten Vorbild: The Squaire steht auf Stelzen über dem Fernbahnhof Flughafen
const LANDMARKS = [{ at: proj([8.56877, 50.05271]), r: 0.15, minA: 20000, mh: 13, st: 1 }];
function landmark(rec, toW) {
  if (rec[0] < 30) return;
  const p = toW(rec[7][0], rec[7][1]);
  for (const L of LANDMARKS) {
    if (Math.hypot(p[0] - L.at[0], p[1] - L.at[1]) > 0.5) continue;
    const g = axisOf(rec[7]), o = rec[7], n = o.length / 2;
    let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += o[2 * i]; cy += o[2 * i + 1]; }
    const c = toW(cx / n, cy / n);
    if (g.A >= L.minA && Math.hypot(c[0] - L.at[0], c[1] - L.at[1]) < L.r) { rec[1] = L.mh; rec[6] = L.st; }
  }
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
        try { const o = t.hbf ? { ...t.hbf } : roofOpts(t.toW(rec[7][0], rec[7][1])); if (rec.part) { o.keep = true; o.hips = false; } fixHeight(rec, o); landmark(rec, t.toW); const near = nearStop(t.toW(rec[7][0], rec[7][1]), 0.6), cb = near ? canopyBoxes(rec) : null, m = buildMesh(rec, t.toW); m.st = rec[6]; m.barrel = rec[2] === 5;
          if (m.barrel) { const o = rec[7]; m.foot = new Float64Array(o.length); for (let k = 0; k < o.length; k += 2) { const [X, Y] = t.toW(o[k], o[k + 1]); m.foot[k] = X; m.foot[k + 1] = Y; } }
          if (cb) { addBoxes(m, t.toW, cb); m.edge = true; } else if (near && m.st === 1 && rec[2] !== 5) addFacade(m, t.toW); // Hallen (Köln, Lüttich) bleiben, wie sie sind
          t.b.push(m); builtN++; } catch { /* kaputte Geometrie */ }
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
  for (const k of tiles.keys()) if (!keep.has(k) && !k.startsWith("hbf:") && tiles.get(k).st !== "load") tiles.delete(k);
}

// ---------------- Strecke (fest, übers Gleisnetz nachgeroutet) ----------------
const FAHRT = await fetch("data/fahrt.json").then((r) => r.json());
const T = trips.find((t) => t.p.start === FAHRT.start && t.p.ziel === FAHRT.ziel && t.p.datum === FAHRT.datum);
T.pts = [];
for (let i = 0; i < FAHRT.pts.length; i += 2) T.pts.push([FAHRT.pts[i], FAHRT.pts[i + 1]]);
T.cum = [0];
for (let i = 1; i < T.pts.length; i++) T.cum.push(T.cum[i - 1] + Math.hypot(T.pts[i][0] - T.pts[i - 1][0], T.pts[i][1] - T.pts[i - 1][1]));
T.len = T.cum[T.cum.length - 1];
$("trip").textContent = `${dateLabel(T)} · ${short(T.from.name)} → ${short(T.to.name)} · ${nf(T.km)} km`;
let stops = [];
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
const kmOf = (s) => (s / T.len) * T.km; // gezeichnete Länge -> echte Kilometer
// Fahrabschnitte: an jedem Wendepunkt (Kopfbahnhof) beginnt ein neuer; Richtungen nie über eine Wende hinweg messen
const LEGS = [0, ...FAHRT.stops.filter((p) => p.rev !== null).map((p) => p.rev), T.len];
const legOf = (s) => { for (let i = 1; i < LEGS.length; i++) if (s < LEGS[i]) return [LEGS[i - 1], LEGS[i]]; return [LEGS[LEGS.length - 2], T.len]; };
function dirAt(s, look) {
  const [lo, hi] = legOf(s), a = clamp(s - look, lo + 0.001, hi - 0.002), b = clamp(s + look, a + 0.001, hi - 0.001);
  const p = posAt(a), q = posAt(b), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
}

// ---------------- Zug (der ICE der Karte) ----------------
const ICE = buildICE(), TRAIN_KM = (ICE.length * (CAR + GAP)) / 1000, HALF = TRAIN_KM / 2;
// Halte: Zugmitte am Bahnhof; am Kopfbahnhof steht die Spitze am Prellbock, danach fährt der Zug andersherum weiter
// (der ICE hat vorn und hinten einen Triebkopf: er steht nach der Wende genau da, wo er stand)
stops = FAHRT.stops.map((p) => {
  const sta = stations.get(p.name), rev = p.rev;
  const s = rev !== null ? rev - HALF - 0.012 : clamp(p.s, HALF + 0.05, T.len - HALF - 0.03);
  return { sta, name: short(sta.name), s, sOut: rev !== null ? rev + HALF + 0.012 : s, rev, at: clamp(p.s, 0, T.len) };
});
// Strecken unterwegs mit Höchstgeschwindigkeit: von Halt a bis Halt b (Index) oder bis zu einem Punkt dazwischen [lon, lat]
const SPEED_DEF = [
  { a: 0, b: 1, v: null, name: "Stadtausfahrt München", tx: "Raus aus München, neben der S-Bahn bis Pasing." },
  { a: 1, b: 2, v: 230, name: "Ausbaustrecke München – Augsburg", tx: "Seit 2011 mit vier Gleisen. Zwei davon nur für Fernzüge." },
  { a: 2, b: 3, v: 200, name: "Augsburg – Ulm", tx: "Eine der ältesten Strecken in Bayern, aus den 1850ern. Eine neue Strecke ist geplant." },
  { a: 3, b: [9.382, 48.6747], v: 250, name: "Neubaustrecke Wendlingen – Ulm", tx: "Seit Dezember 2022 über die Schwäbische Alb. 8,8 km durch den Boßlertunnel und 85 m hoch über die Filstalbrücke." },
  { a: [9.382, 48.6747], b: 4, v: 160, name: "Durchs Neckartal", tx: "Solange Stuttgart 21 nicht fertig ist, fährt der Zug noch die alte Strecke in den Kopfbahnhof." },
  { a: 4, b: 5, v: 280, name: "Schnellfahrstrecke Mannheim – Stuttgart", tx: "Seit 1991. Zusammen mit Hannover – Würzburg war sie die erste Schnellfahrstrecke in Deutschland." },
  { a: 5, b: 6, v: 200, name: "Riedbahn", tx: "2024 fünf Monate gesperrt und komplett erneuert. Als erste Strecke überhaupt." },
  { a: 6, b: 7, v: null, name: "Über Niederrad zum Flughafen", tx: "Raus aus dem Kopfbahnhof, über den Main und am Stadion vorbei." },
  { a: 7, b: 8, v: 300, name: "Schnellfahrstrecke Köln – Rhein/Main", tx: "Seit 2002. Bis zu 40 Promille Steigung, so steil wie bei keiner anderen Schnellfahrstrecke in Deutschland." },
  { a: 8, b: [6.483, 50.809], v: 250, name: "Ausbaustrecke Köln – Düren", tx: "Neben den S-Bahn-Gleisen, ausgebaut für 250 km/h." },
  { a: [6.483, 50.809], b: 9, v: 160, name: "Düren – Aachen", tx: "Die alte Strecke über Eschweiler. Ab hier geht’s wieder langsamer." },
  { a: 9, b: 10, v: 260, name: "HSL 3 nach Lüttich", tx: "Belgiens Schnellfahrstrecke Richtung Deutschland, seit 2009. Im Soumagne-Tunnel (6,5 km, der längste in Belgien) sind nur 200 km/h erlaubt." },
  { a: 10, b: 11, v: 300, name: "HSL 2 Lüttich – Löwen", tx: "Seit 2002. Ab Löwen fahren wir auf der alten Strecke weiter nach Brüssel." },
  { a: 11, b: 12, v: null, name: "Nord-Süd-Verbindung", tx: "Sechs Gleise quer unter der Brüsseler Innenstadt. Gibt es seit 1952." },
  { a: 12, b: 13, v: 300, name: "HSL 1 und LGV Nord", tx: "Seit 1997 von Brüssel bis zur Grenze, dann weiter auf der französischen LGV Nord bis Lille." },
];
function sNear(ll, s0, s1) {
  const w = proj(ll); let best = s0, bd = Infinity;
  for (let i = 0; i < T.pts.length; i++) { if (T.cum[i] < s0 || T.cum[i] > s1) continue; const d = Math.hypot(T.pts[i][0] - w[0], T.pts[i][1] - w[1]); if (d < bd) { bd = d; best = T.cum[i]; } }
  return best;
}
const SPEED = SPEED_DEF.map((d, i) => {
  const ja = typeof d.a === "number" ? d.a : SPEED_DEF[i - 1].a, jb = typeof d.b === "number" ? d.b : SPEED_DEF[i + 1].b;
  const s0 = typeof d.a === "number" ? stops[d.a].at : sNear(d.a, stops[ja].at, stops[jb].at);
  const s1 = typeof d.b === "number" ? stops[d.b].at : sNear(d.b, stops[ja].at, stops[jb].at);
  return { ...d, s0, s1 };
});
const speedAt = (s) => SPEED.find((x) => s >= x.s0 && s < x.s1) || null;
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
let fk = 0; // wie weit die Kamera aufgestiegen ist (0 = beim Zug, 1 = hoch über der Karte)
// scharfe Linien der Bahnhofsgebäude am Halt (auf der oberen Ebene, wie auf der Karte)
let sketchF = [];
function drawSketch(o) {
  if (!sketchF.length) return;
  // nicht in den Bereich, in dem das Raster für den Text ausläuft (dort ist kein Bahnhof zu sehen)
  const xMin = wash.k > 0.3 && W >= 900 ? wash.x + 80 : -Infinity;
  const vis = sketchF.filter((sk) => { for (let k = 0; k < sk.pts.length; k += 2) if (sk.pts[k] < xMin) return false; return true; });
  if (!vis.length) return;
  o.strokeStyle = "#111";
  for (const pass of [true, false]) { // erst die Wände (zart), dann Dächer und Linien kräftiger
    o.globalAlpha = pass ? 0.35 : 0.8; o.lineWidth = pass ? 0.8 : 1.1; o.beginPath();
    for (const sk of vis) { if (sk.wall !== pass) continue; const p = sk.pts; o.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) o.lineTo(p[k], p[k + 1]); o.closePath(); }
    o.stroke();
    o.globalAlpha = pass ? 0.25 : 0.55; o.lineWidth = 0.8; o.beginPath();
    for (const sk of vis) { if (sk.wall !== pass || !sk.ln) continue; const l = sk.ln; for (let k = 0; k < l.length; k += 4) { o.moveTo(l[k], l[k + 1]); o.lineTo(l[k + 2], l[k + 3]); } }
    o.stroke();
  }
  o.globalAlpha = 1;
}
function drawScene(b, sHead) {
  b.lineJoin = b.lineCap = "round";
  sketchF = [];
  // von oben nur noch die Linie der Strecke (scharfe Ebene); Boden und Häuser blenden aus
  const gA = 1 - sm(fk * 1.5);
  b.globalAlpha = gA;
  const vis = gA > 0.02 ? [...tiles.values()].filter((t) => t.st === "ok") : [];
  // Wald: dunkle Flächen; Wasser: hell mit Rand; Flüsse
  b.fillStyle = gray(0.16);
  b.beginPath(); for (const t of vis) for (const g of t.f) pathPoly(b, g); b.fill();
  b.fillStyle = gray(0.07);
  b.beginPath(); for (const t of vis) for (const g of t.w) pathPoly(b, g); b.fill();
  b.strokeStyle = gray(0.12); b.lineWidth = 3;
  b.beginPath(); for (const t of vis) for (const g of t.wl) pathLine(b, g); b.stroke();
  // Straßen und andere Gleise
  b.strokeStyle = gray(0.16); b.lineWidth = 6;
  b.beginPath(); for (const t of vis) for (const r of t.r) if (r.cls >= 2) pathLine(b, r.g); b.stroke();
  b.lineWidth = 3;
  b.beginPath(); for (const t of vis) for (const r of t.r) if (r.cls < 2) pathLine(b, r.g); b.stroke();
  b.strokeStyle = gray(0.42); b.lineWidth = 1.6;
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
      if (c[2] > 3.6 || c[2] < NEAR - bd.rad) continue;
      if (c[2] < 0.05 + bd.rad * 0.5) { list.push([bd, Math.max(c[2], 0.01)]); continue; } // nah und groß: ohne Bildschirmtest
      const X = sx(c), Y = sy(c), pr = ((bd.rad + bd.h) * FOC) / c[2];
      if (X + pr < 0 || X - pr > W || Y + pr < 0 || Y - pr > H || pr < (LOW ? 3 : 1.6)) continue;
      list.push([bd, c[2]]);
    }
  }
  const tr = trainFaces(sHead), tp = posAt(sHead - TRAIN_KM / 2);
  list.push([null, cs(tp[0], tp[1], 0)[2]]);
  list.sort((p, q) => q[1] - p[1]);
  const stopPts = stops.map((p) => posAt(p.at));
  const trPts = [0, 0.25, 0.5, 0.75, 1].map((k) => posAt(clamp(sHead - TRAIN_KM * k, 0, T.len)));
  // Dächer über dem Zug: erst halb durchsichtig die Flächen, dann der Zug, dann nur noch
  // die Kanten darüber. So steht der Zug sichtbar unter dem Dach (Frankfurt, Köln, Stuttgart)
  // (Bogenhallen genau über den Grundriss, sonst würden alle Hallen nebeneinander durchsichtig)
  const inFoot = (g, x, y) => { let c = false; for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2) if ((g[i + 1] > y) !== (g[j + 1] > y) && x < ((g[j] - g[i]) * (y - g[i + 1])) / (g[j + 1] - g[i + 1]) + g[i]) c = !c; return c; };
  const isOver = (bd) => bd.foot ? trPts.some((p) => inFoot(bd.foot, p[0], p[1])) : trPts.some((p) => Math.hypot(bd.c[0] - p[0], bd.c[1] - p[1]) < bd.rad);
  const overNear = [];
  const drawB = (bd, z, mode) => {
    const bad = projectInto(bd.V);
    if (bad * 3 === bd.V.length) return;
    if (bd.isSt === undefined) bd.isSt = bd.st === 1 && stopPts.some((p) => Math.hypot(bd.c[0] - p[0], bd.c[1] - p[1]) < 0.45);
    const isSt = bd.isSt, fade = fog(z), faces = [];
    for (const f of bd.F) {
      const i0 = f.i[0], n = f.n, V = bd.V;
      if (f.kind === 2 ? camZ < V[3 * i0 + 2] : n[0] * (camX - V[3 * i0]) + n[1] * (camY - V[3 * i0 + 1]) + n[2] * (camZ - V[3 * i0 + 2]) <= 0) continue;
      let d = 0; for (const i of f.i) d += PZ[i];
      faces.push([f, (f.kind === 0 ? 1e6 : 0) + d / f.i.length]);
    }
    faces.sort((p, q) => q[1] - p[1]);
    b.globalAlpha = mode === "fill" ? gA * 0.45 : mode === "edges" ? gA * 0.85 : gA;
    for (const [f] of faces) {
      const lam = Math.max(0, f.n[0] * LIGHT[0] + f.n[1] * LIGHT[1] + f.n[2] * LIGHT[2]);
      let ink = f.kind === 0 ? 0.62 - 0.42 * lam : 0.22 - 0.14 * lam;
      ink = isSt ? Math.min(0.85, ink * 1.15 + 0.06) : bd.edge && f.kind === 2 ? 0.2 + 0.06 * (1 - lam) : ink * 0.62;
      if (!facePath(b, f.i, bad)) continue;
      // Bogenhallen (Frankfurt, Köln): kräftiger schattiert, damit man die Wölbung sieht, nur feine helle Rippen
      // zwischen den Streifen. Über dem Zug liegt das Dach als dünner Schleier statt als dunkles Gitter.
      // Bogenhallen über dem Zug: durchscheinend (Schleier und feine Kanten); sonst wie auf der Karte im Bahnhofsstil
      // (kräftige Fläche, helle Kanten zwischen den Dachstreifen, Rippen und Sprossen)
      if (bd.barrel && f.kind !== 0 && mode !== "full") {
        const vi = (0.24 + 0.5 * (1 - lam) ** 1.2) * fade;
        if (mode === "edges") { b.globalAlpha = gA * 0.32; b.fillStyle = gray(vi); b.fill(); b.globalAlpha = gA * 0.85; continue; }
        b.fillStyle = gray(vi); b.fill();
        b.strokeStyle = gray(Math.max(0, vi - 0.14)); b.lineWidth = 0.9; b.stroke();
        continue;
      }
      if (mode === "edges") {
        b.strokeStyle = gray(0.7 * fade); b.lineWidth = 1.6; b.stroke();
        if (isSt && f.lines) { b.lineWidth = 1; b.beginPath(); for (const [p, q] of f.lines) { if (bad && (PZ[p] < NEAR || PZ[q] < NEAR)) continue; b.moveTo(PX[p], PY[p]); b.lineTo(PX[q], PY[q]); } b.stroke(); }
        continue;
      }
      b.fillStyle = gray(ink * fade); b.fill();
      if (isSt && mode === "full" && !st.plan && !(f.kind === 0 && (bd.st === 2 || f.low !== undefined))) {
        const pts = new Float32Array(f.i.length * 2);
        f.i.forEach((i, k) => { pts[2 * k] = PX[i]; pts[2 * k + 1] = PY[i]; });
        let ln = null;
        if (f.lines) { ln = new Float32Array(f.lines.length * 4); f.lines.forEach(([p, q], k) => { ln[4 * k] = PX[p]; ln[4 * k + 1] = PY[p]; ln[4 * k + 2] = PX[q]; ln[4 * k + 3] = PY[q]; }); }
        if (!bad) sketchF.push({ wall: f.kind === 0, pts, ln });
      }
      if (bd.edge && z < 1.6) { b.strokeStyle = gray(Math.min(1, ink + 0.3)); b.lineWidth = 1.2; b.stroke(); }
      if (isSt) {
        b.strokeStyle = gray(Math.min(1, ink + 0.35)); b.lineWidth = 2; b.stroke();
        if (f.lines) { b.strokeStyle = gray(ink > 0.45 ? ink - 0.42 : Math.min(1, ink + 0.5)); b.lineWidth = 1.3; b.beginPath(); for (const [p, q] of f.lines) { if (bad && (PZ[p] < NEAR || PZ[q] < NEAR)) continue; b.moveTo(PX[p], PY[p]); b.lineTo(PX[q], PY[q]); } b.stroke(); }
      }
    }
  };
  for (const [bd, z] of list) if (bd && isOver(bd)) overNear.push([bd, z]);
  for (const [bd, z] of list) {
    if (!bd) {
      for (const [o, oz] of overNear) drawB(o, oz, "fill");
      b.globalAlpha = 1; drawTrain(b, tr);
      continue;
    }
    if (isOver(bd)) continue;
    drawB(bd, z, "full");
  }
  for (const [o, oz] of overNear) drawB(o, oz, "edges");
  b.globalAlpha = 1;
  // Platz für die Zahl: das Raster läuft zur Textseite hin aus (Punkte werden kleiner bis zum Papier)
  if (wash.k > 0.003) {
    const { k, x, y } = wash, gr = W >= 900 ? b.createLinearGradient(x + 16, 0, x + Math.min(340, W * 0.26), 0) : b.createLinearGradient(0, y - 6, 0, y - 170);
    gr.addColorStop(0, `rgba(255,255,255,${k})`); gr.addColorStop(0.55, `rgba(255,255,255,${0.45 * k})`); gr.addColorStop(1, "rgba(255,255,255,0)");
    b.fillStyle = gr;
    if (W >= 900) b.fillRect(-10, -10, x + Math.min(340, W * 0.26) + 10, H + 20);
    else b.fillRect(-10, y - 170, W + 20, H - y + 190);
  }
}
// Auswaschung hinter dem Text: k (0..1), x = rechte Kante des Texts (Desktop), y = Oberkante (Handy)
const wash = { k: 0, x: 0, y: 0 };

// Ländergrenzen (wie auf der Karte), für den Blick von oben
let borders = [];
fetch("data/borders.json").then((r) => (r.ok ? r.json() : [])).then((arr) => {
  borders = arr.map((a) => { const g = new Float64Array(a.length); for (let i = 0; i < a.length; i += 2) { const [x, y] = proj([a[i], a[i + 1]]); g[i] = x; g[i + 1] = y; } return g; });
}).catch(() => {});
const TG = Float64Array.from(T.pts.flat());
// Linien auf den Bildschirm zugeschnitten: Stücke weit außerhalb (beim Sinken der Kamera Millionen Pixel lang)
// ließen den Browser sonst jede Strichelung und Kante mitrechnen; das war das Ruckeln im Flug
// seg(ax, ay, bx, by, neu): sichtbares Stück; neu = die Linie war davor unterbrochen
function clipSegs(g, seg) {
  const x0 = -40, y0 = -40, x1 = W + 40, y1 = H + 40;
  let has = false, pX = 0, pY = 0, pen = false, t0 = 0, t1 = 1;
  const clip = (p, q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } return true; };
  for (let i = 0; i < g.length; i += 2) {
    const c = cs(g[i], g[i + 1], 0);
    if (c[2] < NEAR) { has = pen = false; continue; }
    const X = sx(c), Y = sy(c);
    if (has) {
      // Strecke (pX,pY)-(X,Y) aufs Rechteck schneiden (Liang-Barsky)
      t0 = 0; t1 = 1; const dx = X - pX, dy = Y - pY;
      if (clip(-dx, pX - x0) && clip(dx, x1 - pX) && clip(-dy, pY - y0) && clip(dy, y1 - pY)) {
        seg(pX + dx * t0, pY + dy * t0, pX + dx * t1, pY + dy * t1, !pen || t0 > 0);
        pen = t1 === 1;
      } else pen = false;
    }
    pX = X; pY = Y; has = true;
  }
}
function lineTo(o, g) {
  clipSegs(g, (ax, ay, bx, by, neu) => { if (neu) o.moveTo(ax, ay); o.lineTo(bx, by); });
}
// gepunktet, aber selbst gesetzt: setLineDash auf langen Linien ließ den Browser bis zu 0,4 s hängen
function dotsTo(o, g, gap = 6, r = 1.1) {
  let rest = 0;
  clipSegs(g, (ax, ay, bx, by, neu) => {
    if (neu) rest = 0;
    const L = Math.hypot(bx - ax, by - ay);
    for (let d = rest; d < L; d += gap) { const k = d / L; o.rect(ax + (bx - ax) * k - r, ay + (by - ay) * k - r, 2 * r, 2 * r); }
    rest = (rest - L) % gap; if (rest < 0) rest += gap;
  });
}
// Scharfe Ebene: von oben Grenzen, die ganze Strecke und der Zug als Punkt; Namen der Bahnhöfe, der nächste schwarz
function drawMap(o, s) {
  const k = sm((fk - 0.15) / 0.5);
  if (k <= 0.01) return;
  o.lineJoin = o.lineCap = "round";
  o.globalAlpha = 0.3 * k; o.strokeStyle = "#111"; o.lineWidth = 0.8;
  o.beginPath(); for (const g of borders) lineTo(o, g); o.stroke();
  // meine anderen Fahrten blass (das Netz, wie auf der Karte)
  o.globalAlpha = 0.16 * k; o.lineWidth = 1.2;
  o.beginPath(); for (const t of trips) if (t !== T) lineTo(o, t.g); o.stroke();
  // gefahrener Teil durchgezogen, der Rest gepunktet
  let i = 1; while (i < T.pts.length - 1 && T.cum[i] < s) i++;
  const p = posAt(s), c = cs(p[0], p[1], 0);
  const done = new Float64Array(i * 2 + 2); done.set(TG.subarray(0, i * 2)); done[i * 2] = p[0]; done[i * 2 + 1] = p[1];
  const rest = new Float64Array(TG.length - i * 2 + 2); rest[0] = p[0]; rest[1] = p[1]; rest.set(TG.subarray(i * 2), 2);
  o.globalAlpha = k; o.lineWidth = 2;
  o.beginPath(); lineTo(o, done); o.stroke();
  o.fillStyle = "#111"; o.beginPath(); dotsTo(o, rest); o.fill();
  if (c[2] > NEAR) {
    o.globalAlpha = sm((fk - 0.35) / 0.4);
    o.fillStyle = "#111"; o.strokeStyle = "#fff"; o.lineWidth = 3;
    o.beginPath(); o.arc(sx(c), sy(c), 6, 0, Math.PI * 2); o.stroke(); o.fill();
  }
  o.globalAlpha = 1;
}
function drawLabels(o, nextIdx) {
  o.textAlign = "center"; o.textBaseline = "middle";
  const far = Math.max(7, cam.dist * 3.5);
  stops.forEach((p, j) => {
    const w = posAt(p.at), c0 = cs(w[0], w[1], 0), c1 = cs(w[0], w[1], 0.11 * Math.max(1, cam.dist / 0.2) ** 0.5);
    if (c0[2] < 0.05 || c0[2] > far) return;
    const X = sx(c1), Y = sy(c1), X0 = sx(c0), Y0 = sy(c0), next = j === nextIdx;
    // außerhalb des Bildes nichts zeichnen (die Hinweislinie wäre sonst beim Sinken der Kamera riesig lang)
    if (X < -150 || X > W + 150 || Y < -60 || Y > H + 60 || Math.abs(Y0 - Y) > H) return;
    // hinter dem Text der Zahl ausblenden
    const behind = wash.k * (W >= 900 ? clamp((wash.x + 90 - X) / 120, 0, 1) : clamp((Y - wash.y + 60) / 100, 0, 1));
    if (behind > 0.97) return;
    o.globalAlpha = (next ? 1 : clamp(1.2 - c0[2] / (far * 0.85), 0.3, 1)) * (1 - behind);
    o.fillStyle = "#111"; o.beginPath();
    const L = Math.hypot(X - X0, Y + 12 - Y0);
    for (let d = 0; d < L; d += 5) { const k = d / L; o.rect(X0 + (X - X0) * k - 0.5, Y0 + (Y + 12 - Y0) * k - 1, 1, 2); }
    o.fill();
    o.font = `500 ${next ? 12 : 11}px "IBM Plex Mono", ui-monospace, monospace`;
    const tw = o.measureText(p.name).width + 20;
    o.fillStyle = next ? "#111" : "rgba(255,255,255,.95)";
    o.beginPath(); o.roundRect(X - tw / 2, Y - 12, tw, 24, 12); o.fill();
    if (!next) { o.strokeStyle = "rgba(0,0,0,.14)"; o.stroke(); }
    o.fillStyle = next ? "#fff" : "#111"; o.fillText(p.name, X, Y + 0.5);
    o.globalAlpha = 1;
  });
}

// ---------------- Zahlen aus dem Jahr (feste Reihenfolge, nicht über die laufende Fahrt) ----------------
const MONTHS_L = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const byDep = [...trips].sort((a, b) => a.p.abfahrt.localeCompare(b.p.abfahrt));
const byArr = [...trips].sort((a, b) => b.p.ankunft.localeCompare(a.p.ankunft));
const used = Object.keys(S.months).map(Number), empty = MONTHS_L.filter((_, i) => !used.includes(i));
const busiest = Object.entries(S.months).sort((a, b) => b[1].n - a[1].n)[0];
const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"], WEEK = [...DAYS.slice(1), DAYS[0]];
const dayCount = {}; trips.forEach((t) => { const d = DAYS[new Date(t.t0).getDay()]; dayCount[d] = (dayCount[d] || 0) + 1; });
const topDay = Object.entries(dayCount).sort((a, b) => b[1] - a[1])[0];
const topDays = WEEK.filter((d) => dayCount[d] === topDay[1]); // bei Gleichstand alle
const halts = trips.reduce((a, t) => a + t.p.halte.length - 2, 0);
const FAST = fastLines(trips), L300 = FAST.lines.filter((L) => L.v >= 300);
const tripRow = (t, v, text, hl) => ({ label: `${short(t.from.name)} → ${short(t.to.name)}`, v, text, hl });
const monthRows = (val, txt) => {
  const e = Object.entries(S.months).sort((a, b) => a[0] - b[0]), mx = Math.max(...e.map(([, o]) => val(o)));
  return e.map(([m, o]) => ({ label: MONTHS_L[m], v: val(o), text: txt(val(o)), hl: val(o) === mx }));
};
// n: Zahl (zählt hoch), big: Text statt Zahl, rows: kleines Balkendiagramm dazu
// Feste Reihenfolge, eine Zahl je Halt, als kleine Geschichte: erst worum es geht (das Bahnjahr), dann warum (Pendeln),
// dann wie sich das Jahr verteilt; wo es passt, gehört die Zahl zum Bahnhof (Frankfurt: Lieblingsbahnhof, Flughafen:
// CO₂ gegenüber dem Flugzeug, Köln: nach der 300-km/h-Strecke, Aachen: an der Grenze), am Ende einmal um die Erde.
const F = {
  jahr: { k: "Mein Bahnjahr 2026", n: S.km, u: "km", tx: `bin ich dieses Jahr Fernzug gefahren. In ${S.n} Fahrten. Das ist weiter als von Frankfurt nach New York.`,
    rows: () => [{ label: "Mein Bahnjahr", v: S.km, text: nf(S.km) + " km", hl: 1 }, { label: "Frankfurt – New York", v: 6200, text: "6.200 km" }, { label: "Sylt – Zugspitze", v: 876, text: "876 km" }] },
  pendeln: { k: "Warum so viel?", n: S.pendel.length, u: "× gependelt", tx: "zwischen Frankfurt und München, also zwischen Uni und Zuhause. Das war fast jede zweite Fahrt.",
    rows: () => S.pendel.map((t) => ({ label: `${dateLabel(t)} · ${short(t.from.name)} →`, v: t.minutes, text: hm(t.minutes) })) },
  zeit: { k: "Zeit im Zug", n: S.hours, dec: 1, u: "h", tx: "Alles zusammen sind das zweieinhalb Tage am Stück im Zug. Da passen locker 30 Kinofilme rein.",
    rows: () => monthRows((o) => o.min / 60, (v) => nf(v, 1) + " h") },
  schnitt: { k: "Ø pro Fahrt", n: S.km / S.n, u: "km", tx: `in ${hm(S.min / S.n)}. So lang dauert eine Fahrt bei mir im Schnitt.` },
  monat: { k: "Reisemonat", big: MONTHS_L[busiest[0]], tx: `${busiest[1].n} Fahrten in einem Monat. In keinem anderen bin ich öfter gefahren.`,
    rows: () => monthRows((o) => o.n, (v) => `${v} ${v === 1 ? "Fahrt" : "Fahrten"}`) },
  pause: { k: "Pause", n: empty.length, u: "Monate", tx: `ganz ohne Fernzug: ${empty.join(", ")}.` },
  lieblings: { k: "Lieblingsbahnhof", n: S.topSt[0].visits, u: "×", tx: `${short(S.topSt[0].name)} Hbf, also genau hier. Hier war ich einfach am häufigsten.`,
    rows: () => S.topSt.slice(0, 5).map((s, i) => ({ label: short(s.name), v: s.visits, text: s.visits + "×", hl: i === 0 })) },
  co2: { k: "CO₂ gespart", n: S.co2.auto - S.co2.zug, u: "kg", tx: "weniger als mit dem Auto, übers ganze Jahr gerechnet. Mit dem Flieger wär’s mehr als zehnmal so viel gewesen wie mit dem Zug.",
    rows: () => [{ label: "Flugzeug", v: S.co2.flug, text: nf(S.co2.flug) + " kg" }, { label: "Auto", v: S.co2.auto, text: nf(S.co2.auto) + " kg" }, { label: "Fernzug", v: S.co2.zug, text: nf(S.co2.zug) + " kg", hl: 1 }] },
  t300: { k: "Tempo 300", n: FAST.at300.length, u: `von ${S.n}`, tx: "Fahrten gingen über eine Strecke, auf der 300 km/h erlaubt sind. So wie eben von Frankfurt nach Köln. Am häufigsten war das Nürnberg – Ingolstadt.",
    rows: () => L300.map((L, i) => ({ label: L.name, v: L.trips.length, text: L.trips.length + "×", hl: i === 0 })) },
  laender: { k: "Bahnhöfe", n: S.nSt, tx: "verschiedene Bahnhöfe, in vier Ländern: Deutschland, Österreich, Belgien und Frankreich. Hinter Aachen fahren wir über die Grenze." },
  hsl: { k: "Schnellfahrstrecken", n: FAST.lines.length, tx: "verschiedene Schnellfahrstrecken (ab 250 km/h) bin ich gefahren. In Deutschland, Belgien und Frankreich.",
    rows: () => FAST.lines.map((L) => ({ label: L.name, v: L.v, text: L.v + " km/h", hl: L.v >= 300 })) },
  halte: { k: "Zwischenhalte", n: halts, tx: "Mal hat mein Zug unterwegs gehalten, ohne dass ich ein- oder ausgestiegen bin. Brüssel-Nord ist so einer." },
  spaet: { k: "Spät dran", big: byArr[0].p.ankunft, u: "Uhr", tx: `Meine späteste Ankunft dieses Jahr: ${byArr[0].label}.` },
  erde: { k: "Einmal um die Welt?", n: (S.km / 40075) * 100, u: "%", tx: "des Wegs um die Erde, nur auf Schienen. Und hier in Lille ist meine längste Fahrt zu Ende.",
    rows: () => [{ label: "Einmal um die Erde", v: 40075, text: "40.075 km" }, { label: "Mein Bahnjahr", v: S.km, text: nf(S.km) + " km", hl: 1 }] },
  // Reserve, falls die Fahrt einmal mehr Halte hat
  frueh: { k: "Früh dran", big: byDep[0].p.abfahrt, u: "Uhr", tx: `Meine früheste Abfahrt: ${byDep[0].label}, am Morgen nach dem Karneval.` },
  tempo: { k: "Schnellste Fahrt", n: S.byKmh[0].kmh, u: "km/h", tx: `im Schnitt, ${S.byKmh[0].label}. Mit allen Halten.`,
    rows: () => S.byKmh.slice(0, 5).map((t, i) => tripRow(t, t.kmh, nf(t.kmh) + " km/h", i === 0)) },
  tag: { k: topDays.length > 1 ? "Lieblingstage" : "Lieblingstag", big: topDays.length > 1 ? topDays.map((d) => d.slice(0, 2)).join(" + ") : topDays[0],
    tx: topDays.length > 1 ? `Je ${topDay[1]} meiner ${S.n} Fahrten gingen an einem ${topDays.join(" oder ")} los.` : `${topDay[1]} meiner ${S.n} Fahrten gingen an einem ${topDay[0]} los.`,
    rows: () => WEEK.filter((d) => dayCount[d]).map((d) => ({ label: d, v: dayCount[d], text: dayCount[d] + "×", hl: dayCount[d] === topDay[1] })) },
};
// München, Pasing, Augsburg, Ulm, Stuttgart, Mannheim, Frankfurt, Flughafen, Köln, Aachen, Lüttich, Brüssel-Nord, -Midi, Lille
const ORDER = ["jahr", "pendeln", "zeit", "schnitt", "monat", "pause", "lieblings", "co2", "t300", "laender", "hsl", "halte", "tempo", "erde"];
const RESERVE = ["frueh", "spaet", "tag"];
// eine Zahl je Halt; die letzte (einmal um die Erde) gehört immer an die Endstation
const factsFor = (n) => { const a = [...ORDER.slice(0, -1), ...RESERVE].slice(0, n - 1); return [...a, ORDER[ORDER.length - 1]].map((k) => F[k]); };
let facts = [];
function factHTML(f) {
  const num = f.n !== undefined ? `<span class="num" data-n="${f.n}" data-dec="${f.dec || 0}">0</span>` : `<span class="num">${f.big}</span>`;
  return `<p class="fh-k mono">${f.k}</p><div class="fh-big">${num}${f.u ? `<small>${f.u}</small>` : ""}</div><p class="fh-tx">${f.tx}</p>${f.rows ? `<div class="fh-vis">${barsHTML(f.rows())}</div>` : ""}`;
}
function countUp(el) {
  const to = +el.dataset.n, dec = +el.dataset.dec, t0 = performance.now();
  const f = (now) => { const k = Math.min(1, (now - t0) / 1100), e = 1 - (1 - k) ** 3; el.textContent = nf(to * e, dec); if (k < 1 && el.isConnected) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}

// ---------------- Ablauf ----------------
const st = { j: 0, s: 0, plan: null, pt0: 0, intro: false };
const clock = (s) => { const d = new Date(T.t0 + (T.t1 - T.t0) * clamp(s / T.len, 0, 1)); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function showNext(txt) {
  if (!txt) { nextEl.classList.remove("on"); return; }
  $("nk").textContent = txt[0]; $("nb").textContent = txt[1];
  nextEl.classList.add("on");
}
// Halte-Punkte unten: zu dicht liegende Punkte (München/Pasing, Brüssel-Nord/-Midi) so weit auseinanderrücken, dass
// jeder einzeln anklickbar ist (mindestens 22 px), die Reihenfolge bleibt
function spreadDots() {
  const bs = [...prog.querySelectorAll("button")], wpx = prog.clientWidth, GAP = 22;
  if (!bs.length || !wpx) return;
  const x = stops.map((p) => (p.s / T.len) * wpx);
  for (let i = 1; i < x.length; i++) x[i] = Math.max(x[i], x[i - 1] + GAP);
  x[x.length - 1] = Math.min(x[x.length - 1], wpx);
  for (let i = x.length - 2; i >= 0; i--) x[i] = Math.min(x[i], x[i + 1] - GAP);
  bs.forEach((b, i) => { b.style.left = x[i] + "px"; b.classList.toggle("edge-l", x[i] < 80); b.classList.toggle("edge-r", x[i] > wpx - 80); });
}
addEventListener("resize", spreadDots);
// Die Zahlenkarte darf nie aus dem Bild ragen: mit der Endzahl messen und bei Bedarf kleiner zoomen
function fitCard() {
  card.style.zoom = 1;
  card.style.top = card.style.left = card.style.bottom = "";
  const num = card.querySelector(".num[data-n]"), keep = num && num.textContent;
  if (num) num.textContent = nf(+num.dataset.n, +num.dataset.dec);
  const r = card.getBoundingClientRect(), f = cv.getBoundingClientRect();
  const mobile = W < 900;
  const availH = mobile ? f.height * 0.62 : f.bottom - r.top - 70; // unten: Leiste mit den Halten
  const big = card.querySelector(".fh-big");
  // Breite der großen Zeile selbst messen (sie bricht nie um und läuft sonst unbemerkt über den Rand)
  let needW = r.width;
  if (big) { big.style.display = 'inline-block'; needW = Math.max(needW, big.getBoundingClientRect().width); big.style.display = ''; }
  const k = Math.min(1, availH / card.scrollHeight, (mobile ? r.width : Math.min(f.width * 0.5, r.width + 40)) / needW);
  if (num) num.textContent = keep;
  const z = k < 1 ? Math.max(0.5, k * 0.98) : 1;
  // zoom verkleinert auch die Abstände (top/left/bottom): ausgleichen, sonst rutscht die Karte unter die Pillen oben
  if (z < 1) {
    const cs = getComputedStyle(card);
    for (const side of ["top", "left", "bottom"]) if (cs[side] !== "auto" && card.style[side] === "") { const v = parseFloat(cs[side]); if (isFinite(v)) card.style[side] = v / z + "px"; }
  }
  card.style.zoom = z;
}
addEventListener("resize", () => { if (card.classList.contains("on")) fitCard(); });
let cardGen = 0;
// am Halt: was als Nächstes kommt (die Strecke ab hier)
function teaser(j) {
  const x = SPEED.find((x) => Math.abs(x.s0 - stops[j].at) < 0.5 && x.v);
  return x ? `<p class="fh-line mono">Als Nächstes · <b>bis ${x.v} km/h</b> · ${x.name}</p>` : "";
}
// unterwegs: Höchstgeschwindigkeit der Strecke, auf der der Zug gerade fährt
let spdCur = null;
function showSpeed(x) {
  const el = $("spd");
  if (x === spdCur) return;
  spdCur = x;
  if (!x) { el.classList.remove("on"); return; }
  $("spv").textContent = x.v ?? ""; el.classList.toggle("nov", !x.v);
  $("spn").textContent = x.name; $("spt").textContent = x.tx;
  el.classList.remove("on", "flip"); void el.offsetWidth; el.classList.add("on", "flip");
}
function showCard(j) {
  const n = stops.length, last = j === n - 1, p = stops[j], my = ++cardGen;
  const time = j === 0 ? T.p.abfahrt : last ? T.p.ankunft : clock(p.s);
  stationHead(p.sta);
  const kick = j === 0 ? `Abfahrt · ${p.name}` : last ? `Endstation · ${p.name}` : `Halt ${j} von ${n - 2} · ${p.name}`;
  card.innerHTML = `<div class="fh-top mono"><span>${kick} · ${time} Uhr</span><span>${j + 1} / ${n}</span></div>${factHTML(facts[j])}
    ${teaser(j)}<div class="fh-row">${last ? `<a class="pill dark" href="${MAP_URL}">Alle Fahrten auf der Karte ▸</a><button class="pill" id="again">Nochmal von vorn</button>` : `<button class="pill dark" id="go">${j === 0 ? "Losfahren" : "Weiterfahren"} ▸</button><span class="fh-hint mono">Leertaste</span>`}</div>`;
  card.classList.remove("on"); fitCard(); void card.offsetWidth; card.classList.add("on");
  const g = $("go"); if (g) g.onclick = depart;
  const a = $("again"); if (a) a.onclick = rewind;
  // erst die Zahl, dann die Balken, dann Funken
  setTimeout(() => { if (my !== cardGen) return; const num = card.querySelector(".num[data-n]"); if (num) countUp(num); }, 260);
  setTimeout(() => { if (my !== cardGen) return; const v = card.querySelector(".fh-vis"); if (v) v.classList.add("go"); }, 700);
  setTimeout(() => {
    if (my !== cardGen || !card.classList.contains("on")) return;
    const big = card.querySelector(".fh-big");
    bursts.at(big, { corner: "tr", size: 1.25, sats: 3 });
    setTimeout(() => bursts.at(big, { corner: "r", dx: 50, dy: 24, size: 0.75 }), 600);
  }, 1250);
}
// Übergang zwischen zwei Halten: die Kamera steigt auf, fliegt über die Karte und sinkt beim nächsten Bahnhof wieder
// zum Zug. Der Zug ist im Bild immer gleich schnell: je höher die Kamera, desto mehr Strecke schafft er.
function makePlan(a, b, o = {}) {
  const L = b - a, D = Math.abs(L), dur = o.dur || 2.1 * (2.6 + 0.95 * Math.log(1 + D / 1.5)) /* länger: Zeit zum Lesen unterwegs */, H = Math.log(clamp(D * 0.38, 0.2, o.top || 55) / 0.2);
  const bump = (u) => sm((u - 0.13) / 0.3) * sm((0.87 - u) / 0.3);
  const env = (u) => sm(u / 0.15) * sm((1 - u) / 0.2);
  const N = 400, F = new Float64Array(N + 1);
  for (let i = 1; i <= N; i++) { const u = (i - 0.5) / N; F[i] = F[i - 1] + Math.exp(H * bump(u)) * env(u); }
  const sAt = (u) => { const x = clamp(u, 0, 1) * N, i = Math.min(N - 1, Math.floor(x)); return a + (L * (F[i] + (F[i + 1] - F[i]) * (x - i))) / F[N]; };
  return { a, b, dur, pre: 0, h: 0, sAt, hAt: (u) => H * bump(u) };
}
function depart() {
  if (st.plan || st.j >= stops.length - 1) return;
  card.classList.remove("on");
  const A = stops[st.j], B = stops[st.j + 1];
  want(A.sOut - 1, A.sOut + 4); want(B.s - 3.2, B.s + 1.5);
  st.s = A.sOut; // am Kopfbahnhof steht der Zug jetzt andersherum (gleicher Platz)
  st.plan = makePlan(A.sOut, B.s);
  st.plan.pre = A.rev !== null ? 1.6 : 0.3; // Kamera schwenkt um, bevor es losgeht
  st.plan.next = B.name;
  st.pt0 = performance.now();
  showNext(A.rev !== null ? ["Kopfbahnhof", "Der Zug wechselt die Richtung"] : null);
}
function arrive() {
  const back = st.plan.back; st.plan = null;
  st.j = back ? 0 : st.j + 1; st.s = stops[st.j].s; showNext(null); showCard(st.j); gcTiles(st.s);
}
// Nochmal von vorn: die Kamera steigt hoch über die Karte, die Fahrt spult rückwärts bis München zurück
// (Linie und Punkte unten gehen nacheinander aus), unten wartet der Zug wieder am ersten Bahnsteig
function rewind() {
  if (st.plan) return;
  card.classList.remove("on");
  facts = factsFor(stops.length);
  const A = stops[st.j], B = stops[0];
  want(B.s - 1.5, B.s + 5);
  st.plan = makePlan(A.s, B.s, { dur: 6.2, top: 140 });
  st.plan.pre = 0.45; st.plan.back = true;
  st.plan.next = B.name; st.plan.nk = "Zurück zum Start";
  st.pt0 = performance.now();
}
function buildProg() {
  prog.innerHTML = `<div class="line"></div><div class="done" id="done"></div>` + stops.map((p, j) => `<button data-j="${j}" data-name="${p.name}" aria-label="${p.name}" style="left:${(p.s / T.len) * 100}%"></button>`).join("");
  prog.querySelectorAll("button").forEach((b) => (b.onclick = () => { st.plan = null; showNext(null); jumpTo(+b.dataset.j); }));
  spreadDots();
}
let jumpGen = 0;
async function jumpTo(j, intro = false) {
  const my = ++jumpGen;
  st.j = j; st.s = stops[j].s; smooth = null; st.intro = false;
  card.classList.remove("on");
  loadEl.classList.add("on");
  await Promise.race([want(st.s - 1.5, st.s + 5), new Promise((r) => setTimeout(r, 5000))]);
  if (my !== jumpGen) return;
  await new Promise((r) => setTimeout(r, 350)); // erste Gebäude bauen lassen
  loadEl.classList.remove("on");
  gcTiles(st.s);
  if (intro) showIntro(); else showCard(j);
}
// Vor der Abfahrt: worum es geht und wie es geht (nur beim ersten Mal)
function showIntro() {
  st.intro = true;
  card.innerHTML = `<div class="fh-top mono"><span>Zugfahrt · ${dateLabel(T)} · ${T.p.abfahrt} Uhr</span><span>Gleis frei</span></div>
    <p class="fh-k mono">Mitfahren</p>
    <div class="fh-big fh-big-t">${nf(T.km)}<small>km</small></div>
    <p class="fh-tx">Meine längste Fahrt dieses Jahr: im ICE von München nach Lille. Auf den echten Gleisen, durch die echten Städte.</p>
    <ol class="fh-steps">
      <li><span><b>${stops.length} Halte, ${stops.length} Zahlen.</b> Zusammen erzählen sie mein Bahnjahr: wie viel, warum und wohin.</span></li>
      <li><span><b>Weiterfahren</b> geht mit dem Knopf oder der Leertaste. Dazwischen fliegt die Kamera hoch und zeigt die Strecke.</span></li>
      <li><span><b>Springen</b> kannst du jederzeit über die Punkte unten.</span></li>
    </ol>
    <div class="fh-row"><button class="pill dark" id="board">Einsteigen ▸</button><a class="pill" href="${MAP_URL}">Direkt zur Karte</a></div>`;
  card.classList.remove("on"); fitCard(); void card.offsetWidth; card.classList.add("on");
  $("board").onclick = board;
}
function board() { st.intro = false; showCard(st.j); }
function start(intro = false) {
  st.plan = null; showNext(null);
  facts = factsFor(stops.length);
  buildProg();
  jumpTo(0, intro);
}
addEventListener("keydown", (e) => {
  if (e.key !== " " && e.key !== "ArrowRight") return;
  e.preventDefault();
  if (st.plan || !card.classList.contains("on")) return;
  if (st.intro) board(); else if (st.j >= stops.length - 1) rewind(); else depart();
});

// ---------------- Bild für Bild ----------------
let smooth = null, last = performance.now(), lastKey = "", stopZ = 0;
const STOP_ZOOM = { "Frankfurt(Main)Hbf": 1.8 };
function follow(sHead, dt) {
  const [dx, dy] = dirAt(sHead - 0.05, 0.55 + cam.dist * 0.8);
  const b = Math.atan2(dx, dy) + 0.72; // leicht seitlich hinter dem Zug
  const p = posAt(sHead - TRAIN_KM * 0.45);
  if (!smooth) smooth = { b, x: p[0], y: p[1] };
  const kb = 1 - Math.exp(-dt * 2.4), kp = 1 - Math.exp(-dt * (10 + 300 * fk)); // oben fest am Zug (er ist dann sehr schnell)
  smooth.b += Math.atan2(Math.sin(b - smooth.b), Math.cos(b - smooth.b)) * kb;
  smooth.x += (p[0] - smooth.x) * kp; smooth.y += (p[1] - smooth.y) * kp;
  cam.tx = smooth.x; cam.ty = smooth.y; cam.bearing = smooth.b;
}
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  let h = 0;
  if (st.plan) {
    const P = st.plan, t = (now - st.pt0) / 1000 - P.pre;
    if (t < 0) st.s = P.a;
    else {
      const u = t / P.dur;
      if (u >= 1) arrive();
      else {
        st.s = P.sAt(u); h = P.hAt(u);
        if (u < 0.86 && P.back) { if (!nextEl.classList.contains("on") || $("nb").textContent !== P.next) showNext([P.nk || "Nächster Halt", P.next]); } else showNext(null);
      }
    }
  }
  // unterwegs: Panel mit Uhrzeit, Kilometern und der Strecke, auf der der Zug gerade fährt (an der Stelle der Faktenkarte)
  const riding = !!(st.plan && !st.plan.back && (performance.now() - st.pt0) / 1000 > st.plan.pre);
  showSpeed(riding ? speedAt(st.s) : null);
  rideEl.classList.toggle("on", riding);
  read.hidden = riding; // unterwegs stehen Uhrzeit und Kilometer groß im Panel, die kleine Anzeige oben entfällt
  sthEl.classList.toggle("on", card.classList.contains("on") && !st.intro);
  if (riding) {
    $("rk").textContent = `Unterwegs · Nächster Halt ${st.plan.next}`; $("rn").textContent = `${st.j + 1} → ${st.j + 2} / ${stops.length}`;
    $("rclk").textContent = clock(st.s); $("rkm").textContent = nf(kmOf(st.s)); $("rof").textContent = `von ${nf(T.km)} km`;
  }
  fk = sm(h / 2.2);
  // große Bahnhöfe beim Halt etwas weiter weg, damit alle Hallen und das Empfangsgebäude ins Bild passen
  // am Bahnhof (auch beim Start) etwas weiter heraus, damit im Bildausschnitt rechts mehr vom Bahnhof zu sehen ist;
  // auf niedrigeren Bildschirmen (Laptop) noch etwas mehr
  const stopBase = 1.3 * Math.min(1.25, Math.max(1, 1080 / H));
  const zT = !st.plan ? Math.log(stopBase * (st.intro ? 1 : STOP_ZOOM[stops[st.j]?.sta.key] || 1)) : 0;
  stopZ += (zT - stopZ) * (1 - Math.exp(-dt * 1.6));
  cam.dist = 0.2 * Math.exp(h + stopZ); cam.pitch = 1.1 - 0.5 * fk;
  // steht die Faktenkarte links, rückt der Zug nach rechts
  const panel = card.classList.contains("on") ? card : riding ? rideEl : null;
  const oxT = panel && W >= 900 ? Math.min(W * 0.2, 380) : 0;
  ox += (oxT - ox) * (1 - Math.exp(-dt * 3));
  const hyT = panel && W < 900 ? 0.3 : 0.56;
  hyf += (hyT - hyf) * (1 - Math.exp(-dt * 3));
  // das Raster weicht dem Text: Kante des Texts messen, Stärke weich nachführen
  const on = !!panel;
  wash.k += ((on ? 1 : 0) - wash.k) * (1 - Math.exp(-dt * (on ? 4 : 6)));
  if (wash.k < 0.003) wash.k = 0;
  if (on) { const r = panel.getBoundingClientRect(), f = cv.getBoundingClientRect(); wash.x = r.right - f.left; wash.y = r.top - f.top; }
  const s = st.s, sHead = s + HALF;
  follow(sHead, dt);
  setup();
  for (const t of tiles.values()) t.near = t.mid ? Math.hypot(t.mid[0] - cam.tx, t.mid[1] - cam.ty) : 9;
  const key = `${cam.tx.toFixed(6)},${cam.ty.toFixed(6)},${cam.bearing.toFixed(5)},${cam.dist.toFixed(5)}|${s.toFixed(5)}|${ox.toFixed(1)},${hyf.toFixed(4)},${wash.k.toFixed(3)},${wash.x.toFixed(0)},${wash.y.toFixed(0)}|${builtN}|${W}x${H}`;
  const changed = key !== lastKey; lastKey = key;
  ht.render((b) => drawScene(b, sHead), key, {
    noise: LOW ? 0 : 0.05, time: now / 1000,
    shift: st.plan ? [0, 0] : [Math.sin(now / 1250) * 0.35, Math.cos(now / 1660) * 0.35],
    ss: st.plan ? 1 : 2, okey: changed ? key + Math.random() : key,
  }, (o) => { drawSketch(o); drawMap(o, s); drawLabels(o, st.plan && st.plan.back ? 0 : Math.min(st.j + (st.plan ? 1 : 0), stops.length - 1)); });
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

start(true);
requestAnimationFrame(frame);
