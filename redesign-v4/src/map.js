// Tab "Karte": alle Fahrten als Punktraster; ein Klick auf einen Start- oder Zielbahnhof fliegt hinein in die
// Stadt (echte Gebäude aus den OSM-Daten, schattiert und als Punktraster ausgegeben, frei drehbar).
import { Halftone } from "./halftone.js";
import { loadCity, stationCluster } from "./city.js";
import { nice, nf, hm } from "./data.js";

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
  const ht = new Halftone(el.canvas, { cell: 6 });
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
  const HY = () => H * 0.46;
  function cs(x, y, z) {
    const dx = x - cam.tx, dy = y - cam.ty;
    const x1 = dx * cb - dy * sb, y1 = dx * sb + dy * cb;
    const vy = y1 - Cy, vz = z - cam.tz - Cz;
    return [x1, vy * cp + vz * sp, vy * sp - vz * cp];
  }
  const sx = (c) => W / 2 + (FOC * c[0]) / c[2];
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
  const overview = () => frameBox(allBox, 0.45, W < 700 ? 0.7 : 0.66, 0.6);
  function stationView(s, orbit = 0) {
    const p = SPOT[s.key];
    const W2 = (x, y) => [s.w[0] + (x / 1000) * s.kx, s.w[1] + y / 1000];
    const [dx, dy] = W2(...p.door), [cx2, cy2] = W2(...p.cam);
    return { tx: dx, ty: dy, tz: 0.01, dist: 0.6, pitch: 0.92, bearing: Math.atan2(-(cx2 - dx), -(cy2 - dy)) + orbit };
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
    b.lineJoin = b.lineCap = "round";
    b.lineWidth = 3.6;
    b.strokeStyle = gray(hov ? 0.3 : 0.92);
    b.beginPath();
    for (const t of trips) {
      if (t === hov) continue;
      const tp = clamp((P * totalKm - t.kmBefore) / t.km, 0, 1);
      if (tp > 0) pathPartial(b, t, tp);
    }
    b.stroke();
    if (hov) {
      b.lineWidth = 5;
      b.strokeStyle = gray(1);
      b.beginPath();
      let head = null;
      if (play && play.t === hov) head = pathPartial(b, hov, play.k);
      else pathLine(b, hov.g);
      b.stroke();
      if (head && head[2] > NEAR) { b.fillStyle = gray(1); b.beginPath(); b.arc(sx(head), sy(head), 9, 0, 7); b.fill(); }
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
    b.fillStyle = gray(0.04);
    b.fillRect(0, 0, W, H);
    // Straßen und Gleise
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
    // deine Strecken durch diesen Bahnhof
    b.strokeStyle = gray(0.95);
    b.lineWidth = 4;
    b.beginPath();
    for (const t of trips) if (t.p.halte.includes(s.key)) pathLine(b, t.g);
    b.stroke();
    // Gebäude: nach Grundriss-Abstand von fern nach nah, je Gebäude Wände dann Dach
    const list = [];
    for (const bd of c.buildings) {
      const cc = cs(bd.c[0], bd.c[1], bd.c[2]);
      if (cc[2] < NEAR) continue;
      const X = sx(cc), Y = sy(cc), pr = ((bd.rad + bd.h) * FOC) / cc[2];
      if (X + pr < 0 || X - pr > W || Y + pr < 0 || Y - pr > H || pr < 1.5) continue;
      list.push([bd, groundDist(bd)]);
    }
    list.sort((p, q) => q[1] - p[1]);
    const V3 = (bd, i) => cs(bd.V[3 * i], bd.V[3 * i + 1], bd.V[3 * i + 2]);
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
        // Kanten des Bahnhofs leicht dunkler (gibt Kontur im Raster)
        if (bd.station) { b.strokeStyle = gray(Math.min(1, ink + 0.35)); b.lineWidth = 2; b.stroke(); }
      }
    }
    b.globalAlpha = 1;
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
  let hits = [];
  function drawLabels(ctx) {
    hits = [];
    if (mode !== "map") return;
    const P = introP();
    const hov = hover >= 0 ? trips[hover] : play ? play.t : null;
    for (const s of stations.values()) {
      if (s.introAt > P) continue;
      const c = cs(s.w[0], s.w[1], 0);
      if (c[2] < NEAR) continue;
      const X = sx(c), Y = sy(c), r = stationR(s);
      hits.push({ s, X, Y, r });
      if (!s.terminal) continue;
      const a = hov && hov.from !== s && hov.to !== s ? 0.3 : 1;
      label(ctx, `${s.name.toUpperCase()} · ${s.visits}×`, X, Y + r + 11, { alpha: a });
    }
  }

  // ---------------- Schleife ----------------
  let raf = 0, active = true;
  const need = () => { if (!raf && active) raf = requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0;
    if (fly) {
      const k = clamp((now - fly.t0) / fly.dur, 0, 1);
      Object.assign(cam, tween(fly.a, typeof fly.b === "function" ? fly.b() : fly.b, k));
      ht.setCell(Math.round((fly.cellA + (fly.cellB - fly.cellA) * ease(k)) * 2) / 2);
      if (fly.switchAt && k >= fly.switchAt && mode === "station") { mode = "map"; here = null; el.root.classList.remove("station"); }
      if (k >= 1) { const d = fly.done; fly = null; d && d(); }
    } else if (mode === "station" && here && !drag) {
      // langsam um den Bahnhof kreisen, wenn man nichts tut
      if (now - lastInput > 2500) orbit += 0.0016;
      Object.assign(cam, stationView(here, orbit), { dist: cam.dist });
    }
    if (play) {
      play.k = clamp((now - play.t0) / play.dur, 0, 1);
      if (play.k >= 1 && now - play.t0 > play.dur + 1800) { play = null; caption(); }
    }
    setup();
    const t = now / 1000;
    const inCity = mode === "station" && here && here.city && typeof here.city === "object";
    ht.render((b) => (inCity ? drawCity(b, here, 1) : drawOverview(b)), {
      noise: introP() < 1 ? 0.35 * (1 - introP()) + 0.06 : inCity ? 0.07 : 0.05,
      time: t,
      after: drawLabels,
    });
    if (fly || play || introP() < 1 || mode === "station") need();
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
  const GAPF = 0.012, pos = [];
  trips.forEach((t, i) => pos.push(Math.max(doy(t) / 365, i ? pos[i - 1] + GAPF : 0)));
  const bars = trips.map((t, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "y-bar";
    btn.style.left = `${pos[i] * 100}%`;
    btn.style.width = `${GAPF * 100}%`;
    btn.style.marginLeft = `${-GAPF * 50}%`;
    btn.style.setProperty("--h", `${6 + 38 * (t.km / longest.km)}px`);
    btn.setAttribute("aria-label", `${t.p.datum}: ${nice(t.p.start)} nach ${nice(t.p.ziel)}, ${nf(t.km)} km`);
    const over = () => { hover = i; caption(tripCap(t)); mark(); need(); };
    const out = () => { if (hover === i) { hover = -1; caption(play ? tripCap(play.t) : undefined); mark(); need(); } };
    btn.addEventListener("pointerenter", over);
    btn.addEventListener("focus", over);
    btn.addEventListener("pointerleave", out);
    btn.addEventListener("blur", out);
    btn.addEventListener("click", () => playTrip(t));
    el.track.appendChild(btn);
    return btn;
  });
  const mark = () => bars.forEach((b, i) => { b.classList.toggle("on", i === hover); b.classList.toggle("cur", play && play.t.no === i); });

  // Fahrt abspielen: auf die Strecke schauen, die Linie zieht sich mit einem Punkt als Zug
  function playTrip(t) {
    if (mode === "station") leaveStation(() => playTrip(t));
    else {
      hover = -1;
      const box = t.bbox, a = { ...cam }, b = frameBox(box, 0.45, 0.5, 0.42);
      fly = { a, b, t0: performance.now(), dur: 1200, cellA: ht.cell, cellB: 6, done: () => { play = { t, t0: performance.now(), dur: 2500 + t.km * 3, k: 0 }; mark(); need(); } };
      caption(tripCap(t));
      mark();
      need();
    }
  }

  async function enterStation(s) {
    if (!SPOT[s.key] || fly) return;
    hoverStation = null;
    el.tip.hidden = true;
    play = null;
    el.root.classList.add("loading");
    if (!s.city) {
      s.city = "loading";
      const spot = SPOT[s.key];
      const c = await loadCity(s.key, s.w, s.kx, spot);
      stationCluster(c, spot);
      s.city = c;
    } else if (s.city === "loading") return;
    el.root.classList.remove("loading");
    here = s;
    orbit = 0;
    const a = { ...cam };
    fly = { a, b: stationView(s), t0: performance.now(), dur: 1900, cellA: ht.cell, cellB: 4, done: () => { mode = "station"; lastInput = performance.now(); need(); } };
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
    fly = { a, b: overview, t0: performance.now(), dur: 1500, cellA: ht.cell, cellB: 6, switchAt: 0.4, done: () => { mode = "map"; here = null; done && done(); need(); } };
    need();
  }

  // Karte des Bahnhofs (Euronium-Stil): Name, Besuche, Fahrten von und nach hier
  function showCard(s) {
    const mine = trips.filter((t) => t.p.halte.includes(s.key));
    const starts = trips.filter((t) => t.from === s).length, ends = trips.filter((t) => t.to === s).length;
    el.card.innerHTML = `
      <p class="c-kick">Bahnhof · ${SPOT[s.key].city}</p>
      <h2 class="c-name">${s.name}</h2>
      <div class="c-nums">
        <div><b>${s.visits}×</b><span>dort gewesen</span></div>
        <div><b>${starts}</b><span>losgefahren</span></div>
        <div><b>${ends}</b><span>angekommen</span></div>
      </div>
      <ul class="c-list">${mine.map((t) => `<li><span>${t.p.datum.slice(0, 6)}</span><b>${nice(t.p.start)} → ${nice(t.p.ziel)}</b><i>${nf(t.km)} km</i></li>`).join("")}</ul>
      <div class="c-row"><button type="button" class="pill dark" id="c-back">← Zur Karte</button><span class="c-hint">Ziehen dreht die Stadt</span></div>`;
    el.card.querySelector("#c-back").addEventListener("click", () => leaveStation());
    el.card.classList.add("on");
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
      if (!drag.map && mode === "station" && !fly) { orbit += dx * 0.006; lastInput = performance.now(); need(); }
      return;
    }
    if (mode !== "map") return;
    const s = pick(e.clientX, e.clientY);
    if (s !== hoverStation) { hoverStation = s; need(); }
    el.canvas.style.cursor = s ? "pointer" : mode === "station" ? "grab" : "default";
    el.tip.hidden = !s;
    if (s) {
      const n = trips.filter((t) => t.p.halte.includes(s.key)).length;
      el.tip.innerHTML = `<b>${s.name}</b><span>${s.visits}× dort · ${n} Fahrten${SPOT[s.key] ? " · Klick: hinein" : ""}</span>`;
      el.tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
    }
  });
  const up = (e) => {
    if (drag && drag.map && drag.moved < 5 && mode === "map") {
      const s = pick(e.clientX, e.clientY);
      if (s) enterStation(s);
    }
    drag = null;
  };
  el.canvas.addEventListener("pointerup", up);
  el.canvas.addEventListener("pointercancel", () => (drag = null));
  el.canvas.addEventListener("pointerleave", () => { el.tip.hidden = true; if (hoverStation) { hoverStation = null; need(); } });
  el.canvas.addEventListener("wheel", (e) => {
    if (mode !== "station" || fly) return;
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
