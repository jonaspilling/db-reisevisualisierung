// Tab "Karte": alle Fahrten (gemeinsame Abschnitte zu einer Linie zusammengefasst, Breite = Anzahl Fahrten) über
// einem feinen Punktraster; ein Klick auf einen Start- oder Zielbahnhof fliegt hinein in die Stadt (echte Gebäude
// aus den OSM-Daten, als Punktraster), eine Fahrt lässt den ICE von Bahnhof zu Bahnhof fahren.
import { Halftone } from "./halftone.js";
import { loadCity, stationCluster } from "./city.js";
import { createCorridor } from "./corridor.js";
import { nice, nf, hm, proj } from "./data.js";
import { buildICE, CAR, GAP } from "./train.js";
import { storyFor } from "./stories.js";

// Lo-Fi für Handys und schwache Geräte: gröberes Raster, kein Glitzern, weniger Gebäude
// Handy-Sparmodus nur ohne Maus/Trackpad (Laptops mit Touchscreen melden sonst auch einen groben Zeiger)
export const LOW = (matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches) || innerWidth < 760; // Handy; die Punktgröße passt sich sonst der gemessenen Rechenzeit an (halftone.js)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Bahnhöfe (Meter relativ zum Stationspunkt der Stadtdaten): Gebäude des Bahnhofs (c/r bzw. Rechteck), Blickrichtung
// (cam -> door), Dachregeln, Höhenkorrekturen
const SPOT = {
  "Frankfurt(Main)Hbf": { c: [-20, 20], r: 230, cam: [168, -12], door: [92, -12], city: "Frankfurt am Main", rise: 0.48, boost: [{ c: [38, 40], r: 12, h: 27 }, { c: [80, -60], r: 45, h: 24 }] },
  "Köln Hbf": { through: true, c: [-10, 10], r: 200, cam: [-98, -112], door: [-32, -58], city: "Köln", rise: 0.38 },
  "München Hbf": { c: [40, 0], r: 200, rect: [-125, -105, 206, 100], all: true, cam: [258, 64], door: [198, 56], city: "München", halls: false, lanterns: true },
  // Südkreuz: oben die Ringbahn (Ost-West) unter einer flachen gläsernen Tonnenhalle, unten die Fernbahn (Nord-Süd)
  // unter langen Bahnsteigdächern auf Stützen; hervorgehoben werden nur die Bahnhofsteile (nicht die Bürobauten daneben)
  "Berlin Südkreuz": { through: true, stopShift: 80, c: [25, 60], r: 175, cam: [150, -64], door: [66, -26], city: "Berlin", halls: false, hips: false,
    shape: [
      { c: [1, 71], r: 25, rect: true, h: 25, mh: 9, roof: 5, rise: 0.2, st: 1 }, // Ringbahnhalle auf der Brücke über der Fernbahn
      { c: [32, 150], r: 30, h: 8.5, st: 2 }, // Bahnsteigdach Fernbahn Nord
      { c: [-42, 148], r: 30, h: 8.5, st: 2 }, // Bahnsteigdach Fernbahn Nordwest
      { c: [40, -26], r: 30, rect: true, h: 14, roof: 5, rise: 0.16, st: 1 }, // Zugang Süd (hier fährt der Zug ein): Glasdach wie die Ringbahnhalle
    ],
    // zwischen Nord- und Süddach läuft das Bahnsteigdach unter der Ringbahnhalle durch (in OSM nicht erfasst)
    add: [{ ring: [5, 35, 68, 35, 68, 128, 5, 128], h: 8.5, st: 2 }] },
  "Augsburg Hbf": { through: true, c: [35, 5], r: 120, cam: [131, 41], door: [69, 8], city: "Augsburg", halls: false },
  Bamberg: { through: true, c: [-20, -30], r: 70, all: true, cam: [-112, -40], door: [-50, -38], city: "Bamberg", halls: false },
  "Innsbruck Hbf": { through: true, c: [-35, -20], r: 110, all: true, cam: [-140, -33], door: [-59, -31], city: "Innsbruck · Österreich", halls: false, hips: false },
  "Lille Europe": { through: true, c: [110, 360], r: 130, all: true, cam: [-90, 330], door: [40, 350], city: "Lille · Frankreich", halls: false, hips: false },
};
// drei Blickwinkel am Bahnhof (Klick ins Bild wechselt): Drehung, Neigung, Abstand
const VIEWS = [[0, 0, 1], [0.42, -0.07, 0.86], [-0.48, 0.05, 1.1]];

export function createMap(data, el) {
  const { trips, stations, totalKm } = data;
  const CELL_MAP = LOW ? 6 : 4, CELL_CITY = LOW ? 5 : 3.5, CELL_TRAIN = LOW ? 5 : 3;
  const ht = new Halftone(el.canvas, el.overlay, { cell: CELL_MAP, maxDpr: LOW ? 1 : 2 }); // volle Pixeldichte: auf Retina-Laptops sonst weich und grob
  let W = 0, H = 0, FOC = 1;

  // ---------------- Kamera ----------------
  const cam = { tx: 0, ty: 0, tz: 0, dist: 1000, pitch: 0.5, bearing: 0 };
  let cb, sb, cp, sp, Cy, Cz, camX, camY, camZ;
  const NEAR = 0.0005;
  function setup() {
    cb = Math.cos(cam.bearing); sb = Math.sin(cam.bearing);
    cp = Math.cos(cam.pitch); sp = Math.sin(cam.pitch);
    Cy = -cam.dist * sp; Cz = cam.dist * cp;
    camX = cam.tx + Cy * sb; camY = cam.ty + Cy * cb; camZ = cam.tz + Cz;
  }
  // holdMap: während die schwarze Blende noch wächst, bleibt die Karte an ihrem Platz (kein Verrutschen zur Mitte)
  let holdMap = false;
  const inMap = () => holdMap || mode === "map" || mode === "leave";
  // Bildmitte: Handy-Karte tiefer (oben Überschrift), Handy-Stadt höher (unten die Karte des Bahnhofs)
  const HY = () => H * (W < 700 ? (inMap() ? 0.5 : 0.36) : 0.47);
  // Desktop-Karte etwas nach rechts (links steht die Fahrtenliste), in der Stadt etwas nach links (rechts die Karte)
  const OX = () => (W < 801 ? 0 : inMap() ? W * 0.09 : -W * 0.08);
  function cs(x, y, z) {
    const dx = x - cam.tx, dy = y - cam.ty;
    const x1 = dx * cb - dy * sb, y1 = dx * sb + dy * cb;
    const vy = y1 - Cy, vz = z - cam.tz - Cz;
    return [x1, vy * cp + vz * sp, vy * sp - vz * cp];
  }
  let ox = 0, hy = 0; // pro Bild festgehalten (Übergänge gleiten weich zwischen den Werten)
  const sx = (c) => W / 2 + ox + (FOC * c[0]) / c[2];
  const sy = (c) => hy - (FOC * c[1]) / c[2];
  function frameBox([x0, y0, x1, y1], pitch, fw, fh) {
    const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
    const ppk = Math.min((W * fw) / w, (H * fh) / (h * Math.cos(pitch * 0.8)));
    return { tx: (x0 + x1) / 2, ty: (y0 + y1) / 2, tz: 0, dist: FOC / ppk, pitch, bearing: 0 };
  }
  let allBox;
  {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of trips) { x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]); }
    allBox = [x0, y0, x1, y1];
  }
  const overview = () => (W < 700 ? frameBox(allBox, 0.2, 0.84, 0.5) : frameBox(allBox, 0.5, W < 1200 ? 0.52 : 0.6, 0.64));
  const base = (s) => s.w0 || s.w;
  const W2 = (s, x, y) => [base(s)[0] + (x / 1000) * s.kx, base(s)[1] + y / 1000];
  function stationView(s, v = 0) {
    const p = SPOT[s.key];
    const [dx, dy] = W2(s, ...p.door), [cx2, cy2] = W2(s, ...p.cam), [mx, my] = W2(s, ...p.c);
    const [db, dp, dd] = VIEWS[v];
    return { tx: mx, ty: my, tz: 0.01, dist: 0.95 * dd, pitch: 0.9 + dp, bearing: Math.atan2(-(cx2 - dx), -(cy2 - dy)) + db };
  }
  function tween(a, b, k) {
    const e = ease(k), o = {};
    o.dist = Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * e);
    const wgt = Math.abs(a.dist - b.dist) > 1e-6 ? (a.dist - o.dist) / (a.dist - b.dist) : e;
    o.tx = a.tx + (b.tx - a.tx) * wgt; o.ty = a.ty + (b.ty - a.ty) * wgt;
    o.tz = a.tz + (b.tz - a.tz) * e; o.pitch = a.pitch + (b.pitch - a.pitch) * e;
    let db = b.bearing - a.bearing; db = Math.atan2(Math.sin(db), Math.cos(db));
    o.bearing = a.bearing + db * (k * k * (3 - 2 * k)); // sanfter als der Rest: Drehungen nicht schlagartig
    return o;
  }

  // ---------------- Zustand ----------------
  let mode = "map"; // map | enter | station | leave | ride
  let here = null, viewIdx = 0; // Bahnhof im 3D-Blick
  let fly = null; // Kamerafahrt
  let hoverSet = new Set(); // hervorgehobene Fahrten (Nummern)
  let hoverStation = null;
  let focus = null, focusK = 0; // Bahnhof, dessen Strecken beim Hineinfliegen bleiben (andere blenden aus)
  let ride = null; // { t, s } laufende ICE-Fahrt
  let departing = false; // kurze Pause am Startbahnhof vor der Fahrt
  let introT0 = 0, borderT0 = 0;
  const BORDER_MS = 3200; // so lange zeichnen sich die Umrisse, danach beginnen die Fahrten
  const borderP = () => (borderT0 ? clamp((performance.now() - borderT0) / BORDER_MS, 0, 1) : 1);
  const INTRO = 7500; // Dauer, in der sich die Fahrten ziehen
  let drag = null, lastInput = 0;
  const introP = () => (introT0 ? clamp((performance.now() - introT0) / INTRO, 0, 1) : 1);
  for (const s of stations.values()) { s.introAt = 1; s.thru = new Set(); }
  for (const t of trips) for (const h of t.p.halte) {
    const s = stations.get(h);
    if (!s) continue;
    s.thru.add(t.no);
    let best = 0, bd = Infinity;
    for (let i = 0; i < t.pts.length; i++) { const d = (t.pts[i][0] - s.w[0]) ** 2 + (t.pts[i][1] - s.w[1]) ** 2; if (d < bd) { bd = d; best = i; } }
    s.introAt = Math.min(s.introAt, (t.kmBefore + (t.cum[best] / t.len) * t.km) / totalKm);
  }

  // ---------------- gemeinsame Abschnitte: jede Strecke nur einmal, mit der Liste der Fahrten darauf ----------------
  const segs = [];
  {
    const map = new Map();
    const q = (p) => `${Math.round(p[0] * 400)},${Math.round(p[1] * 400)}`;
    for (const t of trips) for (let i = 1; i < t.pts.length; i++) {
      const a = t.pts[i - 1], b = t.pts[i], ka = q(a), kb = q(b);
      if (ka === kb) continue;
      const key = ka < kb ? ka + "|" + kb : kb + "|" + ka;
      let s = map.get(key);
      if (!s) { s = { a, b, trips: [] }; map.set(key, s); segs.push(s); }
      if (!s.trips.includes(t.no)) s.trips.push(t.no);
    }
  }
  const segXY = new Float64Array(segs.length * 4), segScr = new Float32Array(segs.length * 4);
  segs.forEach((s, i) => { segXY.set([s.a[0], s.a[1], s.b[0], s.b[1]], i * 4); });
  const maxN = Math.max(...segs.map((s) => s.trips.length));
  const buckets = Array.from({ length: maxN + 1 }, () => []);
  segs.forEach((s, i) => buckets[s.trips.length].push(i));
  const segW = (n) => 1.1 + 1.15 * Math.sqrt(n - 1); // Linienbreite nach Anzahl Fahrten
  function projectSegs() {
    for (let i = 0; i < segs.length; i++) {
      const a = cs(segXY[4 * i], segXY[4 * i + 1], 0), b = cs(segXY[4 * i + 2], segXY[4 * i + 3], 0);
      if (a[2] < NEAR || b[2] < NEAR) { segScr[4 * i] = NaN; continue; }
      segScr[4 * i] = sx(a); segScr[4 * i + 1] = sy(a); segScr[4 * i + 2] = sx(b); segScr[4 * i + 3] = sy(b);
    }
  }
  const segFocused = (i) => !focus || segs[i].trips.some((no) => focus.thru.has(no));

  // ---------------- Zeichnen in die Szene (Graustufen: dunkel = Tinte) ----------------
  // Farbtexte einmal vorbereitet (wird für jede Fläche gebraucht)
  const GRAYS = Array.from({ length: 256 }, (_, v) => `rgb(${v},${v},${v})`);
  const gray = (ink) => GRAYS[Math.round(255 * (1 - clamp(ink, 0, 1)))];
  // Linie in den Pfad; Stücke, die ganz außerhalb des Bildes liegen, werden weggelassen (sonst muss der Rasterer
  // riesige unsichtbare Umrisse berechnen, besonders bei naher Kamera)
  const CLIPM = 80;
  const outCode = (X, Y) => (X < -CLIPM ? 1 : X > W + CLIPM ? 2 : 0) | (Y < -CLIPM ? 4 : Y > H + CLIPM ? 8 : 0);
  function pathLine(b, g, upTo = Infinity) {
    let pen = false, has = false, pX = 0, pY = 0, pC = 0;
    const n = Math.min(g.length, upTo);
    for (let i = 0; i < n; i += 2) {
      const c = cs(g[i], g[i + 1], 0);
      if (c[2] < NEAR) { pen = false; has = false; continue; }
      const X = sx(c), Y = sy(c), C = outCode(X, Y);
      if (has && (pC & C) === 0) {
        if (!pen) { b.moveTo(pX, pY); pen = true; }
        b.lineTo(X, Y);
      } else if (has) pen = false;
      pX = X; pY = Y; pC = C; has = true;
    }
  }
  function pathPartial(b, t, prog) {
    if (prog >= 1) return pathLine(b, t.g);
    const L = t.len * prog;
    let i = 1;
    while (i < t.pts.length && t.cum[i] < L) i++;
    if (i >= t.pts.length) return pathLine(b, t.g);
    pathLine(b, t.g, i * 2);
    const k = (L - t.cum[i - 1]) / (t.cum[i] - t.cum[i - 1] || 1);
    const c = cs(t.pts[i - 1][0] + (t.pts[i][0] - t.pts[i - 1][0]) * k, t.pts[i - 1][1] + (t.pts[i][1] - t.pts[i - 1][1]) * k, 0);
    if (c[2] > NEAR) b.lineTo(sx(c), sy(c));
    return c;
  }
  function pathBucket(b, list, onlyFocus) {
    for (const i of list) {
      if (onlyFocus !== undefined && segFocused(i) !== onlyFocus) continue;
      const X1 = segScr[4 * i];
      if (X1 !== X1) continue;
      b.moveTo(X1, segScr[4 * i + 1]); b.lineTo(segScr[4 * i + 2], segScr[4 * i + 3]);
    }
  }
  const stationR = (s) => 2.4 + Math.sqrt(s.visits) * 2.1;

  // Übersicht im Raster: feines Gitter, Schein um die Strecken, Bahnhofspunkte
  function drawOverview(b, A) {
    const P = introP();
    b.globalAlpha = A;
    b.lineJoin = b.lineCap = "round";
    // Gitter alle 50 km als feine Punktspur (Papier-Textur)
    b.strokeStyle = gray(0.07);
    b.lineWidth = 1;
    b.beginPath();
    const [x0, y0, x1, y1] = allBox, m = 120;
    for (let x = Math.floor((x0 - m) / 50) * 50; x <= x1 + m; x += 50) pathLine(b, [x, y0 - m, x, y1 + m]);
    for (let y = Math.floor((y0 - m) / 50) * 50; y <= y1 + m; y += 50) pathLine(b, [x0 - m, y, x1 + m, y]);
    b.stroke();
    // Schein um die Strecken
    if (P < 1) {
      b.strokeStyle = gray(0.24); b.lineWidth = 10; b.beginPath();
      for (const t of trips) { const tp = clamp((P * totalKm - t.kmBefore) / t.km, 0, 1); if (tp > 0) pathPartial(b, t, tp); }
      b.stroke();
    } else {
      const dimAll = ride || hoverSet.size;
      for (let n = 1; n <= maxN; n++) {
        if (!buckets[n].length) continue;
        b.lineWidth = 8 + 3 * Math.sqrt(n - 1);
        for (const foc of focus ? [true, false] : [undefined]) {
          b.strokeStyle = gray((dimAll ? 0.1 : 0.22) * (foc === false ? 1 - 0.85 * focusK : 1));
          b.beginPath(); pathBucket(b, buckets[n], foc); b.stroke();
        }
      }
      b.strokeStyle = gray(0.4); b.lineWidth = 15; b.beginPath();
      if (ride) pathPartial(b, ride.t, clamp(ride.s / ride.t.len, 0, 1));
      else for (const no of hoverSet) pathLine(b, trips[no].g);
      b.stroke();
    }
    // Bahnhofspunkte (nach Besuchen)
    const onHov = hoverSet.size ? new Set([...hoverSet].flatMap((no) => trips[no].p.halte)) : null;
    for (const s of [...stations.values()].sort((a, c) => a.visits - c.visits)) {
      if (s.introAt > P + 1e-6) continue;
      const c = cs(s.w[0], s.w[1], 0);
      if (c[2] < NEAR) continue;
      const r = stationR(s) * (s === hoverStation ? 1.35 : 1);
      let dim = onHov && !onHov.has(s.key) ? 0.3 : 1;
      if (focus && !focus.thru.size) dim = 1;
      if (focus && s !== focus && ![...s.thru].some((no) => focus.thru.has(no))) dim *= 1 - 0.8 * focusK;
      b.fillStyle = gray((s.terminal ? 1 : 0.62) * dim);
      b.beginPath(); b.arc(sx(c), sy(c), r, 0, 7); b.fill();
      if (!s.terminal) { b.fillStyle = gray(0.12 * dim); b.beginPath(); b.arc(sx(c), sy(c), r * 0.45, 0, 7); b.fill(); }
    }
    b.globalAlpha = 1;
  }

  // Stadt um einen Bahnhof: schattierte Flächen, Bahnhof dunkler, Rippen der Hallen
  const LIGHT = (() => { const l = [-0.45, 0.55, 0.7], n = Math.hypot(...l); return l.map((v) => v / n); })();
  function groundDist(bd) {
    const V = bd.V, n = bd.lo.length / 2;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = V[3 * i], ay = V[3 * i + 1], bx = V[3 * j], by = V[3 * j + 1];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12;
      const t = clamp(((camX - ax) * dx + (camY - ay) * dy) / l2, 0, 1);
      const d = (ax + dx * t - camX) ** 2 + (ay + dy * t - camY) ** 2;
      if (d < best) best = d;
    }
    return best;
  }
  // Bildpunkte eines Gebäudes in wiederverwendeten Puffern (keine neuen Arrays je Ecke und Bild)
  let PX = new Float64Array(512), PY = new Float64Array(512), PZ = new Float64Array(512);
  function projectInto(V, k) {
    const n = V.length / 3;
    if (PX.length < n) { PX = new Float64Array(n * 2); PY = new Float64Array(n * 2); PZ = new Float64Array(n * 2); }
    const cx0 = W / 2 + ox;
    for (let i = 0; i < n; i++) {
      const dx = V[3 * i] - cam.tx, dy = V[3 * i + 1] - cam.ty;
      const x1 = dx * cb - dy * sb, vy = dx * sb + dy * cb - Cy, vz = V[3 * i + 2] * k - cam.tz - Cz;
      const z = vy * sp - vz * cp;
      if (z < NEAR) return false;
      PZ[i] = z; PX[i] = cx0 + (FOC * x1) / z; PY[i] = hy - (FOC * (vy * cp + vz * sp)) / z;
    }
    return true;
  }
  function polyPathS(b, f, X, Y) { const ix = f.i; b.beginPath(); b.moveTo(X[ix[0]], Y[ix[0]]); for (let k = 1; k < ix.length; k++) b.lineTo(X[ix[k]], Y[ix[k]]); b.closePath(); }
  // Abstand jedes Hauses zu den Gleisen meiner Fahrten (Meter): entlang der Strecke, wo Zug und Kamera
  // ein- und ausfahren, stehen die Häuser schon, bevor der Rest der Stadt da ist
  const CORR_M = 120, CORR_MAX = 1800, CORR_RIDE = LOW ? 170 : 250;
  // Umgebung entlang der Strecke (data/route): jenseits der Stadtdaten (1,4 km um den Bahnhof) stehen bei Ab- und
  // Ankunft die Häuser neben den Gleisen, solange die Kamera unten beim Zug ist. Gebaut wird im Leerlauf.
  const withCity = [...stations.values()].filter((s) => SPOT[s.key]);
  const route = createCorridor({
    budget: LOW ? 3 : 5,
    onGrow: () => { if (ride || mode === "station") need(); },
    // innerhalb der Stadtdaten (1,4 km um den Bahnhof) gar nicht erst bauen: dort stehen die Häuser der Stadt
    skip: (x, y) => withCity.some((s) => { const [bx, by] = base(s); return ((x - bx) / s.kx) ** 2 + (y - by) ** 2 < 1.35 * 1.35; }),
  });
  function wantRoute(t) {
    const pts = [], L = t.len, E = Math.min(3.4, L / 2);
    for (let s = 0; s <= E; s += 0.4) pts.push(posAt(t, s), posAt(t, L - s));
    route.keep(route.keysFor(pts));
    route.focus(...t.from.w);
    route.want(pts);
  }
  // Gleise aller meiner Fahrten durch diesen Bahnhof, in Metern um den Bahnhof (für city.js)
  function trackSegs(s) {
    const w = base(s), kx = s.kx, out = [];
    const toM = (X, Y) => [((X - w[0]) / kx) * 1000, (Y - w[1]) * 1000];
    for (const no of s.thru) {
      const g = trips[no].g;
      for (let i = 2; i < g.length; i += 2) {
        const p = toM(g[i - 2], g[i - 1]), q = toM(g[i], g[i + 1]);
        if (Math.min(Math.hypot(p[0], p[1]), Math.hypot(q[0], q[1])) < CORR_MAX + 1500) out.push(p[0], p[1], q[0], q[1]);
      }
    }
    return out;
  }
  // Bahnhof als scharfe Strichzeichnung über dem Raster (am Bahnhof, nicht während der Fahrt): Dachkanten, Hallenrippen,
  // Fenster. Im groben Raster der Stadtansicht gehen diese Details sonst unter; so springt der Bahnhof ins Auge.
  let sketch = [];
  function drawCity(b, s, alpha) {
    const c = s.city;
    const sketchOn = mode === "station" && !ride;
    sketch = [];
    b.globalAlpha = alpha;
    b.lineCap = "round";
    const riding = !!ride && !departing;
    // Straßen und Gleise der Stadt nur so weit wie die sichtbare Stadt (alle kosten zu viel Zeit pro Bild)
    const rl = (c.rr ?? Infinity) + 150;
    // Streckenkacheln nur außerhalb der Stadtdaten (dort fehlt sonst alles)
    const ext = riding || (mode === "station" && !seq && !fly && c.rr === Infinity) ? route.ready() : null; // am Bahnhof erst, wenn die Stadt fertig gewachsen ist
    const [bx, by] = base(s), R = (c.r || 1400) / 1000 - 0.02, kx = s.kx;
    const outside = (x, y) => ((x - bx) / kx) ** 2 + (y - by) ** 2 > R * R;
    const farLine = (g) => { const m = (g.length >> 2) << 1; return outside(g[m], g[m + 1]); };
    const rv = Math.min(1.7, 0.9 + cam.dist * 2.5); // so weit um die Kamera lohnt es sich (gedeckelt: steigt die Kamera, wären es Tausende)
    const nearT = (t) => t.mid && Math.hypot(t.mid[0] - cam.tx, t.mid[1] - cam.ty) < rv + 2.7;
    const extT = ext ? ext.filter(nearT) : [];
    b.strokeStyle = gray(0.16); b.lineWidth = 6; b.beginPath();
    for (const l of c.road) if (l.cls >= 2 && l.gd < rl) pathLine(b, l.g);
    for (const t of extT) for (const l of t.r) if (l.cls >= 2 && farLine(l.g)) pathLine(b, l.g);
    b.stroke();
    b.lineWidth = 3; b.beginPath();
    for (const l of c.road) if (l.cls < 2 && l.gd < rl) pathLine(b, l.g);
    for (const t of extT) for (const l of t.r) if (l.cls < 2 && farLine(l.g)) pathLine(b, l.g);
    b.stroke();
    b.strokeStyle = gray(0.42); b.lineWidth = 1.6; b.beginPath();
    for (const l of c.rail) if (l.gd < rl) pathLine(b, l.g);
    for (const t of extT) for (const g of t.rl) if (farLine(g)) pathLine(b, g);
    b.stroke();
    // Schein unter deinen Strecken (die scharfe Linie liegt in der oberen Ebene)
    b.strokeStyle = gray(0.5); b.lineWidth = 34; b.beginPath();
    if (ride) pathPartial(b, ride.t, clamp(ride.s / ride.t.len, 0, 1));
    else for (const no of s.thru) pathLine(b, trips[no].g);
    b.stroke();
    const list = [];
    const rr = c.rr ?? Infinity;
    for (const bd of c.buildings) {
      const onTrack = bd.td < (riding ? CORR_RIDE : CORR_M) && bd.gd < CORR_MAX;
      if (bd.gd > rr && !onTrack) continue;
      const cc = cs(bd.c[0], bd.c[1], bd.c[2]);
      if (cc[2] < NEAR) continue;
      const X = sx(cc), Y = sy(cc), pr = ((bd.rad + bd.h) * FOC) / cc[2];
      if (X + pr < 0 || X - pr > W || Y + pr < 0 || Y - pr > H || pr < (LOW ? 4 : cityMoving ? 3 : 1.5)) continue;
      // Häuser am Rand des Aufbaus wachsen aus dem Boden
      const rise = rr === Infinity || bd.station || onTrack ? 1 : Math.min(1, (rr - bd.gd) / RISE_M);
      list.push([bd, groundDist(bd), rise * rise * (3 - 2 * rise)]);
    }
    const minPr = LOW ? 4 : cityMoving ? 3 : 1.5;
    for (const t of extT) for (const bd of t.b) {
      const dx = bd.c[0] - cam.tx, dy = bd.c[1] - cam.ty;
      if (dx * dx + dy * dy > rv * rv || !outside(bd.c[0], bd.c[1])) continue;
      const cc = cs(bd.c[0], bd.c[1], bd.c[2]);
      if (cc[2] < NEAR) continue;
      const X = sx(cc), Y = sy(cc), pr = ((bd.rad + bd.h) * FOC) / cc[2];
      if (X + pr < 0 || X - pr > W || Y + pr < 0 || Y - pr > H || pr < minPr) continue;
      list.push([bd, groundDist(bd), 1]);
    }
    list.sort((p, q) => q[1] - p[1]);
    const roofs = [];
    for (const [bd, , k] of list) {
      if (k < 0.04) continue;
      if (!projectInto(bd.V, k)) continue;
      const faces = [];
      for (const f of bd.F) {
        const i0 = f.i[0], n = f.n, V = bd.V;
        if (f.kind === 2 ? camZ < V[3 * i0 + 2] : n[0] * (camX - V[3 * i0]) + n[1] * (camY - V[3 * i0 + 1]) + n[2] * (camZ - V[3 * i0 + 2]) <= 0) continue;
        let d = 0;
        for (const i of f.i) d += PZ[i];
        faces.push([f, (f.kind === 0 ? 1e6 : 0) + d / f.i.length]);
      }
      faces.sort((p, q) => q[1] - p[1]);
      if (sketchOn && bd.station) for (const [f] of faces) {
        if (f.kind === 0 && (bd.st === 2 || f.low !== undefined)) continue; // Stützen und Bahnsteigkanten: zu unruhig
        const pts = new Float32Array(f.i.length * 2);
        f.i.forEach((i, k) => { pts[2 * k] = PX[i]; pts[2 * k + 1] = PY[i]; });
        let ln = null;
        if (f.lines) { ln = new Float32Array(f.lines.length * 4); f.lines.forEach(([p, q], k) => { ln[4 * k] = PX[p]; ln[4 * k + 1] = PY[p]; ln[4 * k + 2] = PX[q]; ln[4 * k + 3] = PY[q]; }); }
        sketch.push({ wall: f.kind === 0, pts, ln });
      }
      for (const [f] of faces) {
        const lam = Math.max(0, f.n[0] * LIGHT[0] + f.n[1] * LIGHT[1] + f.n[2] * LIGHT[2]);
        let ink = f.kind === 0 ? 0.62 - 0.42 * lam : 0.22 - 0.14 * lam;
        if (bd.station) ink = Math.min(0.85, ink * 1.15 + 0.06); else ink *= 0.62;
        b.fillStyle = gray(ink);
        polyPathS(b, f, PX, PY);
        b.fill();
        if (bd.station) {
          if (f.kind !== 0 && ride && !f.low) roofs.push([f, PX.slice(0, bd.V.length / 3), PY.slice(0, bd.V.length / 3), ink]);
          b.strokeStyle = gray(Math.min(1, ink + 0.35)); b.lineWidth = 2; b.stroke();
          if (f.lines) {
            b.strokeStyle = gray(ink > 0.45 ? ink - 0.42 : Math.min(1, ink + 0.5)); b.lineWidth = 1.3; b.beginPath(); // auf dunklen Wänden hell (Fenster)
            for (const [p, q] of f.lines) { b.moveTo(PX[p], PY[p]); b.lineTo(PX[q], PY[q]); }
            b.stroke();
          }
        }
      }
    }
    if (ride) {
      drawTrain(b, ride.t, ride.s);
      // Hallendächer halbtransparent über den Zug: er scheint unter der Halle nur durch
      b.globalAlpha = alpha * 0.72;
      for (const [f, X, Y, ink] of roofs) {
        b.fillStyle = gray(ink); b.strokeStyle = gray(Math.min(1, ink + 0.35)); b.lineWidth = 2;
        polyPathS(b, f, X, Y); b.fill(); b.stroke();
      }
    }
    b.globalAlpha = 1;
  }

  // ---------------- obere Ebene: scharfe Strecken und Schrift ----------------
  function label(ctx, text, X, Y, { size = 10.5, weight = 500, alpha = 1, align = "center" } = {}) {
    ctx.globalAlpha = alpha;
    ctx.font = `${weight} ${size}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#fff";
    ctx.strokeText(text, X, Y);
    ctx.fillStyle = "#111";
    ctx.fillText(text, X, Y);
    ctx.globalAlpha = 1;
  }
  // Ländergrenzen und Küste: haarfeine, blasse Linie (aus den OSM-Extrakten des Projekts)
  let borders = [];
  fetch("data/borders.json").then((r) => (r.ok ? r.json() : [])).then((arr) => {
    borders = arr.map((a) => { const g = new Float64Array(a.length); for (let i = 0; i < a.length; i += 2) { const [x, y] = proj([a[i], a[i + 1]]); g[i] = x; g[i + 1] = y; } return g; });
    need();
  }).catch(() => {});
  function drawBorders(ctx, A, frac = 1) {
    if (!borders.length || frac <= 0) return;
    ctx.globalAlpha = A;
    ctx.strokeStyle = "#111"; ctx.lineWidth = 0.7; ctx.beginPath();
    const f = 1 - (1 - frac) ** 2.2; // zeichnet sich anfangs zügig, läuft sanft aus
    for (const g of borders) {
      let pen = false;
      const end = frac >= 1 ? g.length : Math.floor((g.length / 2) * f) * 2;
      for (let i = 0; i < end; i += 2) {
        const p = cs(g[i], g[i + 1], 0);
        if (p[2] < NEAR) { pen = false; continue; }
        if (pen) ctx.lineTo(sx(p), sy(p)); else { ctx.moveTo(sx(p), sy(p)); pen = true; }
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawVectors(ctx, city, ca, time) {
    ctx.lineJoin = ctx.lineCap = "round";
    const A = 1 - ca;
    if (A > 0.01) {
      const P = introP();
      const bp = borderP();
      drawBorders(ctx, A * (0.2 + 0.18 * (1 - bp)) * (1 - 0.5 * focusK), bp);
      ctx.globalAlpha = A;
      if (P < 1) {
        // Eröffnung: jede Fahrt zieht sich in echter Reihenfolge, mit Punkt an der Spitze
        ctx.strokeStyle = "#111"; ctx.lineWidth = 1.4; ctx.beginPath();
        const heads = [];
        for (const t of trips) {
          const tp = clamp((P * totalKm - t.kmBefore) / t.km, 0, 1);
          if (tp <= 0) continue;
          const h = pathPartial(ctx, t, tp);
          if (tp < 1 && h) heads.push(h);
        }
        ctx.stroke();
        ctx.fillStyle = "#111";
        for (const h of heads) if (h[2] > NEAR) { ctx.beginPath(); ctx.arc(sx(h), sy(h), 4, 0, 7); ctx.fill(); }
      } else {
        const dimAll = ride || hoverSet.size;
        for (let n = 1; n <= maxN; n++) {
          if (!buckets[n].length) continue;
          ctx.lineWidth = dimAll ? Math.max(1, segW(n) * 0.7) : segW(n);
          for (const foc of focus ? [true, false] : [undefined]) {
            ctx.globalAlpha = A * (foc === false ? 1 - 0.9 * focusK : 1);
            ctx.strokeStyle = dimAll ? "#c4c4c4" : "#111";
            ctx.beginPath(); pathBucket(ctx, buckets[n], foc); ctx.stroke();
          }
        }
        ctx.globalAlpha = A;
        const hot = ride ? [[ride.t, clamp(ride.s / ride.t.len, 0, 1)]] : [...hoverSet].map((no) => [trips[no], 1]);
        if (hot.length) {
          let head = null;
          ctx.beginPath();
          for (const [t, k] of hot) { const h = pathPartial(ctx, t, k); if (k < 1) head = h; }
          ctx.strokeStyle = "#fff"; ctx.lineWidth = 7; ctx.stroke();
          ctx.strokeStyle = "#111"; ctx.lineWidth = 3; ctx.stroke();
          if (head && head[2] > NEAR) { ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(sx(head), sy(head), 5, 0, 7); ctx.fill(); }
        }
      }
      ctx.globalAlpha = 1;
    }
    if (city && ca > 0.01 && sketch.length && mode === "station" && !ride) {
      ctx.strokeStyle = "#111";
      for (const pass of [true, false]) { // erst die Wände (zart), dann Dächer und Linien kräftiger
        ctx.globalAlpha = ca * (pass ? 0.35 : 0.8); ctx.lineWidth = pass ? 0.8 : 1.1;
        ctx.beginPath();
        for (const sk of sketch) {
          if (sk.wall !== pass) continue;
          const p = sk.pts; ctx.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]); ctx.closePath();
        }
        ctx.stroke();
        ctx.globalAlpha = ca * (pass ? 0.25 : 0.55); ctx.lineWidth = 0.8; ctx.beginPath();
        for (const sk of sketch) { if (sk.wall !== pass || !sk.ln) continue; const l = sk.ln; for (let k = 0; k < l.length; k += 4) { ctx.moveTo(l[k], l[k + 1]); ctx.lineTo(l[k + 2], l[k + 3]); } }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (city && ca > 0.01) {
      // in der Stadt: weiß umrandetes schwarzes Band mit wandernden Strichen (Fahrtrichtung); gewählte Fahrt dicker
      ctx.globalAlpha = ca;
      const list = ride ? [[ride.t, clamp(ride.s / ride.t.len, 0, 1)]] : [...city.thru].map((no) => [trips[no], 1]);
      const band = (items, w) => {
        const path = () => { ctx.beginPath(); for (const [t, k] of items) pathPartial(ctx, t, k); };
        path(); ctx.strokeStyle = "rgba(255,255,255,0.96)"; ctx.lineWidth = w + 6; ctx.stroke();
        path(); ctx.strokeStyle = "#111"; ctx.lineWidth = w; ctx.stroke();
        path(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.4; ctx.setLineDash([7, 12]); ctx.lineDashOffset = -time * 45; ctx.stroke();
        ctx.setLineDash([]);
      };
      const hot = list.filter(([t]) => hoverSet.has(t.no));
      band(hoverSet.size && !ride ? list.filter(([t]) => !hoverSet.has(t.no)) : list, hoverSet.size && !ride ? 5 : 8);
      if (hot.length && !ride) band(hot, 12);
      // Endpunkte (Start, Ziel) und Halte als Punkte auf dem Band, damit die Linie nicht einfach im Bahnhof aufhört
      const ends = new Map(), halts = new Map();
      for (const [t, k] of list) {
        const L = t.len * k;
        // ein Endpunkt pro Bahnhof (die Streckenenden liegen in den Daten teils ein paar Meter auseinander)
        if (!ends.has(t.from.key)) ends.set(t.from.key, t.pts[0]);
        if (k >= 1 && !ends.has(t.to.key)) ends.set(t.to.key, t.pts[t.pts.length - 1]);
        for (const h of haltPts(t)) if (h.s <= L + 1e-6) halts.set(h.key, h.p);
      }
      for (const key of ends.keys()) halts.delete(key); // wo eine Fahrt endet, kein zusätzlicher Haltepunkt
      const onScreen = (p) => { const c = cs(p[0], p[1], 0); return c[2] > NEAR && sx(c) > -20 && sx(c) < W + 20 && sy(c) > -20 && sy(c) < H + 20 ? c : null; };
      for (const p of halts.values()) {
        const c = onScreen(p); if (!c) continue;
        ctx.beginPath(); ctx.arc(sx(c), sy(c), 7, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 3.2; ctx.strokeStyle = "#111"; ctx.stroke();
      }
      for (const p of ends.values()) {
        const c = onScreen(p); if (!c) continue;
        ctx.beginPath(); ctx.arc(sx(c), sy(c), 12, 0, 7); ctx.fillStyle = "#111"; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.beginPath(); ctx.arc(sx(c), sy(c), 4, 0, 7); ctx.fillStyle = "#fff"; ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  // Halte einer Fahrt (ohne Start und Ziel) als nächstgelegener Punkt auf der Strecke, mit Lage entlang der Strecke
  function haltPts(t) {
    if (t.halts) return t.halts;
    t.halts = [];
    for (const k of t.p.halte) {
      const st = stations.get(k);
      if (!st || st === t.from || st === t.to) continue;
      let bi = 0, bd = Infinity;
      for (let i = 0; i < t.pts.length; i++) { const d = (t.pts[i][0] - st.w[0]) ** 2 + (t.pts[i][1] - st.w[1]) ** 2; if (d < bd) { bd = d; bi = i; } }
      if (bd < 1) t.halts.push({ key: k, p: t.pts[bi], s: t.cum[bi] }); // nur wenn die Strecke wirklich dort vorbeiführt (< 1 km)
    }
    return t.halts;
  }

  function drawStationDots(ctx, A) {
    const P = introP();
    ctx.globalAlpha = A;
    for (const s of stations.values()) {
      if (s.introAt > P) continue;
      const c = cs(s.w[0], s.w[1], 0);
      if (c[2] < NEAR) continue;
      let a = 1;
      if (focus && s !== focus && ![...s.thru].some((no) => focus.thru.has(no))) a = 1 - 0.85 * focusK;
      if (hoverSet.size && ![...hoverSet].some((no) => s.thru.has(no))) a *= 0.35;
      ctx.globalAlpha = A * a;
      ctx.beginPath();
      if (s.terminal) { ctx.arc(sx(c), sy(c), 4.2, 0, 7); ctx.fillStyle = "#111"; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = "#fff"; ctx.stroke(); }
      else { ctx.arc(sx(c), sy(c), 2.6, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 1.3; ctx.strokeStyle = "#111"; ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  let hits = [];
  function drawLabels(ctx) {
    hits = [];
    if (mode !== "map") return;
    const P = introP();
    const small = W < 700, size = small ? 9.5 : 10.5;
    ctx.font = `500 ${size}px "IBM Plex Mono", ui-monospace, monospace`;
    const placed = [], dots = [];
    const clear = (arr, x0, y0, x1, y1) => arr.every(([a, b, c, d]) => x1 < a || x0 > c || y1 < b || y0 > d);
    let important = false;
    const free = (x0, y0, x1, y1) => clear(placed, x0, y0, x1, y1) && (important || clear(dots, x0, y0, x1, y1));
    const list = [];
    for (const s of stations.values()) {
      if (s.introAt > P) continue;
      const c = cs(s.w[0], s.w[1], 0);
      if (c[2] < NEAR) continue;
      const X = sx(c), Y = sy(c), r = stationR(s);
      hits.push({ s, X, Y, r });
      (s.terminal ? placed : dots).push([X - r, Y - r, X + r, Y + r]);
      if (s.terminal) list.push({ s, X, Y, r });
    }
    list.sort((a, b) => b.s.visits - a.s.visits);
    const onHov = hoverSet.size ? new Set([...hoverSet].flatMap((no) => [trips[no].from, trips[no].to])) : null;
    for (const { s, X, Y, r } of list) {
      const text = small ? `${s.name.replace(" Hbf", "").replace(" (Main)", "").toUpperCase()} ${s.visits}×` : `${s.name.toUpperCase()} · ${s.visits}×`;
      const w = ctx.measureText(text).width, h = size + 2;
      important = s.visits >= 10;
      const opts = [[X, Y + r + 4 + h / 2, "center"], [X, Y - r - 4 - h / 2, "center"], [X + r + 5, Y, "left"], [X - r - 5, Y, "right"]];
      for (const [lx0, ly, al] of opts) {
        let lx = lx0, x0 = al === "center" ? lx - w / 2 : al === "left" ? lx : lx - w;
        if (al === "center") { const sh = clamp(x0, 6, W - 6 - w) - x0; x0 += sh; lx += sh; }
        const box = [x0 - 2, ly - h / 2, x0 + w + 2, ly + h / 2];
        if (box[0] < 4 || box[2] > W - 4 || !free(...box)) continue;
        placed.push(box);
        label(ctx, text, lx, ly, { alpha: onHov && !onHov.has(s) ? 0.3 : 1, size, align: al });
        break;
      }
    }
  }

  // ---------------- Schleife ----------------
  let raf = 0, active = true, lastFrame = 0, dirty = true;
  const need = () => { dirty = true; if (!raf && active) raf = requestAnimationFrame(frame); };
  const cellFor = (d) => {
    const c = d < 0.95 ? CELL_TRAIN + (CELL_CITY - CELL_TRAIN) * clamp((d - 0.17) / 0.78, 0, 1) : CELL_CITY + (CELL_MAP - CELL_CITY) * clamp((d - 0.95) / 4, 0, 1);
    // während Zug- und Kamerafahrten ein gröberes Raster (deutlich weniger Rechenarbeit), am Bahnhof wieder fein
    const move = !departing && (mode === "ride" || mode === "go" || mode === "enter" || mode === "leave") ? 0.5 : 0;
    return Math.round((c + move) * 2) / 2;
  };
  function cityCandidate() {
    if (here && mode !== "map" && mode !== "ride") return here;
    if (mode === "ride" && ride) {
      const d = (s) => Math.hypot(cam.tx - s.w[0], cam.ty - s.w[1]);
      return d(ride.t.from) < d(ride.t.to) ? ride.t.from : ride.t.to;
    }
    return null;
  }
  let lastKm = -1;
  // Lupe um den Mauszeiger (nur Kartenübersicht): weich nachgezogen, blendet ein und aus
  const lens = { x: 0, y: 0, tx: 0, ty: 0, k: 0, on: false };
  let cityMoving = false;
  // Stadtaufbau: unterwegs nur ein kleiner Kern, am Bahnhof wachsen die Häuser von innen nach außen hoch
  const CITY_FULL = 1250, RISE_M = 200, RISE_V = 170, RISE_STEP = 30;
  // Kamerafahrt zum Bahnhof (ohne Zug): nur der Bahnhof, danach wächst alles von dort aus
  const flyIn = () => (mode === "go" || mode === "enter") && !ride;
  const cityTarget = () => (cityMoving ? (departing ? (LOW ? 450 : 700) : flyIn() ? 90 : LOW ? 280 : 400) : CITY_FULL + RISE_M);
  // Maske in Form der Bahnhofsschrift: jedes Wort an seiner Stelle nachgezeichnet, mit dickem Rand (Abstand zu den
  // Buchstaben), in Zellauflösung. Nur neu, wenn sich Lage, Text oder Raster ändern.
  const maskCv = document.createElement("canvas"), maskCtx = maskCv.getContext("2d", { willReadFrequently: true });
  let maskCache = null, maskUntil = 0;
  function headMask() {
    // Die Schrift steht still, sobald ihre Einblendung vorbei ist: dann nicht mehr jedes Bild die Lage aller
    // Wörter messen (das erzwingt jedes Mal ein Layout im Browser)
    if (maskCache && performance.now() > maskUntil && maskCache.bw === ht.bw && maskCache.bh === ht.bh) return maskCache;
    const words = [];
    const walk = (n) => n.childNodes.forEach((c) => {
      if (c.nodeType !== 3) return walk(c);
      const st = getComputedStyle(c.parentElement), up = st.textTransform === "uppercase", re = /\S+/g;
      let m;
      while ((m = re.exec(c.textContent))) {
        const r = document.createRange();
        r.setStart(c, m.index); r.setEnd(c, m.index + m[0].length);
        const b = r.getBoundingClientRect();
        if (b.width) words.push([up ? m[0].toUpperCase() : m[0], b.left, b.top, b.width, b.height, st.fontWeight, st.fontSize, st.fontFamily, st.letterSpacing]);
      }
    });
    walk(el.head);
    const key = ht.bw + "x" + ht.bh + "|" + words.map((w) => w[0] + w[1].toFixed(0) + "," + w[2].toFixed(0)).join(";");
    if (maskCache && maskCache.key === key) return maskCache;
    const bw = ht.bw, bh = ht.bh;
    maskCv.width = bw; maskCv.height = bh;
    const c = maskCtx;
    c.setTransform(bw / W, 0, 0, bh / H, 0, 0);
    c.clearRect(0, 0, W, H);
    c.fillStyle = c.strokeStyle = "#000";
    c.lineJoin = "round";
    c.textBaseline = "alphabetic";
    for (const [t, x, y, w, h, fw, fs, ff, ls] of words) {
      c.font = `${fw} ${fs} ${ff}`;
      if ("letterSpacing" in c) c.letterSpacing = ls === "normal" ? "0px" : ls;
      const px = parseFloat(fs);
      const mt = c.measureText(t), sx = w / Math.max(1, mt.width);
      // Grundlinie genau wie im Browser: Zeilenbox mittig um Ober- und Unterlänge der Schrift
      const fa = mt.fontBoundingBoxAscent || px * 0.8, fd = mt.fontBoundingBoxDescent || px * 0.2;
      const base = y + (h - fa - fd) / 2 + fa;
      // schmaler Rand rundherum, dazu ein versetzter Abdruck nach rechts unten (wie ein Schatten)
      const ring = Math.max(5, px * 0.08), off = Math.max(3, px * 0.07);
      c.save(); c.translate(x, base); c.scale(sx, 1);
      c.lineWidth = ring;
      c.strokeText(t, 0, 0); c.fillText(t, 0, 0);
      c.lineWidth = ring * 1.2;
      c.strokeText(t, off / sx, off * 1.15); c.fillText(t, off / sx, off * 1.15);
      c.restore();
    }
    const d = c.getImageData(0, 0, bw, bh).data, m = new Uint8Array(bw * bh);
    for (let i = 0; i < m.length; i++) m[i] = d[4 * i + 3] > 40 ? 1 : 0;
    maskCache = { key, m, bw, bh };
    return maskCache;
  }
  function frame(now) {
    raf = 0;
    const lensOn = lens.on && mode === "map" && !fly && !LOW;
    lens.k += ((lensOn ? 1 : 0) - lens.k) * 0.12;
    lens.x += (lens.tx - lens.x) * 0.3; lens.y += (lens.ty - lens.y) * 0.3;
    const lensMoving = lens.k > 0.01 && (Math.abs(lens.tx - lens.x) + Math.abs(lens.ty - lens.y) > 0.3 || Math.abs((lensOn ? 1 : 0) - lens.k) > 0.01);
    const anim = !!(seq || fly) || introP() < 1 || borderP() < 1 || lensMoving;
    const shimmer = !LOW && mode !== "ride";
    // steht das Bild, reicht ein ruhiger Takt fürs Glitzern
    if (!anim && !dirty && now - lastFrame < 66) { if (shimmer && !raf && active) raf = requestAnimationFrame(frame); return; }
    lastFrame = now;
    dirty = false;
    if (seq) stepSeq(now);
    else if (fly) {
      const k = clamp((now - fly.t0) / fly.dur, 0, 1);
      Object.assign(cam, tween(fly.a, fly.b, k));
      fly.onK && fly.onK(k);
      if (k >= 1) { const d = fly.done; fly = null; d && d(); }
    }
    // Bildversatz gleitet weich zum Ziel (kein Springen beim Wechsel Karte/Stadt)
    ox += (OX() - ox) * (anim ? 0.12 : 1);
    hy += (HY() - hy) * (anim ? 0.12 : 1);
    setup();
    const t = now / 1000;
    let city = cityCandidate(), ca = 0;
    if (city && typeof city.city === "object" && Math.hypot(cam.tx - city.w[0], cam.ty - city.w[1]) < 3) ca = clamp((2.6 - cam.dist) / 1.5, 0, 1);
    // Stadt baut sich vom Bahnhof nach außen auf (weniger Arbeit beim Hineinfliegen, kein Ruck)
    if (city && ca > 0) {
      const c = city.city;
      // in Bewegung (Zug, Kamerafahrt) nur eine kleinere, einfachere Stadt; steht man am Bahnhof, wächst sie
      // langsam auf die volle Größe
      cityMoving = !(mode === "station" && !fly && !seq);
      const target = cityTarget();
      const dt = Math.min(0.1, (now - (c.rrT || now)) / 1000);
      c.rrT = now;
      if (c.rr0 == null) c.rr0 = 80;
      c.rr0 = c.rr0 < target ? Math.min(target, c.rr0 + dt * (departing ? 330 : cityMoving ? 900 : RISE_V)) : flyIn() ? c.rr0 : Math.max(target, c.rr0 - dt * 700);
      // in Stufen (nicht jedes Bild neu zeichnen): am Bahnhof wachsen die Häuser in Ringen aus dem Boden
      c.rr = c.rr0 >= CITY_FULL + RISE_M ? Infinity : cityMoving && !departing ? c.rr0 : Math.ceil(c.rr0 / RISE_STEP) * RISE_STEP;
    } else if (city && typeof city.city === "object") { city.city.rr0 = null; city.city.rrT = 0; }
    if (ca <= 0) city = null;
    const revealing = !!(city && city.city.rr !== Infinity && city.city.rr0 !== cityTarget() && !(flyIn() && city.city.rr0 > cityTarget()));
    // Pixel hinter der Bahnhofsüberschrift aussparen
    const holes = el.head && el.head.classList.contains("on") && (departing || !el.root.classList.contains("riding")) ? headMask() : null;
    ht.setCell(cellFor(cam.dist));
    if (ca < 1) projectSegs();
    const P = introP();
    const key = [cam.tx, cam.ty, cam.tz, cam.dist, cam.pitch, cam.bearing].map((v) => v.toFixed(6)).join() + `|${ca.toFixed(3)}|${[...hoverSet]}|${hoverStation && hoverStation.key}|${focusK.toFixed(3)}|${P.toFixed(4)}|${borderP().toFixed(4)}|${ride && ride.s.toFixed(5)}|${W}x${H}|${ht.cell}|${ox.toFixed(1)}|${hy.toFixed(1)}|${city ? Math.round(city.city.rr === Infinity ? 9999 : city.city.rr) + ":" + (city.city.complete ? "c" : city.city.buildings.length >> 9) + ":" + route.version : 0}|${holes ? holes.key : ""}`;
    if (ride) route.focus(cam.tx, cam.ty);
    const sh = shimmer ? [Math.sin(t * 0.8) * 0.35, Math.cos(t * 0.6) * 0.35 + (mode === "station" ? Math.sin(t * 0.45) * 0.4 : 0)] : [0, 0];
    ht.render((b) => { if (ca < 1) drawOverview(b, 1 - ca); if (city) drawCity(b, city, ca); }, key, {
      // kein zusätzliches Rauschen beim Laden: es lag nur im Bereich des Rasters (wie ein Kasten um die Karte)
      noise: LOW ? 0 : 0.07,
      time: t, shift: sh,
      lens: lens.k > 0.01 ? { x: lens.x, y: lens.y, r: 120, k: lens.k } : null, holes: holes && holes.m,
      ss: !departing && (mode === "ride" || mode === "go" || mode === "enter" || mode === "leave") ? 1 : 2, // in Bewegung gröber abtasten
      // scharfe Ebene: in der Stadt laufen Striche (jedes Bild), sonst nur bei Änderungen
      okey: city ? null : key + "|" + mode + "|" + document.fonts.status,
    }, (ctx) => { drawVectors(ctx, city, ca, t); if (ca < 1) drawStationDots(ctx, 1 - ca); drawLabels(ctx); });
    // Kilometerzähler in der Überschrift läuft mit der Eröffnung
    const km = Math.round(P * totalKm);
    if (el.headKm && km !== lastKm) { lastKm = km; el.headKm.textContent = nf(km); }
    if (revealing) dirty = true;
    // nur eine Schleife: hat need() während des Bildes (z. B. am Ende einer Kamerafahrt) schon das nächste Bild
    // angefordert, kein zweites anfordern (sonst laufen nach jedem Bahnhof mehr Schleifen parallel)
    if ((anim || shimmer || revealing) && !raf && active) raf = requestAnimationFrame(frame);
  }

  // ---------------- Bedienung ----------------
  function resize() {
    W = innerWidth; H = innerHeight;
    maskUntil = performance.now() + 400;
    ht.resize(W, H);
    FOC = Math.max(W, H) * 0.9;
    ox = OX(); hy = HY();
    if (mode === "map" && !fly && !seq) Object.assign(cam, overview());
    need();
  }
  function caption(text) { el.caption.innerHTML = text ?? defaultCap; }
  const longest = trips.reduce((a, t) => (t.km > a.km ? t : a), trips[0]);
  const top = [...stations.values()].reduce((a, s) => (s.visits > a.visits ? s : a));
  const defaultCap = `Längste Fahrt <b>${nice(longest.p.start)} → ${nice(longest.p.ziel)}</b>, ${nf(longest.km)} km · am häufigsten <b>${top.name}</b>, ${top.visits}×`;
  const tripCap = (t) => `<b>${t.p.datum.slice(0, 6)} ${nice(t.p.start)} → ${nice(t.p.ziel)}</b> · ${nf(t.km)} km · ${hm(t.minutes)} · ${t.p.zuege}`;
  function setHover(nos) {
    const next = new Set(nos);
    if (next.size === hoverSet.size && [...next].every((n) => hoverSet.has(n))) return;
    hoverSet = next;
    mark();
    need();
  }

  // Fahrtenliste (Desktop) bzw. Zeitstreifen (Handy)
  const doy = (t) => { const [d, m, y] = t.p.datum.split(".").map(Number); return (new Date(y, m - 1, d) - new Date(y, 0, 1)) / 86400000; };
  const GAPF = 0.028, pos = [];
  trips.forEach((t, i) => pos.push(Math.max(doy(t) / 365, i ? pos[i - 1] + GAPF : 0)));
  const short = (s) => nice(s).replace(/ (Hbf|Europe|Südkreuz)$/, "").replace(" (Main)", "");
  const bars = trips.map((t, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "y-bar";
    btn.style.setProperty("--p", pos[i]);
    btn.style.setProperty("--k", t.km / longest.km);
    btn.style.setProperty("--i", i);
    btn.setAttribute("aria-label", `${t.p.datum}: ${nice(t.p.start)} nach ${nice(t.p.ziel)}, ${nf(t.km)} km`);
    btn.innerHTML = `<span class="yr-d">${t.p.datum.slice(0, 5)}</span><span class="yr-r">${short(t.p.start)} → ${short(t.p.ziel)}</span><span class="yr-l"></span><span class="yr-k">${nf(t.km)}</span>`;
    const over = () => { if (mode !== "map") return; setHover([i]); caption(tripCap(t)); showTag(i); ensureCity(t.from); ensureCity(t.to); }; // Städte schon beim Darüberfahren vorladen
    const out = () => { if (hoverSet.has(i) && hoverSet.size === 1) { setHover([]); caption(); showTag(-1); } };
    btn.addEventListener("pointerenter", over);
    btn.addEventListener("focus", over);
    btn.addEventListener("pointerleave", out);
    btn.addEventListener("blur", out);
    btn.addEventListener("click", () => playTrip(t, { fromEl: btn }));
    el.track.appendChild(btn);
    return btn;
  });
  const tag = el.track.querySelector("#ytag");
  function showTag(i) {
    if (!tag) return;
    if (i < 0) { tag.hidden = true; return; }
    const t = trips[i];
    tag.textContent = `${t.p.datum.slice(0, 6)} · ${nf(t.km)} km`;
    tag.style.setProperty("--p", pos[i]);
    tag.style.setProperty("--k", t.km / longest.km);
    tag.hidden = false;
  }
  const mark = () => bars.forEach((b, i) => { b.classList.toggle("on", hoverSet.has(i)); b.classList.toggle("cur", !!ride && ride.t.no === i); });

  el.caption.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) playTrip(trips[Number(b.dataset.go)]); });

  // ---------------- ICE-Fahrt ----------------
  function posAt(t, s) {
    const n = t.pts.length;
    if (s <= 0 || s >= t.len) {
      const [a, b] = s <= 0 ? [t.pts[0], t.pts[Math.min(3, n - 1)]] : [t.pts[Math.max(0, n - 4)], t.pts[n - 1]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = s <= 0 ? s : s - t.len, o = s <= 0 ? a : b;
      return [o[0] + ((b[0] - a[0]) / l) * d, o[1] + ((b[1] - a[1]) / l) * d];
    }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t.cum[m] < s) lo = m; else hi = m; }
    const k = (s - t.cum[lo]) / (t.cum[hi] - t.cum[lo] || 1);
    return [t.pts[lo][0] + (t.pts[hi][0] - t.pts[lo][0]) * k, t.pts[lo][1] + (t.pts[hi][1] - t.pts[lo][1]) * k];
  }
  function dirAt(t, s) {
    const a = posAt(t, s - 0.12), b = posAt(t, s + 0.05);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }
  const wrapA = (d) => Math.atan2(Math.sin(d), Math.cos(d));
  // Richtung der Strecke über ±0,6 km gemittelt (enge Kurven, z. B. vor Köln, drehen die Kamera nicht mehr ruckartig)
  function dirWin(t, s, a, b) {
    const p = posAt(t, s - a), q = posAt(t, s + b), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  }
  let headSm = null; // geglätteter Kurs der Verfolgerkamera
  function followView(t, s, smooth = false) {
    const p = posAt(t, s - 0.07), [tx2, ty2] = dirWin(t, Math.min(s, t.len - 0.9) - 0.07, 0.9, 0.9); // Kurs vor dem Bahnhofsende festhalten: kein Schwenk in den letzten Kurven
    const dx = -ty2 * 0.8 + tx2 * 0.6, dy = tx2 * 0.8 + ty2 * 0.6, l = Math.hypot(dx, dy);
    let b = Math.atan2(-dx / l, -dy / l);
    if (smooth) {
      // zusätzlich zeitlich glätten, damit der Kurs gleitet statt zu springen
      const now = performance.now();
      if (headSm && headSm.t === t && now - headSm.at < 300) {
        if (now > headSm.at) { b = headSm.b + wrapA(b - headSm.b) * (1 - Math.exp(-(now - headSm.at) / 750)); headSm = { t, b, at: now }; } else b = headSm.b;
      } else headSm = { t, b, at: now };
    }
    return { tx: p[0], ty: p[1], tz: 0.003, dist: 0.17, pitch: 1.08, bearing: b };
  }
  let seq = null, epoch = 0;
  const run = (steps) => new Promise((res) => { const my = epoch; seq = { steps, t0: performance.now(), done: () => res(my === epoch) }; need(); });
  function stepSeq(now) {
    let t = now - seq.t0;
    for (const st of seq.steps) {
      if (t <= st.dur) { Object.assign(cam, st.dyn(clamp(t / st.dur, 0, 1))); return; }
      t -= st.dur;
    }
    Object.assign(cam, seq.steps[seq.steps.length - 1].dyn(1));
    const d = seq.done;
    seq = null;
    d();
  }
  function abort() {
    epoch++;
    holdMap = false;
    endDepart();
    if (seq) { const d = seq.done; seq = null; d(); }
    fly = null;
  }

  async function playTrip(t, { fromEl, covered } = {}) {
    // nur wenn man schon am Startbahnhof der Fahrt steht, geht es direkt los; an einem Durchgangsbahnhof (z. B. Köln bei
    // München → Lille) oder Zielbahnhof beginnt die Fahrt wie von der Karte: Blende mit Titel, dann am Startbahnhof
    const fromStation = !covered && mode === "station" && here === t.from;
    const wasMap = inMap();
    // sofort raus aus dem Karten-Modus: keine Hover-Fenster mehr, während der Übergang lädt
    mode = "go";
    hoverStation = null; el.tip.hidden = true; el.fact.classList.remove("on");
    abort();
    clearRoute();
    setHover([]);
    const my = epoch;
    headSm = null;
    // Übergang aus der Karte: gewählte Zeile bzw. Strecke wächst zur schwarzen Fläche. Bis sie den Bildschirm
    // füllt, bleiben Karte, Überschrift und Fahrtenliste unverändert stehen.
    const covering = covered ? Promise.resolve() : !fromStation ? cover(t, fromEl) : null;
    if (covering && wasMap) holdMap = true;
    if (!covering) { hideStation(); el.root.classList.add("station", "riding"); }
    caption(tripCap(t));
    keepSet = new Set([t.from, t.to]);
    trimCities();
    wantRoute(t); // Umgebung an Ab- und Ankunft lädt schon während der Blende
    if (covering) await covering;
    if (my !== epoch) return;
    // der Bildschirm ist jetzt schwarz: Oberfläche umschalten und die Karte ohne Gleiten an den neuen Platz setzen
    if (covering) {
      hideStation();
      el.root.classList.add("station", "riding");
      holdMap = false;
      ox = OX(); hy = HY();
    }
    await Promise.all([ensureCity(t.from), ensureCity(t.to)]);
    if (my !== epoch) return;
    // Kopfbahnhöfe (Frankfurt, München): Zugspitze am Gleisende. Durchgangsbahnhöfe (through): der Zug steht bei Abfahrt
    // und Ankunft mit seiner Mitte am Bahnhof
    const trainLen = (ICE.length * (CAR + GAP) - GAP) / 1000;
    const thruFrom = !!SPOT[t.from.key]?.through, thruTo = !!SPOT[t.to.key]?.through;
    // stopShift (m): wo die Bahnsteige weiter in Fahrtrichtung liegen als der Stationspunkt (Südkreuz: Ringbahnhalle)
    const shF = (SPOT[t.from.key]?.stopShift || 0) / 1000, shT = (SPOT[t.to.key]?.stopShift || 0) / 1000;
    ride = { t, s: thruFrom ? trainLen / 2 - shF : 0.17 };
    mode = "ride";
    focus = null; focusK = 0;
    mark();
    const L = t.len, s0 = ride.s, s1 = s0 + 0.57, s2 = s1 + 1.0, sB = Math.max(s2, L - 1.6);
    const sEnd = thruTo ? L + trainLen / 2 + shT : L - 0.03, sC = Math.max(sEnd - 0.57, sB + 0.05);
    const fr = frameBox(t.bbox, 0.45, 0.5, 0.42);
    const at = (s) => { ride.s = s; liveCard(t, s / L); };
    // aus der Karte: erst kurz am Startbahnhof stehen (Stadt baut sich auf, oben steht, wo man losfährt),
    // dann fährt die Kamera an den Zug heran
    const depart = !fromStation && !!SPOT[t.from.key];
    if (depart) { Object.assign(cam, stationView(t.from)); showDepart(t); }
    else if (!fromStation) Object.assign(cam, followView(t, s0));
    const c0 = { ...cam };
    if (!depart) showRideCard(t);
    if (covering) uncover();
    const near = { ...c0, dist: c0.dist * 0.88 };
    let carded = !depart;
    // Dauer der Zoom-Schritte wächst mit der Drehung (Kurs der Strecke gegen Nordansicht), damit schnelle Kurven nicht schlagartig drehen
    const A3 = Math.abs(wrapA(followView(t, s1).bearing - fr.bearing)), A5 = Math.abs(wrapA(followView(t, sC).bearing - fr.bearing));
    const steps = [
      ...(depart ? [{ dur: 2900, dyn: (k) => {
        if (k > 0.86 && !carded) { carded = true; endDepart(); showRideCard(t); }
        return tween(c0, near, k); // langsam ein Stück näher heran
      } }] : []),
      { dur: (fromStation ? 1400 : depart ? 1900 : 200) + (fromStation || depart ? (1300 * Math.abs(wrapA(followView(t, s0).bearing - (depart ? near : c0).bearing))) / Math.PI : 0), dyn: (k) => tween(depart ? near : c0, followView(t, s0), k) },
      { dur: 2600, dyn: (k) => { const s = s0 + 0.57 * k ** 2.4; at(s); return followView(t, s, true); } },
      { dur: 2800 + (1600 * A3) / Math.PI, dyn: (k) => { const s = s1 + (s2 - s1) * k; at(s); return tween(followView(t, s, true), fr, k ** 1.6); } },
      { dur: clamp(1400 + t.km * 3.3, 1800, 4500), dyn: (k) => { at(s2 + (sB - s2) * k); return fr; } },
      { dur: 2800 + (1600 * A5) / Math.PI, dyn: (k) => { const s = sB + (sC - sB) * k; at(s); return tween(fr, followView(t, s, true), 1 - (1 - k) ** 1.6); } },
      { dur: 2600, dyn: (k) => { const s = sC + (sEnd - sC) * (1 - (1 - k) ** 2.4); at(s); return followView(t, s, true); } },
    ];
    if (!(await run(steps))) return;
    const c1 = { ...cam };
    if (!(await run([{ dur: 1500 + (1500 * Math.abs(wrapA(stationView(t.to).bearing - c1.bearing))) / Math.PI, dyn: (k) => tween(c1, stationView(t.to), k) }]))) return;
    arriveAt(t.to);
  }
  // Abfahrt: Überschrift am Startbahnhof während der kurzen Pause vor der Fahrt
  function showDepart(t) {
    departing = true;
    const [town] = SPOT[t.from.key].city.split(" · ");
    el.head.innerHTML = `<p class="mono sh-kick">Abfahrt · ${t.p.datum.slice(0, 6)} · ${t.p.abfahrt} Uhr</p><h1 class="sh-name">${t.from.name}</h1><p class="sh-land">${town} <span class="g">→ ${t.to.name}</span></p>${(() => { const s = storyFor(t); return s ? `<p class="sh-story"><b>${s.tag}</b> ${s.line}</p>` : ""; })()}<p class="mono sh-sub">${t.p.zuege.split(",")[0]} · ${nf(t.km)} km · ${hm(t.minutes)}</p>`;
    el.head.classList.add("on");
    el.root.classList.add("depart");
    maskUntil = performance.now() + 1600; // Pixel hinter der Schrift aussparen, solange sie einblendet
  }
  function endDepart() {
    if (!departing) return;
    departing = false;
    el.root.classList.remove("depart");
    el.head.classList.remove("on");
  }
  function arriveAt(s) {
    ride = null;
    mark();
    el.root.classList.remove("riding");
    here = s; viewIdx = 0;
    keepSet = new Set([s]);
    trimCities(); // Startbahnhof der Fahrt freigeben
    focus = s; focusK = 1;
    mode = "station";
    showStation(s);
    need();
  }
  // Überspringen: statt quer durchs Land zu fliegen blendet der Bildschirm kurz auf Schwarz ("Angekommen: Ziel"),
  // die Kamera steht danach direkt am Zielbahnhof, und die Blende öffnet sich dort
  async function skipRide(t) {
    abort();
    const my = epoch;
    mode = "go";
    if (!wipeEl) { ride = null; mark(); Object.assign(cam, stationView(t.to)); arriveAt(t.to); return; }
    wipeEl.className = "wipe";
    wipeEl.innerHTML = `<div class="grow"></div><div class="g-title"><span class="mono">Angekommen · ${t.p.ankunft} Uhr</span><b>${nice(t.p.ziel)}</b></div>`;
    const g = wipeEl.querySelector(".grow"), tt = wipeEl.querySelector(".g-title");
    Object.assign(g.style, { left: 0, top: 0, width: innerWidth + "px", height: innerHeight + "px", borderRadius: 0 });
    if (g.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-out", fill: "forwards" });
      tt.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 280, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" });
    } else tt.style.opacity = 1;
    await new Promise((r) => setTimeout(r, 1150));
    if (my !== epoch) return;
    ride = null; mark();
    Object.assign(cam, stationView(t.to));
    arriveAt(t.to);
    ox = OX(); hy = HY();
    need();
    uncover();
  }

  // Übergang aus der Statistik: der Bildschirm blendet noch auf der Statistik zu Schwarz (mit Titel), erst darunter
  // wird auf die Karte gewechselt; die Fahrt bzw. der Flug zum Bahnhof startet danach direkt, die Blende öffnet sich dort
  async function blackTitle(kick, title) {
    if (!wipeEl) return;
    wipeEl.className = "wipe";
    wipeEl.innerHTML = `<div class="grow"></div><div class="g-title"><span class="mono">${kick}</span><b>${title}</b></div>`;
    const g = wipeEl.querySelector(".grow"), tt = wipeEl.querySelector(".g-title");
    Object.assign(g.style, { left: 0, top: 0, width: innerWidth + "px", height: innerHeight + "px", borderRadius: 0 });
    if (g.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: "ease-out", fill: "forwards" });
      tt.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 480, delay: 300, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" });
    } else tt.style.opacity = 1;
    await new Promise((r) => setTimeout(r, 1250));
  }
  async function rideFromStats(i, swap) {
    const t = trips[i], s = storyFor(t);
    await blackTitle(`${s ? s.tag + " · " : ""}${t.p.datum} · ${nf(t.km)} km`, `${short(t.p.start)} → ${short(t.p.ziel)}`);
    swap();
    await playTrip(t, { covered: true });
  }
  async function stationFromStats(key, swap) {
    const s = stations.get(key);
    if (!s) return swap();
    await blackTitle(`${s.visits}× hier gewesen`, short(s.key));
    swap();
    await enterStation(s, { covered: true });
  }

  // Übergang: die gewählte Zeile (oder Strecke) dehnt sich zur schwarzen Fläche, danach öffnet sich ein Kreis
  const wipeEl = el.wipe;
  function cover(t, fromEl) {
    return new Promise((res) => {
      if (!wipeEl) return res();
      if (fromEl) {
        // der schwarze Hover-Block der Zeile wird kopiert (gleiche Lage, gleicher Inhalt) und wächst:
        // erst zur ganzen Breite, dann nach oben und unten, bis der Bildschirm schwarz ist
        const r = fromEl.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
        const title = `${short(t.p.start)} → ${short(t.p.ziel)}`;
        wipeEl.className = "wipe";
        wipeEl.innerHTML = `<div class="grow"><div class="g-row" style="--k:${fromEl.style.getPropertyValue("--k")};width:${r.width}px;height:${r.height}px">${fromEl.innerHTML}</div></div>
          <div class="g-title"><span class="mono">${t.p.datum} · ${nf(t.km)} km</span><b>${title}</b></div>`;
        const g = wipeEl.querySelector(".grow"), row = wipeEl.querySelector(".g-row"), tt = wipeEl.querySelector(".g-title");
        if (!g.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
          Object.assign(g.style, { left: 0, top: 0, width: vw + "px", height: vh + "px", borderRadius: 0 });
          row.style.opacity = 0; tt.style.opacity = 1;
          return setTimeout(res, 200);
        }
        const box = (x, y, w, h, rad) => ({ left: x + "px", top: y + "px", width: w + "px", height: h + "px", borderRadius: rad + "px" });
        const midY = r.top + r.height / 2, band = r.height * 1.6;
        g.animate([
          { ...box(r.left, r.top, r.width, r.height, 10), offset: 0 },
          { ...box(0, midY - band / 2, vw, band, 6), offset: 0.38, easing: "cubic-bezier(0.8, 0, 0.2, 1)" },
          { ...box(0, 0, vw, vh, 0), offset: 1 },
        ], { duration: 1050, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "forwards" });
        // der Zeileninhalt fährt kurz mit und verschwindet, dann steht der Titel der Fahrt groß im Schwarz
        row.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(24px)" }], { duration: 380, easing: "ease-in", fill: "forwards" });
        tt.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 760, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" });
        setTimeout(res, 1350);
      } else {
        projectSegs();
        const pts = [];
        for (let i = 0; i < t.g.length; i += 6) { const c = cs(t.g[i], t.g[i + 1], 0); if (c[2] > NEAR) pts.push(`${sx(c).toFixed(1)},${sy(c).toFixed(1)}`); }
        // Klick auf eine Strecke: die Linie wird zur schwarzen Fläche, darin steht groß, von wo nach wo es geht
        wipeEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts.join(" ")}" /></svg>
          <div class="g-title"><span class="mono">${t.p.datum} · ${nf(t.km)} km</span><b>${short(t.p.start)} → ${short(t.p.ziel)}</b></div>`;
        wipeEl.className = "wipe in";
        const tt = wipeEl.querySelector(".g-title");
        if (tt.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches)
          tt.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 560, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" });
        else tt.style.opacity = 1;
        setTimeout(res, 1450); // Zeit, um den Titel zu lesen
      }
    });
  }
  function uncover() {
    // die schwarze Fläche bleibt als Hintergrund der Blende, der Titel schrumpft mit dem Kreis weg
    wipeEl.querySelectorAll(".grow, svg").forEach((x) => x.remove());
    wipeEl.className = "wipe out";
    setTimeout(() => { if (wipeEl.className === "wipe out") { wipeEl.className = "wipe"; wipeEl.innerHTML = ""; } }, 820);
  }

  // Karte während der Fahrt
  function cardOn(min) {
    el.card.classList.toggle("min", min);
    const h = el.card.querySelector(".c-handle");
    if (h) h.addEventListener("click", () => el.card.classList.toggle("min"));
    el.card.classList.add("on");
  }
  function showRideCard(t) {
    el.card.innerHTML = `<button type="button" class="c-handle" aria-label="Karte ein- oder ausklappen"></button>
      <div class="c-top"><span class="c-kick">Unterwegs · ${t.p.datum} · ${t.p.zuege}</span><button type="button" class="pill" id="c-stop">Überspringen ▸</button></div>
      <h2 class="c-name">${nice(t.p.start)}<br><span class="g">→ ${nice(t.p.ziel)}</span></h2>
      ${(() => { const s = storyFor(t); return s ? `<p class="c-story"><b>${s.tag}</b> ${s.line}</p>` : ""; })()}
      <div class="c-nums"><div><b id="r-time">${t.p.abfahrt}</b><span>Uhrzeit</span></div><div><b id="r-km">0</b><span>von ${nf(t.km)} km</span></div><div><b>${t.p.ankunft}</b><span>Ankunft</span></div></div>`;
    el.card.querySelector("#c-stop").addEventListener("click", () => skipRide(t));
    cardOn(false);
  }
  let lastLive = "";
  function liveCard(t, k) {
    const d = new Date(t.t0 + (t.t1 - t.t0) * clamp(k, 0, 1));
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`, km = nf(t.km * clamp(k, 0, 1));
    if (time + km === lastLive) return;
    lastLive = time + km;
    const a = el.card.querySelector("#r-time"), b = el.card.querySelector("#r-km");
    if (a) a.textContent = time;
    if (b) b.textContent = km;
  }

  // Zug als schattierte Flächen in die Szene
  const ICE = buildICE();
  function drawTrain(b, t, sHead) {
    const items = [];
    const toWorld = (sf, x, y, z) => {
      const s = sf - (CAR - x) / 1000, p = posAt(t, s), q = posAt(t, s + 0.002), r = posAt(t, s - 0.002);
      let dx = q[0] - r[0], dy = q[1] - r[1];
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      return [p[0] - dy * (y / 1000), p[1] + dx * (y / 1000), z / 1000];
    };
    for (let ci = 0; ci < ICE.length; ci++) {
      const car = ICE[ci], V = car.V, nv = V.length / 3, sf = sHead - (ci * (CAR + GAP)) / 1000;
      const Wp = new Array(nv);
      for (let i = 0; i < nv; i++) Wp[i] = toWorld(sf, V[3 * i], V[3 * i + 1], V[3 * i + 2]);
      for (const f of car.F) {
        const pts = f.i.map((i) => Wp[i]);
        let nx = 0, ny = 0, nz = 0;
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k], q = pts[(k + 1) % pts.length];
          nx += (p[1] - q[1]) * (p[2] + q[2]); ny += (p[2] - q[2]) * (p[0] + q[0]); nz += (p[0] - q[0]) * (p[1] + q[1]);
        }
        if (nx * (camX - pts[0][0]) + ny * (camY - pts[0][1]) + nz * (camZ - pts[0][2]) <= 0) continue;
        const C = pts.map((p) => cs(...p));
        if (C.some((c) => c[2] < NEAR)) continue;
        const nl = Math.hypot(nx, ny, nz) || 1;
        const lam = Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nl);
        let d = 0;
        for (const c of C) d += c[2];
        items.push({ C, lam, d: d / C.length, polys: (f.polys || []).map((pg) => ({ dark: pg.fill === "#2b2b2b", C: pg.pts.map((p) => cs(...toWorld(sf, ...p))) })) });
      }
    }
    items.sort((p, q) => q.d - p.d);
    b.lineJoin = "round";
    for (const it of items) {
      b.fillStyle = gray(0.04 + 0.22 * (1 - it.lam)); b.strokeStyle = gray(0.85); b.lineWidth = 1.1;
      b.beginPath(); it.C.forEach((c, k) => (k ? b.lineTo(sx(c), sy(c)) : b.moveTo(sx(c), sy(c)))); b.closePath();
      b.fill(); b.stroke();
      for (const pg of it.polys) {
        if (pg.C.some((c) => c[2] < NEAR)) continue;
        b.fillStyle = gray(pg.dark ? 1 : 0.82);
        b.beginPath(); pg.C.forEach((c, k) => (k ? b.lineTo(sx(c), sy(c)) : b.moveTo(sx(c), sy(c)))); b.closePath();
        b.fill();
      }
    }
  }

  // Städte sind groß (zehntausende Flächen). Es bleibt immer nur die Stadt geladen, die gerade gebraucht wird
  // (Bahnhof, an dem man steht, bzw. Start und Ziel der laufenden Fahrt); zum Vorladen beim Darüberfahren
  // höchstens zwei. Alles andere wird freigegeben und baut auch im Hintergrund nicht weiter.
  const MAX_CITIES = 2;
  let cityLRU = [], keepSet = new Set();
  const inUse = (s) => s === here || keepSet.has(s) || (!!ride && (s === ride.t.from || s === ride.t.to));
  function dropCity(s) {
    if (s.city && typeof s.city === "object") s.city.dead = true;
    s.city = null; s.cityP = null;
    s.cityGen = (s.cityGen || 0) + 1;
    cityLRU = cityLRU.filter((x) => x !== s);
  }
  // nur die gerade gebrauchten Städte behalten
  function trimCities() { for (const s of cityLRU.slice()) if (!inUse(s)) dropCity(s); }
  function ensureCity(s) {
    if (!SPOT[s.key]) return Promise.resolve(null);
    cityLRU = cityLRU.filter((x) => x !== s);
    cityLRU.push(s);
    for (const o of cityLRU.slice()) if (cityLRU.length > MAX_CITIES && o !== s && !inUse(o)) dropCity(o);
    if (s.city && typeof s.city === "object") return Promise.resolve(s.city);
    if (!s.cityP) {
      const gen = (s.cityGen = (s.cityGen || 0) + 1);
      const alive = () => s.cityGen === gen;
      s.city = "loading";
      // neu zeichnen, wenn die Stadt wächst, aber nur, wenn sie gerade zu sehen ist
      const grow = () => { if (alive() && cityCandidate() === s) need(); };
      s.cityP = loadCity(s.key, base(s), s.kx, { ...SPOT[s.key], origin: SPOT[s.key].c, track: trackSegs(s), corr: [CORR_M, CORR_MAX], alive }, grow).then((c) => {
        if (!c || !alive()) { if (c) c.dead = true; return null; }
        stationCluster(c, SPOT[s.key]);
        s.city = c;
        return c;
      });
    }
    return s.cityP;
  }

  // ---------------- Bahnhof ----------------
  async function enterStation(s, { covered } = {}) {
    if (!SPOT[s.key] || seq) return;
    fly = null;
    clearRoute();
    hoverStation = null;
    el.tip.hidden = true;
    el.tip.hidden = true; el.fact.classList.remove("on");
    mode = "enter"; // schon während des Ladens: keine Hover-Fenster
    el.root.classList.add("loading");
    keepSet = new Set([s]);
    await ensureCity(s);
    el.root.classList.remove("loading");
    here = s; viewIdx = 0; focus = s;
    trimCities(); // vorher besuchte Städte freigeben
    mode = "enter";
    showStation(s);
    if (covered) uncover();
    const a = { ...cam };
    fly = { a, b: stationView(s), t0: performance.now(), dur: 2100, onK: (k) => (focusK = clamp(k * 1.8, 0, 1)), done: () => { mode = "station"; need(); } };
    need();
  }
  function leaveStation(done) {
    if (!here) return;
    abort();
    hideStation();
    mode = "leave";
    const a = { ...cam }, b = overview(), wasFocus = focusK;
    fly = { a, b, t0: performance.now(), dur: 1800, onK: (k) => { focusK = wasFocus * (1 - clamp((k - 0.35) / 0.55, 0, 1)); if (k > 0.5) el.root.classList.remove("station"); },
      done: () => { mode = "map"; here = null; focus = null; focusK = 0; keepSet.clear(); trimCities(); caption(); done && done(); need(); } };
    need();
  }
  // zurück zur Übersicht (Logo, Escape), egal von wo
  function home() {
    if (mode === "map" && !fly) return;
    if (mode === "station" || mode === "enter") return leaveStation();
    abort();
    ride = null; mark();
    hideStation();
    el.root.classList.remove("riding");
    if (wipeEl) { wipeEl.className = "wipe"; wipeEl.innerHTML = ""; }
    mode = "leave";
    const a = { ...cam };
    fly = { a, b: overview(), t0: performance.now(), dur: 1600, onK: (k) => { if (k > 0.5) el.root.classList.remove("station"); }, done: () => { mode = "map"; here = null; focus = null; focusK = 0; keepSet.clear(); trimCities(); caption(); need(); } };
    need();
  }
  function hideStation() {
    el.card.classList.remove("on");
    el.head.classList.remove("on");
  }
  // Überschrift und Abfahrtstafel des Bahnhofs
  function showStation(s) {
    const starts = trips.filter((t) => t.from === s), ends = trips.filter((t) => t.to === s), thru = trips.filter((t) => s.thru.has(t.no) && t.from !== s && t.to !== s);
    const [town, land = "Deutschland"] = SPOT[s.key].city.split(" · ");
    el.head.innerHTML = `<h1 class="sh-name">${s.name}</h1><p class="sh-land">${town} · ${land}</p><p class="mono sh-sub">${s.visits}× hier gewesen · ${starts.length} Abfahrten · ${ends.length} Ankünfte</p>`;
    el.head.classList.add("on");
    maskUntil = performance.now() + 1400; // so lange läuft die Einblendung der Überschrift
    el.root.classList.add("station");
    // Fahrten am Bahnhof: Pfeil zeigt die Richtung (→ weg von hier, ← hierher), darunter Zeit, Datum, Zug und Strecke
    // Symbole: Pfeil weg vom Bahnhofsbalken (Abfahrt), Pfeil hin zum Balken (Ankunft), Pfeil quer durch den Balken (Durchfahrt)
    const SV = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const ICON = {
      ab: SV('<path d="M4.5 5v14"/><path d="M9 12h11"/><path d="m16 8 4 4-4 4"/>'),
      an: SV('<path d="M19.5 5v14"/><path d="M4 12h11"/><path d="m11 8 4 4-4 4"/>'),
      thru: SV('<path d="M12 4v16"/><path d="M3 12h18" stroke-dasharray="3 3.2"/><path d="m17 8 4 4-4 4"/>'),
    };
    const row = (t, kind) => {
      const st = storyFor(t), d6 = t.p.datum.slice(0, 6);
      const arrow = ICON[kind];
      const title = kind === "ab" ? t.to.name : kind === "an" ? t.from.name : `${short(t.from.key)} → ${short(t.to.key)}`;
      const kick = kind === "ab" ? `Abfahrt ${t.p.abfahrt} Uhr · ${d6}` : kind === "an" ? `Ankunft ${t.p.ankunft} Uhr · ${d6}` : `Zwischenhalt · ${d6}`;
      return `<button type="button" class="b-row ${kind}" data-trip="${t.no}" aria-label="${kick}: ${title}, mitfahren">
        <span class="b-arrow" aria-hidden="true">${arrow}</span>
        <span class="b-main"><span class="b-kick">${kick}</span><span class="b-dest">${title}</span><span class="b-sub">${st ? `<b>${st.tag}</b>` : ""}${nf(t.km)} km · ${hm(t.minutes)} · ${t.p.zuege.split(",")[0]}</span></span>
        <span class="b-go">Mitfahren ▸</span></button>`;
    };
    const sec = (sym, name, sub, list, kind) => (list.length ? `<p class="b-title"><i>${sym}</i>${name}<small>${sub}</small></p>${list.map((t) => row(t, kind)).join("")}` : "");
    el.card.innerHTML = `<button type="button" class="c-handle" aria-label="Karte ein- oder ausklappen"></button>
      <div class="c-top"><button type="button" class="pill dark" id="c-back">← Karte</button></div>
      <p class="b-hint"><span class="d-only">Klick auf eine Fahrt: noch einmal mitfahren</span><span class="m-only">Tipp auf eine Fahrt: noch einmal mitfahren</span></p>
      <div class="board">
        ${sec(ICON.ab, "Abfahrten", "wohin ich von hier gefahren bin", starts, "ab")}
        ${sec(ICON.an, "Ankünfte", "woher ich hierher gekommen bin", ends, "an")}
        ${sec(ICON.thru, "Durchfahrten", "Fahrten, die hier nur gehalten haben, ohne dass ich ein- oder ausgestiegen bin", thru, "thru")}
      </div>`;
    el.card.querySelector("#c-back").addEventListener("click", () => leaveStation());
    el.card.querySelectorAll("[data-trip]").forEach((b) => {
      const no = Number(b.dataset.trip);
      b.addEventListener("click", () => playTrip(trips[no]));
      b.addEventListener("pointerenter", () => setHover([no]));
      b.addEventListener("pointerleave", () => setHover([]));
    });
    cardOn(W < 700);
  }

  // ---------------- Zeiger auf der Karte ----------------
  const pick = (X, Y, r0 = 14) => {
    let best = null, bd = Infinity;
    for (const h of hits) { const d = Math.hypot(X - h.X, Y - h.Y); if (d < Math.max(r0, h.r + 6) && d < bd) { bd = d; best = h.s; } }
    return best;
  };
  // nächster Abschnitt im Bild: alle Fahrten darauf
  // Strecke unter dem Zeiger: man muss die Linie nicht genau treffen (Umkreis PICK_R), und die gewählte Strecke
  // bleibt, bis eine andere deutlich näher ist (STICK), damit es zwischen eng beieinander liegenden Linien nicht flackert
  const PICK_R = 30, STICK = 10;
  const segKey = segs.map((s) => s.trips.slice().sort((a, b) => a - b).join());
  function pickSeg(X, Y, r0 = PICK_R) {
    if (introP() < 1) return null;
    let best = -1, bd = r0, curD = Infinity;
    for (let i = 0; i < segs.length; i++) {
      const px = segScr[4 * i];
      if (px !== px) continue;
      const py = segScr[4 * i + 1], dx = segScr[4 * i + 2] - px, dy = segScr[4 * i + 3] - py;
      // schnelle Vorprüfung über das Rechteck des Stücks
      if (X < Math.min(px, px + dx) - r0 - STICK || X > Math.max(px, px + dx) + r0 + STICK || Y < Math.min(py, py + dy) - r0 - STICK || Y > Math.max(py, py + dy) + r0 + STICK) continue;
      const l2 = dx * dx + dy * dy || 1e-9, k = clamp(((X - px) * dx + (Y - py) * dy) / l2, 0, 1);
      const d = Math.hypot(px + dx * k - X, py + dy * k - Y);
      if (routeKey && segKey[i] === routeKey && d < curD) curD = d;
      if (d < bd) { bd = d; best = i; }
    }
    if (routeKey && curD < r0 + STICK && curD <= bd + STICK) return routeKey.split(",").map(Number);
    return best < 0 ? null : segKey[best].split(",").map(Number);
  }
  // Fakten-Karte gleitet dem Zeiger weich hinterher, statt zu springen
  const factPos = { x: 0, y: 0, tx: 0, ty: 0, raf: 0, fresh: true };
  function moveFact() {
    factPos.raf = 0;
    factPos.x += (factPos.tx - factPos.x) * 0.22; factPos.y += (factPos.ty - factPos.y) * 0.22;
    el.fact.style.transform = `translate(${factPos.x.toFixed(1)}px, ${factPos.y.toFixed(1)}px)`;
    if (Math.abs(factPos.tx - factPos.x) + Math.abs(factPos.ty - factPos.y) > 0.5) factPos.raf = requestAnimationFrame(moveFact);
  }
  function placeFact(cx, cy) {
    // rechts vom Zeiger, am Bildrand links davon
    factPos.tx = cx + 22 + 260 > W ? cx - 22 - 260 : cx + 22;
    factPos.ty = clamp(cy - 40, 70, H - 300);
    if (factPos.fresh) { factPos.x = factPos.tx; factPos.y = factPos.ty; factPos.fresh = false; }
    if (!factPos.raf) factPos.raf = requestAnimationFrame(moveFact);
  }
  // kurz verzögert lösen: wer die Linie kurz verlässt, verliert die Auswahl nicht sofort
  let clearTimer = 0;
  const cancelClear = () => { clearTimeout(clearTimer); clearTimer = 0; };
  el.canvas.addEventListener("pointerdown", (e) => { lastInput = performance.now(); drag = { x: e.clientX, y: e.clientY, moved: 0 }; });
  el.canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" || e.pointerType === "pen") { lens.tx = e.clientX; lens.ty = e.clientY; if (!lens.on) { lens.on = true; lens.x = e.clientX; lens.y = e.clientY; } need(); }
    if (drag) { drag.moved += Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; return; }
    // außerhalb der Übersicht ist der Hintergrund nicht klickbar: normaler Mauszeiger
    if (mode !== "map" || fly || seq) { el.canvas.style.cursor = ""; return; }
    const s = pick(e.clientX, e.clientY);
    if (s !== hoverStation) { hoverStation = s; need(); if (s && SPOT[s.key]) ensureCity(s); } // Stadt schon beim Darüberfahren vorladen
    el.tip.hidden = !s;
    if (s) {
      el.tip.innerHTML = `<b>${s.name}</b><span>${s.visits}× dort · ${s.thru.size} Fahrten${SPOT[s.key] ? " · Klick: hinein" : ""}</span>`;
      el.tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    }
    const nos = s || (e.pointerType !== "mouse" && e.pointerType !== "pen") ? null : pickSeg(e.clientX, e.clientY);
    if (nos) {
      cancelClear();
      const key = nos.join();
      if (key !== routeKey) {
        routeKey = key;
        setHover(nos);
        caption(tripCap(trips[nos[0]])); showTag(nos[0]); el.fact.innerHTML = factHTML(nos);
      }
      el.fact.classList.add("on");
      placeFact(e.clientX, e.clientY);
    } else if (routeKey && !clearTimer) {
      clearTimer = setTimeout(() => { clearTimer = 0; clearRoute(); }, s ? 0 : 160);
    }
    el.canvas.style.cursor = s || nos ? "pointer" : "default";
  });
  el.canvas.addEventListener("pointerup", (e) => {
    const click = drag && drag.moved < (e.pointerType === "mouse" ? 6 : 14); // Finger wackeln mehr
    drag = null;
    if (!click) return;
    if (mode !== "map" || fly) return;
    const s = pick(e.clientX, e.clientY, e.pointerType === "mouse" ? 14 : 30); // Finger: größere Trefferfläche
    if (s) return enterStation(s);
    const nos = e.pointerType === "mouse" ? (routeKey ? routeKey.split(",").map(Number) : null) : pickSeg(e.clientX, e.clientY, 36);
    if (nos && nos.length) playTrip(trips[nos[0]]); // mehrere Fahrten auf dem Abschnitt: die erste abspielen
  });
  el.canvas.addEventListener("pointercancel", () => (drag = null));
  el.canvas.addEventListener("pointerleave", () => { lens.on = false; need(); el.tip.hidden = true; clearRoute(); if (hoverStation) { hoverStation = null; need(); } });

  let routeKey = "";
  function clearRoute() {
    cancelClear();
    factPos.fresh = true;
    el.fact.classList.remove("on");
    if (routeKey) { routeKey = ""; setHover([]); caption(); showTag(-1); }
  }
  const byLen = trips.slice().sort((a, b) => b.km - a.km);
  const speed = (t) => t.km / (t.minutes / 60);
  const bySpeed = trips.slice().sort((a, b) => speed(b) - speed(a));
  const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  function factHTML(nos) {
    const t = trips[nos[0]];
    if (nos.length > 1) {
      const list = nos.map((no) => trips[no]);
      const km = list.reduce((a, x) => a + x.km, 0);
      return `
        <p class="f-kick">${nos.length} Fahrten auf diesem Abschnitt</p>
        ${(() => { const tg = [...new Set(list.map((x) => storyFor(x)).filter(Boolean).map((s) => s.tag))]; return tg.length ? `<p class="f-story">${tg.join(" · ")}</p>` : ""; })()}
        <p class="f-route">${list.map((x) => `${short(x.p.start)} → ${short(x.p.ziel)}`).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3).join("<br>")}</p>
        <div class="f-grid"><div><b>${nos.length}×</b><span>hier gefahren</span></div><div><b>${nf(km)} km</b><span>zusammen</span></div></div>
        <p class="f-fun">${list.map((x) => x.p.datum.slice(0, 6)).join(" · ")}</p>
        <p class="f-hint">Klick: erste Fahrt (${t.p.datum.slice(0, 6)}) abspielen</p>`;
    }
    const rankLen = byLen.indexOf(t) + 1, rankSpeed = bySpeed.indexOf(t) + 1;
    const stops = Math.max(0, t.p.halte.length - 2);
    const fun = rankLen === 1 ? "Meine längste Fahrt des Jahres." : rankSpeed === 1 ? "Meine schnellste Fahrt des Jahres." : `Platz ${rankLen} von ${trips.length} nach Länge, Platz ${rankSpeed} nach Tempo.`;
    return `
      <p class="f-kick">${DAYS[new Date(t.t0).getDay()]}, ${t.p.datum} · ${t.p.abfahrt}–${t.p.ankunft}</p>
      <p class="f-route">${nice(t.p.start)} → ${nice(t.p.ziel)}</p>
      ${(() => { const s = storyFor(t); return s ? `<p class="f-story"><b>${s.tag}</b> ${s.line}</p>` : ""; })()}
      <div class="f-grid">
        <div><b>${nf(t.km)} km</b><span>Strecke</span></div><div><b>${hm(t.minutes)}</b><span>Fahrzeit</span></div>
        <div><b>${nf(speed(t))} km/h</b><span>im Schnitt</span></div><div><b>${nf((t.km / totalKm) * 100, 1)} %</b><span>meines Jahres</span></div>
      </div>
      <p class="f-fun">${fun} ${stops} Halte unterwegs · ${t.p.zuege}.</p>
      <p class="f-hint">Klick: mitfahren</p>`;
  }
  addEventListener("keydown", (e) => { if (e.key === "Escape") home(); });
  addEventListener("resize", resize);

  caption();
  resize();
  borderT0 = performance.now() + 150;
  introT0 = borderT0 + 1500; // Fahrten starten, noch während sich die Umrisse zeichnen
  need();

  return {
    show() { active = true; resize(); need(); },
    hide() { active = false; },
    home,
    enterStation: (key) => { const s = stations.get(key); if (s) enterStation(s); },
    rideFromStats, stationFromStats,
    playTrip: (i) => playTrip(trips[i]),
    get mode() { return mode; },
    get cam() { return cam; },
  };
}
