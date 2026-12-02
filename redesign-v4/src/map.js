// Tab "Karte": alle Fahrten als Punktraster; ein Klick auf einen Start- oder Zielbahnhof fliegt hinein in die
// Stadt (echte Gebäude aus den OSM-Daten, schattiert und als Punktraster ausgegeben, frei drehbar).
import { Halftone } from "./halftone.js";
import { loadCity, stationCluster } from "./city.js";
import { nice, nf, hm } from "./data.js";
import { buildICE, CAR, GAP } from "./train.js";

// Lo-Fi für Handys und schwache Geräte: gröberes Raster, kein Flimmern, weniger Gebäude, kein Dauerdrehen
export const LOW = matchMedia("(pointer: coarse)").matches || innerWidth < 760 || (navigator.hardwareConcurrency || 8) <= 4;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Bahnhöfe: Gebäude des Bahnhofs (Kreis c/r bzw. Rechteck), Blick (cam -> door), Dachregeln, Höhenkorrekturen
const SPOT = {
  "Frankfurt(Main)Hbf": { c: [-20, 20], r: 230, cam: [168, -12], door: [92, -12], city: "Frankfurt am Main", rise: 0.48, boost: [{ c: [38, 40], r: 12, h: 27 }, { c: [80, -60], r: 45, h: 24 }] },
  "Köln Hbf": { c: [-10, 10], r: 200, cam: [-98, -112], door: [-32, -58], city: "Köln", rise: 0.38 },
  "München Hbf": { c: [40, 0], r: 200, rect: [-125, -105, 206, 100], all: true, cam: [258, 64], door: [198, 56], city: "München", halls: false, lanterns: true },
  "Berlin Südkreuz": { c: [25, 60], r: 175, all: true, cam: [150, -64], door: [66, -26], city: "Berlin", halls: false, hips: false },
  "Augsburg Hbf": { c: [35, 5], r: 120, cam: [131, 41], door: [69, 8], city: "Augsburg", halls: false },
  Bamberg: { c: [-20, -30], r: 70, all: true, cam: [-112, -40], door: [-50, -38], city: "Bamberg", halls: false },
  "Innsbruck Hbf": { c: [-35, -20], r: 110, all: true, cam: [-140, -33], door: [-59, -31], city: "Innsbruck · Österreich", halls: false, hips: false },
  "Lille Europe": { c: [110, 360], r: 130, all: true, cam: [-90, 330], door: [40, 350], city: "Lille · Frankreich", halls: false, hips: false },
};

export function createMap(data, el) {
  const { trips, stations, totalKm } = data;
  const CELL_MAP = LOW ? 8 : 6, CELL_CITY = LOW ? 6 : 4;
  const ht = new Halftone(el.canvas, { cell: CELL_MAP, maxDpr: LOW ? 1 : 2 });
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
  // Bildmitte: auf dem Handy etwas tiefer (oben steht die Überschrift, unten die Zeitleiste)
  // in der Stadt auf dem Handy höher (unten liegt die Bahnhofskarte)
  const HY = () => H * (W < 700 ? (mode === "map" ? 0.5 : 0.34) : 0.46);
  function cs(x, y, z) {
    const dx = x - cam.tx, dy = y - cam.ty;
    const x1 = dx * cb - dy * sb, y1 = dx * sb + dy * cb;
    const vy = y1 - Cy, vz = z - cam.tz - Cz;
    return [x1, vy * cp + vz * sp, vy * sp - vz * cp];
  }
  const OX = () => (W >= 801 && mode === "map" ? W * 0.09 : 0);
  const sx = (c) => W / 2 + OX() + (FOC * c[0]) / c[2];
  const sy = (c) => HY() - (FOC * c[1]) / c[2];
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
  // Handy: flacher draufschauen und die Breite fast ganz nutzen
  const overview = () => (W < 700 ? frameBox(allBox, 0.2, 0.84, 0.5) : frameBox(allBox, 0.45, W < 1200 ? 0.52 : 0.6, 0.62));
  function stationView(s, orbit = 0) {
    const p = SPOT[s.key];
    const W2 = (x, y) => [s.w[0] + (x / 1000) * s.kx, s.w[1] + y / 1000];
    const [dx, dy] = W2(...p.door), [cx2, cy2] = W2(...p.cam);
    return { tx: s.w[0], ty: s.w[1], tz: 0.01, dist: 0.95, pitch: 0.9, bearing: Math.atan2(-(cx2 - dx), -(cy2 - dy)) };
  }
  function tween(a, b, k) {
    const e = ease(k), o = {};
    o.dist = Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * e);
    const wgt = Math.abs(a.dist - b.dist) > 1e-6 ? (a.dist - o.dist) / (a.dist - b.dist) : e;
    o.tx = a.tx + (b.tx - a.tx) * wgt; o.ty = a.ty + (b.ty - a.ty) * wgt;
    o.tz = a.tz + (b.tz - a.tz) * e; o.pitch = a.pitch + (b.pitch - a.pitch) * e;
    let db = b.bearing - a.bearing; db = Math.atan2(Math.sin(db), Math.cos(db));
    o.bearing = a.bearing + db * e;
    return o;
  }

  // ---------------- Zustand ----------------
  let mode = "map"; // "map" | "station"
  let here = null; // Bahnhof im 3D-Blick
  let fly = null; // laufende Kamerafahrt
  let hover = -1; // hervorgehobene Fahrt (Zeitleiste)
  let hoverStation = null;
  let play = null; // abgespielte Fahrt { t, t0 }
  let introT0 = 0;
  const INTRO = 6500;
  let orbit = 0, drag = null, lastInput = 0;
  const introP = () => (introT0 ? clamp((performance.now() - introT0) / INTRO, 0, 1) : 1);
  for (const s of stations.values()) s.introAt = 1;
  for (const t of trips) for (const h of t.p.halte) {
    const s = stations.get(h);
    if (!s) continue;
    let best = 0, bd = Infinity;
    for (let i = 0; i < t.pts.length; i++) { const d = (t.pts[i][0] - s.w[0]) ** 2 + (t.pts[i][1] - s.w[1]) ** 2; if (d < bd) { bd = d; best = i; } }
    s.introAt = Math.min(s.introAt, (t.kmBefore + (t.cum[best] / t.len) * t.km) / totalKm);
  }

  // ---------------- Zeichnen in den Puffer (Graustufen: dunkel = Tinte) ----------------
  const gray = (ink) => { const v = Math.round(255 * (1 - clamp(ink, 0, 1))); return `rgb(${v},${v},${v})`; };
  function pathLine(b, g, upTo = Infinity) {
    let pen = false;
    const n = Math.min(g.length, upTo);
    for (let i = 0; i < n; i += 2) {
      const c = cs(g[i], g[i + 1], 0);
      if (c[2] < NEAR) { pen = false; continue; }
      const X = sx(c), Y = sy(c);
      if (!pen) { b.moveTo(X, Y); pen = true; } else b.lineTo(X, Y);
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
  const stationR = (s) => 2.6 + Math.sqrt(s.visits) * 2.3;

  function drawOverview(b) {
    const P = introP();
    const hov = hover >= 0 ? trips[hover] : play ? play.t : null;
    // Nur ein weicher Pixel-Schein um die Strecken; die exakten Linien zeichnet drawVectors scharf darüber
    b.lineJoin = b.lineCap = "round";
    b.lineWidth = 11;
    b.strokeStyle = gray(hov ? 0.1 : 0.26);
    b.beginPath();
    for (const t of trips) {
      if (t === hov) continue;
      const tp = clamp((P * totalKm - t.kmBefore) / t.km, 0, 1);
      if (tp > 0) pathPartial(b, t, tp);
    }
    b.stroke();
    if (hov) {
      b.lineWidth = 16;
      b.strokeStyle = gray(0.42);
      b.beginPath();
      if (play && play.t === hov) pathPartial(b, hov, play.k);
      else pathLine(b, hov.g);
      b.stroke();
    }
    const onHov = hov ? new Set(hov.p.halte) : null;
    for (const s of [...stations.values()].sort((a, c) => a.visits - c.visits)) {
      if (s.introAt > P + 1e-6) continue;
      const c = cs(s.w[0], s.w[1], 0);
      if (c[2] < NEAR) continue;
      const r = stationR(s) * (s === hoverStation ? 1.35 : 1);
      const dim = onHov && !onHov.has(s.key);
      b.fillStyle = gray(dim ? 0.3 : s.terminal ? 1 : 0.62);
      b.beginPath(); b.arc(sx(c), sy(c), r, 0, 7); b.fill();
      if (!s.terminal) { b.fillStyle = gray(dim ? 0.12 : 0.12); b.beginPath(); b.arc(sx(c), sy(c), r * 0.45, 0, 7); b.fill(); }
    }
  }

  // Stadt um einen Bahnhof, schattierte Flächen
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
  function drawCity(b, s, alpha) {
    const c = s.city;
    b.globalAlpha = alpha;
    // Straßen und Gleise (Boden bleibt weiß)
    b.lineCap = "round";
    b.strokeStyle = gray(0.16);
    b.lineWidth = 6;
    b.beginPath();
    for (const l of c.road) if (l.cls >= 2) pathLine(b, l.g);
    b.stroke();
    b.lineWidth = 3;
    b.beginPath();
    for (const l of c.road) if (l.cls < 2) pathLine(b, l.g);
    b.stroke();
    b.strokeStyle = gray(0.42);
    b.lineWidth = 1.6;
    b.beginPath();
    for (const l of c.rail) pathLine(b, l.g);
    b.stroke();
    // deine Strecken: breiter Pixel-Schein im Raster (die scharfe Linie kommt in drawVectors darüber)
    b.strokeStyle = gray(0.5);
    b.lineWidth = 34;
    b.beginPath();
    if (ride) pathPartial(b, ride.t, clamp(ride.s / ride.t.len, 0, 1));
    else for (const t of trips) if (t.p.halte.includes(s.key)) pathLine(b, t.g);
    b.stroke();
    // Gebäude: nach Grundriss-Abstand von fern nach nah, je Gebäude Wände dann Dach
    const list = [];
    for (const bd of c.buildings) {
      const cc = cs(bd.c[0], bd.c[1], bd.c[2]);
      if (cc[2] < NEAR) continue;
      const X = sx(cc), Y = sy(cc), pr = ((bd.rad + bd.h) * FOC) / cc[2];
      if (X + pr < 0 || X - pr > W || Y + pr < 0 || Y - pr > H || pr < (LOW ? 4 : 1.5)) continue;
      list.push([bd, groundDist(bd)]);
    }
    list.sort((p, q) => q[1] - p[1]);
    const V3 = (bd, i) => cs(bd.V[3 * i], bd.V[3 * i + 1], bd.V[3 * i + 2]);
    const roofs = []; // Dachflächen des Bahnhofs: nach dem Zug noch einmal halbtransparent darüber
    for (const [bd] of list) {
      const P = new Array(bd.V.length / 3);
      let ok = true;
      for (let i = 0; i < P.length; i++) { P[i] = V3(bd, i); if (P[i][2] < NEAR) ok = false; }
      if (!ok) continue;
      const faces = [];
      for (const f of bd.F) {
        const i0 = f.i[0], n = f.n, V = bd.V;
        if (f.kind === 2 ? camZ < V[3 * i0 + 2] : n[0] * (camX - V[3 * i0]) + n[1] * (camY - V[3 * i0 + 1]) + n[2] * (camZ - V[3 * i0 + 2]) <= 0) continue;
        let d = 0;
        for (const i of f.i) d += P[i][2];
        faces.push([f, (f.kind === 0 ? 1e6 : 0) + d / f.i.length]);
      }
      faces.sort((p, q) => q[1] - p[1]);
      for (const [f] of faces) {
        const lam = Math.max(0, f.n[0] * LIGHT[0] + f.n[1] * LIGHT[1] + f.n[2] * LIGHT[2]);
        let ink = f.kind === 0 ? 0.62 - 0.42 * lam : 0.22 - 0.14 * lam;
        if (bd.station) ink = Math.min(0.85, ink * 1.15 + 0.06);
        else ink *= 0.62;
        b.fillStyle = gray(ink);
        b.beginPath();
        f.i.forEach((i, k) => (k ? b.lineTo(sx(P[i]), sy(P[i])) : b.moveTo(sx(P[i]), sy(P[i]))));
        b.closePath();
        b.fill();
        if (bd.station && f.kind !== 0) roofs.push([f, P, ink]);
        // Kanten des Bahnhofs leicht dunkler (gibt Kontur im Raster)
        if (bd.station) {
          b.strokeStyle = gray(Math.min(1, ink + 0.35)); b.lineWidth = 2; b.stroke();
          // Rippen und Glasgiebel der Hallen, Oberlichter: macht die Dachform im Raster lesbar
          if (f.lines) {
            b.strokeStyle = gray(Math.min(1, ink + 0.5));
            b.lineWidth = 1.3;
            b.beginPath();
            for (const [p, q] of f.lines) { b.moveTo(sx(P[p]), sy(P[p])); b.lineTo(sx(P[q]), sy(P[q])); }
            b.stroke();
          }
        }
      }
    }
    b.globalAlpha = 1;
    if (ride) {
      drawTrain(b, ride.t, ride.s);
      // Hallendächer über den Zug legen: er scheint unter der Halle nur noch durch, statt hineinzuklippen
      b.globalAlpha = 0.72;
      for (const [f, P, ink] of roofs) {
        b.fillStyle = gray(ink);
        b.strokeStyle = gray(Math.min(1, ink + 0.35));
        b.lineWidth = 2;
        b.beginPath();
        f.i.forEach((i, k) => (k ? b.lineTo(sx(P[i]), sy(P[i])) : b.moveTo(sx(P[i]), sy(P[i]))));
        b.closePath();
        b.fill();
        b.stroke();
        if (f.lines) {
          b.strokeStyle = gray(Math.min(1, ink + 0.5)); b.lineWidth = 1.3; b.beginPath();
          for (const [p, q] of f.lines) { b.moveTo(sx(P[p]), sy(P[p])); b.lineTo(sx(P[q]), sy(P[q])); }
          b.stroke();
        }
      }
      b.globalAlpha = 1;
    }
  }

  // ---------------- Beschriftungen (scharf, über dem Raster) ----------------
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
  // Scharfe Streckenlinien über dem Raster: die echten Streckendaten in voller Genauigkeit
  function drawVectors(ctx, city, time) {
    ctx.lineJoin = ctx.lineCap = "round";
    if (city) {
      // in der Stadt: weiß umrandetes schwarzes Band, darauf wandernde Striche in Fahrtrichtung
      const list = ride ? [[ride.t, clamp(ride.s / ride.t.len, 0, 1)]] : trips.filter((t) => t.p.halte.includes(city.key)).map((t) => [t, 1]);
      const path = () => { ctx.beginPath(); for (const [t, k] of list) pathPartial(ctx, t, k); };
      path(); ctx.strokeStyle = "rgba(255,255,255,0.96)"; ctx.lineWidth = 14; ctx.stroke();
      path(); ctx.strokeStyle = "#111"; ctx.lineWidth = 8; ctx.stroke();
      path(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.4; ctx.setLineDash([7, 12]); ctx.lineDashOffset = -time * 45; ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    const P = introP();
    const hov = hover >= 0 ? trips[hover] : play ? play.t : null;
    ctx.strokeStyle = hov ? "#c2c2c2" : "#111";
    ctx.lineWidth = hov ? 1.1 : 1.7;
    ctx.beginPath();
    for (const t of trips) {
      if (t === hov) continue;
      const tp = clamp((P * totalKm - t.kmBefore) / t.km, 0, 1);
      if (tp > 0) pathPartial(ctx, t, tp);
    }
    ctx.stroke();
    if (hov) {
      ctx.beginPath();
      let head = null;
      if (play && play.t === hov) head = pathPartial(ctx, hov, play.k); else pathLine(ctx, hov.g);
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = "#111"; ctx.lineWidth = 2.8; ctx.stroke();
      if (head && head[2] > NEAR) { ctx.fillStyle = "#111"; ctx.beginPath(); ctx.arc(sx(head), sy(head), 5, 0, 7); ctx.fill(); }
    }
  }

  let hits = [];
  function drawLabels(ctx) {
    hits = [];
    if (mode !== "map") return;
    const P = introP();
    const hov = hover >= 0 ? trips[hover] : play ? play.t : null;
    const small = W < 700;
    const size = small ? 9.5 : 10.5;
    ctx.font = `500 ${size}px "IBM Plex Mono", ui-monospace, monospace`;
    // Beschriftungen nach Wichtigkeit setzen; wenn der Platz belegt ist, nach oben, rechts oder links ausweichen,
    // sonst weglassen (kein Übereinander)
    const placed = [], dots = [];
    const clear = (arr, x0, y0, x1, y1) => arr.every(([a, b, c, d]) => x1 < a || x0 > c || y1 < b || y0 > d);
    // sehr wichtige Bahnhöfe (ab 10 Besuchen) dürfen über kleine Haltepunkte schreiben, nie über andere Namen
    let important = false;
    const free = (x0, y0, x1, y1) => clear(placed, x0, y0, x1, y1) && (important || clear(dots, x0, y0, x1, y1));
    const list = [];
    for (const s of stations.values()) {
      if (s.introAt > P) continue;
      const c = cs(s.w[0], s.w[1], 0);
      if (c[2] < NEAR) continue;
      const X = sx(c), Y = sy(c), r = stationR(s);
      hits.push({ s, X, Y, r });
      (s.terminal ? placed : dots).push([X - r, Y - r, X + r, Y + r]); // die Punkte selbst freihalten
      if (s.terminal) list.push({ s, X, Y, r });
    }
    list.sort((a, b) => b.s.visits - a.s.visits);
    for (const { s, X, Y, r } of list) {
      const text = small ? `${s.name.replace(" Hbf", "").replace(" (Main)", "").toUpperCase()} ${s.visits}×` : `${s.name.toUpperCase()} · ${s.visits}×`;
      const w = ctx.measureText(text).width, h = size + 2;
      important = s.visits >= 10;
      const opts = [[X, Y + r + 4 + h / 2, "center"], [X, Y - r - 4 - h / 2, "center"], [X + r + 5, Y, "left"], [X - r - 5, Y, "right"]];
      for (const [lx0, ly, al] of opts) {
        let lx = lx0;
        let x0 = al === "center" ? lx - w / 2 : al === "left" ? lx : lx - w;
        // zentrierte Labels am Bildrand ins Bild schieben statt weglassen
        if (al === "center") { const sh = clamp(x0, 6, W - 6 - w) - x0; x0 += sh; lx += sh; }
        const box = [x0 - 2, ly - h / 2, x0 + w + 2, ly + h / 2];
        if (box[0] < 4 || box[2] > W - 4 || !free(...box)) continue;
        placed.push(box);
        const a = hov && hov.from !== s && hov.to !== s ? 0.3 : 1;
        label(ctx, text, lx, ly, { alpha: a, size, align: al });
        break;
      }
    }
  }

  // ---------------- Schleife ----------------
  let raf = 0, active = true;
  const need = () => { if (!raf && active) raf = requestAnimationFrame(frame); };
  let lastFrame = 0;
  function frame(now) {
    raf = 0;
    // schwache Geräte: im Stand nur etwa 24 Bilder pro Sekunde
    if (LOW && mode === "station" && !fly && !seq && now - lastFrame < 40) { need(); return; }
    lastFrame = now;
    if (seq) stepSeq(now);
    else if (fly) {
      const k = clamp((now - fly.t0) / fly.dur, 0, 1);
      Object.assign(cam, tween(fly.a, typeof fly.b === "function" ? fly.b() : fly.b, k));
      ht.setCell(Math.round((fly.cellA + (fly.cellB - fly.cellA) * ease(k)) * 2) / 2);
      if (fly.switchAt && k >= fly.switchAt && mode === "station") { mode = "map"; here = null; el.root.classList.remove("station"); }
      if (k >= 1) { const d = fly.done; fly = null; d && d(); }
    } else if (mode === "station" && here && !drag) {
      // Schweben: die Kamera hebt und senkt sich ganz leicht, dadurch wandern die Rasterpunkte und es glitzert.
      // Die Bewegung blendet sich nach dem Ankommen weich ein (keine Sprünge).
      const v = stationView(here), s = (now - lastInput) / 1000, a = clamp((s - 0.3) / 2.5, 0, 1) ** 2;
      v.pitch += a * (Math.sin(s * 0.55) * 0.035 + Math.sin(s * 0.23) * 0.015);
      v.dist *= 1 + a * Math.sin(s * 0.37) * 0.035;
      v.bearing += a * Math.sin(s * 0.17) * 0.02;
      Object.assign(cam, v);
    }
    setup();
    const t = now / 1000;
    // welche Stadt ist gerade im Bild? (nah über einem geladenen Bahnhof)
    let city = null;
    if (mode === "station" && here && typeof here.city === "object") city = here;
    else if (mode === "ride" && ride) {
      for (const s of [ride.t.from, ride.t.to]) {
        if (s.city && typeof s.city === "object" && cam.dist < 2.2 && Math.hypot(cam.tx - s.w[0], cam.ty - s.w[1]) < 2.5) city = s;
      }
    }
    // Rastergröße nach Kamerahöhe: nah feiner, weit gröber
    if (seq) ht.setCell(Math.round(clamp(3 + Math.log10(cam.dist / 0.17) * 1.8, 3, 6) * 2) / 2 + (LOW ? 2 : 0));
    ht.render((b) => (city ? drawCity(b, city, 1) : drawOverview(b)), {
      noise: LOW ? (introP() < 1 ? 0.2 * (1 - introP()) : 0) : introP() < 1 ? 0.35 * (1 - introP()) + 0.06 : city ? 0.07 : 0.05,
      time: t,
      after: (ctx) => { drawVectors(ctx, city, t); drawLabels(ctx); },
    });
    const busy = fly || seq || introP() < 1;
    if (busy || (mode === "station" && active)) need();
  }

  // ---------------- Bedienung ----------------
  function resize() {
    W = innerWidth; H = innerHeight;
    ht.resize(W, H);
    FOC = Math.max(W, H) * 0.9;
    if (mode === "map" && !fly) Object.assign(cam, overview());
    need();
  }
  function caption(text) { el.caption.innerHTML = text ?? defaultCap; }
  const longest = trips.reduce((a, t) => (t.km > a.km ? t : a), trips[0]);
  const top = [...stations.values()].reduce((a, s) => (s.visits > a.visits ? s : a));
  const defaultCap = `Längste Fahrt <b>${nice(longest.p.start)} → ${nice(longest.p.ziel)}</b>, ${nf(longest.km)} km · am häufigsten <b>${top.name}</b>, ${top.visits}×`;
  const tripCap = (t) => `<b>${t.p.datum.slice(0, 6)} ${nice(t.p.start)} → ${nice(t.p.ziel)}</b> · ${nf(t.km)} km · ${hm(t.minutes)} · ${t.p.zuege}`;

  // Zeitleiste: jede Fahrt ein Strich am echten Datum, Höhe = Kilometer
  const doy = (t) => { const [d, m, y] = t.p.datum.split(".").map(Number); return (new Date(y, m - 1, d) - new Date(y, 0, 1)) / 86400000; };
  const GAPF = 0.028, pos = []; // benachbarte Fahrten leicht auseinander, damit jede greifbar bleibt
  trips.forEach((t, i) => pos.push(Math.max(doy(t) / 365, i ? pos[i - 1] + GAPF : 0)));
  const bars = trips.map((t, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "y-bar";
    // Lage (--p) und Länge (--k) als Anteile; das CSS legt fest, ob senkrecht (Desktop) oder waagerecht (Handy)
    btn.style.setProperty("--p", pos[i]);
    btn.style.setProperty("--k", t.km / longest.km);
    btn.style.setProperty("--i", i);
    btn.setAttribute("aria-label", `${t.p.datum}: ${nice(t.p.start)} nach ${nice(t.p.ziel)}, ${nf(t.km)} km`);
    const short = (s) => nice(s).replace(/ (Hbf|Europe|Südkreuz)$/, "").replace(" (Main)", "");
    btn.innerHTML = `<span class="yr-d">${t.p.datum.slice(0, 5)}</span><span class="yr-r">${short(t.p.start)} → ${short(t.p.ziel)}</span><span class="yr-l"></span><span class="yr-k">${nf(t.km)}</span>`;
    const over = () => { hover = i; caption(tripCap(t)); showTag(i); mark(); need(); };
    const out = () => { if (hover === i) { hover = -1; caption(play ? tripCap(play.t) : undefined); showTag(-1); mark(); need(); } };
    btn.addEventListener("pointerenter", over);
    btn.addEventListener("focus", over);
    btn.addEventListener("pointerleave", out);
    btn.addEventListener("blur", out);
    btn.addEventListener("click", () => { if (!touchTrack) playTrip(t); });
    el.track.appendChild(btn);
    return btn;
  });
  // schwebende Datumsmarke über der Säule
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
  const mark = () => bars.forEach((b, i) => { b.classList.toggle("on", i === hover); b.classList.toggle("cur", play && play.t.no === i); });

  // Touch: mit dem Finger über die Zeitleiste fahren wählt die nächste Fahrt; "Mitfahren" startet sie
  let touchTrack = false;
  const nearestBar = (clientX) => {
    const r = el.track.getBoundingClientRect(), f = (clientX - r.left) / r.width;
    let bi = 0, bd = Infinity;
    pos.forEach((p, i) => { const d = Math.abs(p - f); if (d < bd) { bd = d; bi = i; } });
    return bi;
  };
  function scrub(e) {
    const i = nearestBar(e.clientX);
    if (i === hover) return;
    hover = i;
    showTag(i);
    caption(`${tripCap(trips[i])} <button type="button" class="pill dark y-go" data-go="${i}">Mitfahren ▸</button>`);
    mark();
    need();
    navigator.vibrate?.(4);
  }
  el.track.addEventListener("pointerdown", (e) => {
    touchTrack = e.pointerType !== "mouse";
    if (!touchTrack) return;
    el.track.setPointerCapture(e.pointerId);
    scrub(e);
  });
  el.track.addEventListener("pointermove", (e) => { if (touchTrack && el.track.hasPointerCapture(e.pointerId)) scrub(e); });
  el.caption.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) playTrip(trips[Number(b.dataset.go)]); });

  // ---------------- ICE-Fahrt ----------------
  // Punkt und Richtung auf der Fahrtlinie (s in Welt-km ab Start)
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
  // Kamera schräg vor und über dem Zug
  function followView(t, s) {
    const p = posAt(t, s - 0.07), [tx2, ty2] = dirAt(t, s - 0.07);
    let dx = -ty2 * 0.8 + tx2 * 0.6, dy = tx2 * 0.8 + ty2 * 0.6;
    const l = Math.hypot(dx, dy);
    return { tx: p[0], ty: p[1], tz: 0.003, dist: 0.17, pitch: 1.08, bearing: Math.atan2(-dx / l, -dy / l) };
  }

  // Ablauf aus Schritten; ein neuer Ablauf (z. B. andere Fahrt) bricht den alten ab
  let seq = null, epoch = 0;
  const run = (steps) => new Promise((res) => { const my = epoch; seq = { steps, t0: performance.now(), done: () => res(my === epoch) }; need(); });
  function stepSeq(now) {
    let t = now - seq.t0;
    for (const st of seq.steps) {
      if (t <= st.dur) { Object.assign(cam, st.dyn(clamp(t / st.dur, 0, 1))); return; }
      t -= st.dur;
    }
    const last = seq.steps[seq.steps.length - 1];
    Object.assign(cam, last.dyn(1));
    const d = seq.done;
    seq = null;
    d();
  }

  let ride = null; // { t, s } laufende Fahrt: s = Position des Zugkopfs
  async function playTrip(t) {
    epoch++;
    if (seq) { const d = seq.done; seq = null; d(); }
    fly = null;
    hover = -1;
    el.card.classList.remove("on");
    el.root.classList.add("station", "riding");
    caption(tripCap(t));
    await Promise.all([ensureCity(t.from), ensureCity(t.to)]);
    const my = epoch;
    ride = { t, s: 0.17 };
    play = { t, k: 0, manual: true };
    mark();
    const L = t.len, s0 = 0.17, s1 = s0 + 0.57, s2 = s1 + 1.0, sB = Math.max(s2, L - 1.6), sC = L - 0.6;
    const fr = frameBox(t.bbox, 0.45, 0.5, 0.42);
    const at = (s) => { ride.s = s; play.k = clamp(s / L, 0, 1); liveCard(t, s / L); };
    // aus der Karte: die gewählte Strecke dehnt sich zu einer schwarzen Fläche, dahinter Schnitt zum Zug
    if (mode === "map") {
      await wipe(t, true);
      if (my !== epoch) return;
      Object.assign(cam, followView(t, s0));
    }
    const c0 = { ...cam };
    const fromMap = c0.dist < 1 ? false : true;
    const steps1 = [
      { dur: fromMap ? 2200 : 300, dyn: (k) => tween(c0, followView(t, s0), k) },
      { dur: 2600, dyn: (k) => { const s = s0 + 0.57 * k ** 2.4; at(s); return followView(t, s); } },
      { dur: 2800, dyn: (k) => { const s = s1 + (s2 - s1) * k; at(s); return tween(followView(t, s), fr, k ** 1.6); } },
      { dur: clamp(1400 + t.km * 3.3, 1800, 4500), dyn: (k) => { at(s2 + (sB - s2) * k); return fr; } },
      { dur: 2800, dyn: (k) => { const s = sB + (sC - sB) * k; at(s); return tween(fr, followView(t, s), 1 - (1 - k) ** 1.6); } },
      { dur: 2600, dyn: (k) => { const s = sC + 0.57 * (1 - (1 - k) ** 2.4); at(s); return followView(t, s); } },
    ];
    mode = "ride";
    showRideCard(t);
    wipe(t, false);
    if (!(await run(steps1))) return;
    const c1 = { ...cam }, sv = stationView(t.to);
    if (!(await run([{ dur: 1500, dyn: (k) => tween(c1, sv, k) }]))) return;
    if (my !== epoch) return;
    ride = null;
    play = null;
    mark();
    el.root.classList.remove("riding");
    here = t.to;
    orbit = 0;
    mode = "station";
    lastInput = performance.now();
    showCard(t.to);
    need();
  }
  // Karte einblenden; auf dem Handy als Bottom-Sheet, eingeklappt (Griff oben klappt auf und zu)
  function cardOn(min) {
    el.card.classList.toggle("min", min);
    el.card.querySelector(".c-handle").addEventListener("click", () => el.card.classList.toggle("min"));
    el.card.classList.add("on");
  }
  // Wischblende: die Strecke (als SVG-Linie über der Karte) wird immer dicker, bis alles schwarz ist; dann
  // zieht sich das Schwarz kreisförmig zum Zug hin auf
  const wipeEl = document.getElementById("wipe");
  function wipe(t, cover) {
    return new Promise((res) => {
      if (!wipeEl) return res();
      if (cover) {
        const pts = [];
        for (let i = 0; i < t.g.length; i += 6) { const c = cs(t.g[i], t.g[i + 1], 0); if (c[2] > NEAR) pts.push(`${sx(c).toFixed(1)},${sy(c).toFixed(1)}`); }
        wipeEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${pts.join(" ")}" /></svg>`;
        wipeEl.className = "wipe in";
        setTimeout(res, 750);
      } else {
        wipeEl.className = "wipe out";
        setTimeout(() => { wipeEl.className = "wipe"; wipeEl.innerHTML = ""; res(); }, 800);
      }
    });
  }
  function showRideCard(t) {
    el.card.innerHTML = `<button type="button" class="c-handle" aria-label="Karte ein- oder ausklappen"></button>
      <p class="c-kick">Unterwegs · ${t.p.datum} · ${t.p.zuege}</p>
      <h2 class="c-name">${nice(t.p.start)}<br><span class="g">→ ${nice(t.p.ziel)}</span></h2>
      <div class="c-nums"><div><b id="r-time">${t.p.abfahrt}</b><span>Uhrzeit</span></div><div><b id="r-km">0</b><span>von ${nf(t.km)} km</span></div><div><b>${t.p.ankunft}</b><span>Ankunft</span></div></div>
      <div class="c-row"><button type="button" class="pill" id="c-stop">Überspringen</button><span class="c-hint">${hm(t.minutes)}</span></div>`;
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
  async function skipRide(t) {
    epoch++;
    if (seq) { const d = seq.done; seq = null; d(); }
    ride = null; play = null; mark();
    const c1 = { ...cam };
    el.root.classList.remove("riding");
    mode = "ride";
    const my = epoch;
    if (!(await run([{ dur: 1400, dyn: (k) => tween(c1, stationView(t.to), k) }])) || my !== epoch) return;
    here = t.to; orbit = 0; mode = "station"; lastInput = performance.now(); showCard(t.to); need();
  }

  // Zug als schattierte Flächen in den Puffer malen (über allem, damit er nicht in Häuser "klippt")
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
      b.fillStyle = gray(0.04 + 0.22 * (1 - it.lam));
      b.strokeStyle = gray(0.85);
      b.lineWidth = 1.1;
      b.beginPath();
      it.C.forEach((c, k) => (k ? b.lineTo(sx(c), sy(c)) : b.moveTo(sx(c), sy(c))));
      b.closePath();
      b.fill();
      b.stroke();
      for (const pg of it.polys) {
        if (pg.C.some((c) => c[2] < NEAR)) continue;
        b.fillStyle = gray(pg.dark ? 1 : 0.82);
        b.beginPath();
        pg.C.forEach((c, k) => (k ? b.lineTo(sx(c), sy(c)) : b.moveTo(sx(c), sy(c))));
        b.closePath();
        b.fill();
      }
    }
  }

  function ensureCity(s) {
    if (!SPOT[s.key]) return Promise.resolve(null);
    if (s.city && typeof s.city === "object") return Promise.resolve(s.city);
    if (!s.cityP) {
      s.city = "loading";
      s.cityP = loadCity(s.key, s.w, s.kx, SPOT[s.key]).then((c) => { stationCluster(c, SPOT[s.key]); s.city = c; return c; });
    }
    return s.cityP;
  }

  async function enterStation(s) {
    if (!SPOT[s.key] || fly || seq) return;
    hoverStation = null;
    el.tip.hidden = true;
    play = null;
    el.root.classList.add("loading");
    await ensureCity(s);
    el.root.classList.remove("loading");
    here = s;
    orbit = 0;
    const a = { ...cam };
    fly = { a, b: stationView(s), t0: performance.now(), dur: 1900, cellA: ht.cell, cellB: CELL_CITY, done: () => { mode = "station"; lastInput = performance.now(); need(); } };
    mode = "station";
    el.root.classList.add("station");
    showCard(s);
    need();
  }
  function leaveStation(done) {
    if (mode !== "station") return;
    const a = { ...cam };
    el.card.classList.remove("on");
    // halb unterwegs von der Stadt auf die Karte umschalten
    fly = { a, b: overview, t0: performance.now(), dur: 1500, cellA: ht.cell, cellB: CELL_MAP, switchAt: 0.4, done: () => { mode = "map"; here = null; done && done(); need(); } };
    need();
  }

  // Karte des Bahnhofs (Euronium-Stil): Name, Besuche, Fahrten von und nach hier
  function showCard(s) {
    const mine = trips.filter((t) => t.p.halte.includes(s.key));
    const starts = trips.filter((t) => t.from === s).length, ends = trips.filter((t) => t.to === s).length;
    el.card.innerHTML = `<button type="button" class="c-handle" aria-label="Karte ein- oder ausklappen"></button>
      <p class="c-kick">Bahnhof · ${SPOT[s.key].city}</p>
      <h2 class="c-name">${s.name}</h2>
      <div class="c-nums">
        <div><b>${s.visits}×</b><span>dort gewesen</span></div>
        <div><b>${starts}</b><span>losgefahren</span></div>
        <div><b>${ends}</b><span>angekommen</span></div>
      </div>
      <p class="c-sub mono">Fahrten über diesen Bahnhof · Klick: mitfahren</p><ul class="c-list">${mine.map((t) => `<li><button type="button" data-trip="${t.no}"><span>${t.p.datum.slice(0, 6)}</span><b>${nice(t.p.start)} → ${nice(t.p.ziel)}</b><i>${nf(t.km)} km ▸</i></button></li>`).join("")}</ul>
      <div class="c-row"><button type="button" class="pill dark" id="c-back">← Zur Karte</button><span class="c-hint">Bahnhof · fester Blick</span></div>`;
    el.card.querySelector("#c-back").addEventListener("click", () => leaveStation());
    el.card.querySelectorAll("[data-trip]").forEach((b) => b.addEventListener("click", () => playTrip(trips[Number(b.dataset.trip)])));
    cardOn(W < 700);
  }

  const pick = (X, Y) => {
    let best = null, bd = Infinity;
    for (const h of hits) { const d = Math.hypot(X - h.X, Y - h.Y); if (d < Math.max(12, h.r + 6) && d < bd) { bd = d; best = h.s; } }
    return best;
  };
  el.canvas.addEventListener("pointerdown", (e) => {
    lastInput = performance.now();
    if (mode === "station") { drag = { x: e.clientX, moved: 0 }; el.canvas.setPointerCapture(e.pointerId); }
    else drag = { x: e.clientX, moved: 0, map: true };
  });
  el.canvas.addEventListener("pointermove", (e) => {
    if (drag) {
      const dx = e.clientX - drag.x;
      drag.moved += Math.abs(dx);
      drag.x = e.clientX;
      // am Bahnhof ist die Kamera fest (kein Drehen mit der Maus)
      return;
    }
    if (mode !== "map" || fly || seq) return;
    const s = pick(e.clientX, e.clientY);
    if (s !== hoverStation) { hoverStation = s; need(); }
    el.tip.hidden = !s;
    if (s) {
      const n = trips.filter((t) => t.p.halte.includes(s.key)).length;
      el.tip.innerHTML = `<b>${s.name}</b><span>${s.visits}× dort · ${n} Fahrten${SPOT[s.key] ? " · Klick: hinein" : ""}</span>`;
      el.tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    }
    // sonst: liegt der Zeiger auf einer Strecke?
    const t = s || e.pointerType !== "mouse" ? null : pickTrip(e.clientX, e.clientY);
    if ((t ? t.no : -1) !== routeHover) {
      routeHover = t ? t.no : -1;
      hover = routeHover;
      if (t) { caption(tripCap(t)); showTag(t.no); } else { caption(); showTag(-1); }
      mark();
      need();
    }
    el.fact.classList.toggle("on", !!t);
    if (t) {
      el.fact.innerHTML = factHTML(t);
      const x = e.clientX + 18 + 250 > W ? e.clientX - 18 - 250 : e.clientX + 18;
      const y = clamp(e.clientY - 40, 70, H - 260);
      el.fact.style.transform = `translate(${x}px, ${y}px)`;
    }
    el.canvas.style.cursor = s || t ? "pointer" : "default";
  });
  const up = (e) => {
    if (drag && drag.map && drag.moved < 5 && mode === "map") {
      const s = pick(e.clientX, e.clientY);
      if (s) enterStation(s);
      else if (routeHover >= 0) { const t = trips[routeHover]; clearRoute(); playTrip(t); }
    }
    drag = null;
  };
  el.canvas.addEventListener("pointerup", up);
  el.canvas.addEventListener("pointercancel", () => (drag = null));
  el.canvas.addEventListener("pointerleave", () => { el.tip.hidden = true; clearRoute(); if (hoverStation) { hoverStation = null; need(); } });

  // ---------------- Strecken anfahren: Treffer und Fakten ----------------
  let routeHover = -1;
  function clearRoute() {
    el.fact.classList.remove("on");
    if (routeHover >= 0) { routeHover = -1; hover = -1; caption(); showTag(-1); mark(); need(); }
  }
  // nächste Strecke im Bild (Abstand zum Linienzug in Pixeln)
  function pickTrip(X, Y) {
    const P = introP();
    let best = null, bd = 20;
    for (const t of trips) {
      if (clamp((P * totalKm - t.kmBefore) / t.km, 0, 1) < 1) continue;
      let px = null, py = null;
      for (let i = 0; i < t.g.length; i += 4) {
        const c = cs(t.g[i], t.g[i + 1], 0);
        if (c[2] < NEAR) { px = null; continue; }
        const qx = sx(c), qy = sy(c);
        if (px !== null) {
          const dx = qx - px, dy = qy - py, l2 = dx * dx + dy * dy || 1e-9;
          const k = clamp(((X - px) * dx + (Y - py) * dy) / l2, 0, 1);
          const d = Math.hypot(px + dx * k - X, py + dy * k - Y);
          if (d < bd) { bd = d; best = t; }
        }
        px = qx; py = qy;
      }
    }
    return best;
  }
  // Fakten aus deinen Daten zu einer Fahrt
  const byLen = trips.slice().sort((a, b) => b.km - a.km);
  const speed = (t) => t.km / (t.minutes / 60);
  const bySpeed = trips.slice().sort((a, b) => speed(b) - speed(a));
  const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  function factHTML(t) {
    const rankLen = byLen.indexOf(t) + 1, rankSpeed = bySpeed.indexOf(t) + 1;
    const share = (t.km / totalKm) * 100;
    const stops = Math.max(0, t.p.halte.length - 2);
    const same = trips.filter((x) => [x.p.start, x.p.ziel].sort().join() === [t.p.start, t.p.ziel].sort().join()).length;
    const fun = rankLen === 1 ? "Meine längste Fahrt des Jahres."
      : rankSpeed === 1 ? "Meine schnellste Fahrt des Jahres."
      : same > 1 ? `Diese Strecke bin ich ${same}× gefahren.`
      : `Platz ${rankLen} von ${trips.length} nach Länge, Platz ${rankSpeed} nach Tempo.`;
    return `
      <p class="f-kick">${DAYS[new Date(t.t0).getDay()]}, ${t.p.datum} · ${t.p.abfahrt}–${t.p.ankunft}</p>
      <p class="f-route">${nice(t.p.start)} → ${nice(t.p.ziel)}</p>
      <div class="f-grid">
        <div><b>${nf(t.km)} km</b><span>Strecke</span></div>
        <div><b>${hm(t.minutes)}</b><span>Fahrzeit</span></div>
        <div><b>${nf(speed(t))} km/h</b><span>im Schnitt</span></div>
        <div><b>${nf(share, 1)} %</b><span>meines Jahres</span></div>
      </div>
      <p class="f-fun">${fun} ${stops} Halte unterwegs · ${t.p.zuege}.</p>
      <p class="f-hint">Klick: mitfahren</p>`;
  }
  el.canvas.addEventListener("wheel", (e) => {
    return; // kein Zoomen am Bahnhof
    e.preventDefault();
    cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.0012), 0.12, 0.9);
    lastInput = performance.now();
    need();
  }, { passive: false });
  addEventListener("keydown", (e) => { if (e.key === "Escape") leaveStation(); });
  addEventListener("resize", resize);

  caption();
  resize();
  introT0 = performance.now() + 300;
  need();

  return {
    show() { active = true; resize(); need(); },
    hide() { active = false; },
    enterStation: (key) => { const s = stations.get(key); if (s) enterStation(s); },
    playTrip: (i) => playTrip(trips[i]),
    get mode() { return mode; },
  };
}
