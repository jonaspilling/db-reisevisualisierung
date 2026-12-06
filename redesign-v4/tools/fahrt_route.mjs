// Strecke für Konzept G (München → Lille, fest): um jeden Halt über das echte Gleisnetz aus data/route nachgeroutet.
// Die Streckendaten haben in den Bahnhöfen nur wenige Stützpunkte; dazwischen schneidet die Linie quer übers
// Gleisfeld (der Zug stünde neben den Gleisen, an Kopfbahnhöfen entsteht ein spitzes V).
//
// Aufruf:  node redesign-v4/tools/fahrt_route.mjs
// Ergebnis: redesign-v4/data/fahrt.json
//   pts    Strecke in Weltkoordinaten (km, wie proj() in src/data.js), auf 1 cm gerundet, flach [x0, y0, x1, y1, …]
//   stops  je Halt: name, s (km entlang pts, nächster Punkt zum Bahnhof), rev (km des Wendepunkts am Kopfbahnhof oder null)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const V4 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const R = 6371, COS0 = Math.cos((50 * Math.PI) / 180), K = (R * Math.PI) / 180, TX = 0.05, TY = 0.035;
const proj = ([lon, lat]) => [lon * K * COS0, lat * K];
const WIN = +(process.env.WIN || 6); // km vor und nach jedem Halt nachrouten
const SNAP = 0.014; // Stützpunkt höchstens 14 m neben einem Gleis
const MAXTURN = (+(process.env.MT || 55) * Math.PI) / 180; // schärfer kann kein Zug abbiegen (Stützpunkte nach Vereinfachung)

const routes = JSON.parse(fs.readFileSync(path.join(V4, "data/routes.geojson"), "utf8"));
const stations = JSON.parse(fs.readFileSync(path.join(V4, "data/stations.json"), "utf8"));
const feat = routes.features.find((f) => f.properties.start === "München Hbf" && f.properties.ziel === "Lille Europe");
const P = feat.properties;

// wie data.js: Teile verbinden, projizieren, Lille-Einfahrt
const flat = [];
for (const part of feat.geometry.type === "LineString" ? [feat.geometry.coordinates] : feat.geometry.coordinates)
  for (const pt of part) { const l = flat[flat.length - 1]; if (!l || l[0] !== pt[0] || l[1] !== pt[1]) flat.push(pt); }
let pts = flat.map(proj);
{
  const st = stations.find((s) => s.name === "Lille Europe"), w = proj(st.coords), kx = COS0 / Math.cos((st.coords[1] * Math.PI) / 180);
  const IN = [[400, -240], [300, -60], [215, 150], [150, 290], [105, 360], [60, 420]], toW = ([x, y]) => [w[0] + (x / 1000) * kx, w[1] + y / 1000];
  const a = toW(IN[0]);
  let bi = 0, bd = Infinity;
  pts.forEach((p, i) => { const d = (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; if (d < bd) { bd = d; bi = i; } });
  pts = [...pts.slice(0, bi + 1), ...IN.slice(1).map(toW)];
}
const cumOf = (q) => { const c = [0]; for (let i = 1; i < q.length; i++) c.push(c[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); return c; };
const W = (name) => proj(stations.find((s) => s.name === name).coords);

// ---------- Gleisnetz aus den Kacheln ----------
const tileCache = new Map();
function railsIn(x0, y0, x1, y1) {
  const out = [];
  const lon = (x) => x / (K * COS0), lat = (y) => y / K;
  for (let ix = Math.floor(lon(x0) / TX) - 1; ix <= Math.floor(lon(x1) / TX) + 1; ix++)
    for (let iy = Math.floor(lat(y0) / TY) - 1; iy <= Math.floor(lat(y1) / TY) + 1; iy++) {
      const key = `${ix}_${iy}`;
      if (!tileCache.has(key)) {
        const f = path.join(V4, "data/route", key + ".json");
        tileCache.set(key, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
      }
      const t = tileCache.get(key);
      if (!t) continue;
      const [lon0, lat0] = t.o, kx = 111320 * Math.cos(((lat0 + TY / 2) * Math.PI) / 180);
      for (const l of t.rl) { const q = []; for (let i = 0; i < l.length; i += 2) q.push([(lon0 + l[i] / kx) * K * COS0, (lat0 + l[i + 1] / 111320) * K]); out.push(q); }
    }
  return out;
}

function buildGraph(lines) {
  const nodes = [], adj = [], keyOf = new Map();
  const node = (p) => {
    const k = Math.round(p[0] * 2000) + "_" + Math.round(p[1] * 2000); // 0,5 m
    if (keyOf.has(k)) return keyOf.get(k);
    nodes.push(p); adj.push(new Set()); keyOf.set(k, nodes.length - 1);
    return nodes.length - 1;
  };
  // Gitter der Segmente (50 m), um Weichen (Linienenden auf fremden Segmenten) zu finden
  const G = 0.05, grid = new Map(), cell = (x, y) => Math.floor(x / G) + "_" + Math.floor(y / G);
  lines.forEach((l, li) => l.forEach((p, pi) => {
    if (!pi) return;
    const a = l[pi - 1];
    for (let gx = Math.floor(Math.min(a[0], p[0]) / G); gx <= Math.floor(Math.max(a[0], p[0]) / G); gx++)
      for (let gy = Math.floor(Math.min(a[1], p[1]) / G); gy <= Math.floor(Math.max(a[1], p[1]) / G); gy++) {
        const k = gx + "_" + gy; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([li, pi]);
      }
  }));
  // Linienende nahe an einem fremden Segment: dort teilen (Weiche), das Ende wandert auf den Teilungspunkt
  const splits = new Map(), moved = new Map(); // "li_pi" -> [[t, p]], "li_end" -> p
  lines.forEach((l, li) => [0, l.length - 1].forEach((ei) => {
    const e = l[ei];
    let best = null;
    const gx = Math.floor(e[0] / G), gy = Math.floor(e[1] / G);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const [lj, pj] of grid.get(gx + dx + "_" + (gy + dy)) || []) {
      if (lj === li) continue;
      const a = lines[lj][pj - 1], b = lines[lj][pj], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy;
      const t = L ? Math.max(0, Math.min(1, ((e[0] - a[0]) * vx + (e[1] - a[1]) * vy) / L)) : 0;
      const q = [a[0] + vx * t, a[1] + vy * t], d = Math.hypot(q[0] - e[0], q[1] - e[1]);
      if (d < 0.005 && (!best || d < best.d)) best = { d, lj, pj, t, q };
    }
    if (!best) return;
    if (best.t > 0.001 && best.t < 0.999) { const k = best.lj + "_" + best.pj; if (!splits.has(k)) splits.set(k, []); splits.get(k).push([best.t, best.q]); }
    moved.set(li + "_" + ei, best.t <= 0.001 ? lines[best.lj][best.pj - 1] : best.t >= 0.999 ? lines[best.lj][best.pj] : best.q);
  }));
  lines.forEach((l, li) => {
    const pt = (i) => (i === 0 || i === l.length - 1 ? moved.get(li + "_" + i) || l[i] : l[i]);
    let prev = node(pt(0));
    for (let i = 1; i < l.length; i++) {
      const sp = (splits.get(li + "_" + i) || []).sort((a, b) => a[0] - b[0]);
      for (const p of [...sp.map((x) => x[1]), pt(i)]) { const n = node(p); if (n !== prev) { adj[prev].add(n); adj[n].add(prev); } prev = n; }
    }
  });
  // Knoten, die fast aufeinander liegen, zu einem verschmelzen (an Kachelgrenzen bis 1,4 m auseinander: ganze Meter je Kachel)
  const par = nodes.map((_, i) => i), find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const ng = new Map(), M = 0.003;
  nodes.forEach((p, i) => {
    const gx = Math.floor(p[0] / M), gy = Math.floor(p[1] / M);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of ng.get(gx + dx + "_" + (gy + dy)) || [])
      if (Math.hypot(nodes[j][0] - p[0], nodes[j][1] - p[1]) < 0.0025) par[find(i)] = find(j);
    const k = gx + "_" + gy; if (!ng.has(k)) ng.set(k, []); ng.get(k).push(i);
  });
  const adj2 = nodes.map(() => new Set());
  adj.forEach((s, u) => s.forEach((v) => { const a = find(u), b = find(v); if (a !== b) { adj2[a].add(b); adj2[b].add(a); } }));
  return { nodes, adj: adj2 };
}

// Punkt auf alle Gleise in der Nähe setzen (Kanten teilen), nächstes zuerst. Mehrere Kandidaten, weil oft
// parallele Gleise anderer Linien (S-Bahn, Güterzüge) näher liegen als das, auf dem der Zug fährt.
function snapAll(g, p) {
  const c = [];
  g.adj.forEach((s, u) => s.forEach((v) => {
    if (v < u) return;
    const a = g.nodes[u], b = g.nodes[v], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L)) : 0;
    const q = [a[0] + vx * t, a[1] + vy * t], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < SNAP) c.push({ d, u, v, t, q });
  }));
  c.sort((x, y) => x.d - y.d);
  const out = [];
  for (const e of c.slice(0, 8)) {
    if (!g.adj[e.u].has(e.v)) continue; // schon von einem anderen Kandidaten geteilt
    let n;
    if (e.t <= 0.02) n = e.u;
    else if (e.t >= 0.98) n = e.v;
    else {
      g.nodes.push(e.q); g.adj.push(new Set([e.u, e.v])); n = g.nodes.length - 1;
      g.adj[e.u].delete(e.v); g.adj[e.v].delete(e.u); g.adj[e.u].add(n); g.adj[e.v].add(n);
    }
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

// kürzester Weg ohne scharfe Knicke (Zustand = Knoten + Vorgänger)
// revPt: hier darf der Zug einmal wenden, aber nur an einem Gleisende (Prellbock) bis 450 m von diesem Punkt
// raw: Gleise weiter als 15 m von der Strecke der Daten kosten mehr (sonst nimmt der kürzeste Weg Verbindungskurven,
// die der Zug nicht fährt: Frankfurt Stadion). Aus nur für die bewusste Abkürzung vor dem Kopfbahnhof.
function route(g, a, b, prevA, limit, revPt = null, raw = true) {
  const N = g.nodes, ang = (p, q, r) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], vx = r[0] - q[0], vy = r[1] - q[1];
    return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1))));
  };
  const dist = new Map(), from = new Map(), heap = [];
  const push = (c, st) => { heap.push([c, st]); let i = heap.length - 1; while (i) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  const s0 = a + "|" + (prevA ?? -1) + "|0";
  dist.set(s0, 0); push(0, s0);
  while (heap.length) {
    const [c, st] = pop();
    if (c > dist.get(st)) continue;
    if (c > limit) break;
    const [u, pu, rv] = st.split("|").map(Number);
    if (b.has(u) && (!revPt || rv)) { const out = [u]; let k = st; while (from.has(k)) { k = from.get(k); out.push(+k.split("|")[0]); } out.reverse(); out.cost = c; return out; }
    for (const v of g.adj[u]) {
      let pen = 0, nr = rv;
      if (v === pu) {
        // wenden: nur einmal, nur am Prellbock, nur nahe am Bahnhof
        if (!revPt || rv || g.adj[u].size !== 1 || Math.hypot(N[u][0] - revPt[0], N[u][1] - revPt[1]) > 0.45) continue;
        nr = 1; pen = 0.1;
      } else if (pu >= 0) { const t = ang(N[pu], N[u], N[v]); if (t > MAXTURN) continue; pen = t * 0.05; }
      const el = Math.hypot(N[v][0] - N[u][0], N[v][1] - N[u][1]);
      if (raw && g.dr) pen += el * 4 * Math.min(1, Math.max(0, g.dr[v] - 0.015) / 0.03);
      const nc = c + el + pen, ns = v + "|" + u + "|" + nr;
      if (nc < (dist.get(ns) ?? Infinity)) { dist.set(ns, nc); from.set(ns, st); push(nc, ns); }
    }
  }
  return null;
}

// ---------- Fenster um die Halte ----------
// Bahnhöfe, an denen der Zug unter der Mitte der großen Halle halten soll, und die Mitte dieser Halle:
// größtes gewölbtes Bahnsteigdach (st 2, Dachform rund) nahe am Bahnhofspunkt
const HALL_TRACK = ["Köln Hbf"];
function hallCenter(w) {
  railsIn(w[0] - 0.4, w[1] - 0.4, w[0] + 0.4, w[1] + 0.4); // lädt die Kacheln in tileCache
  let best = null;
  for (const t of tileCache.values()) {
    if (!t) continue;
    const [lon0, lat0] = t.o, kx = 111320 * Math.cos(((lat0 + TY / 2) * Math.PI) / 180);
    for (const rec of t.b) {
      if (rec[6] !== 2 || rec[2] !== 5) continue;
      const r = rec[7], n = r.length / 2; let A = 0, cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { const k = (i + 1) % n, c = r[2 * i] * r[2 * k + 1] - r[2 * k] * r[2 * i + 1]; A += c; cx += (r[2 * i] + r[2 * k]) * c; cy += (r[2 * i + 1] + r[2 * k + 1]) * c; }
      if (Math.abs(A / 2) < 5000) continue;
      const q = [(lon0 + cx / (3 * A) / kx) * K * COS0, (lat0 + cy / (3 * A) / 111320) * K];
      if (Math.hypot(q[0] - w[0], q[1] - w[1]) > 0.35) continue;
      if (!best || Math.abs(A) > best.A) best = { A: Math.abs(A), q };
    }
  }
  return best && best.q;
}
const cum0 = cumOf(pts);
let from = 0;
const haltIdx = P.halte.map((name, j, arr) => {
  const w = W(name);
  let bi = from, bd = Infinity;
  for (let i = from; i < pts.length; i++) { const d = (pts[i][0] - w[0]) ** 2 + (pts[i][1] - w[1]) ** 2; if (d < bd) { bd = d; bi = i; } }
  if (j === 0) bi = 0;
  if (j === arr.length - 1) bi = pts.length - 1;
  from = Math.min(pts.length - 1, bi + 1);
  return bi;
});
const wins = [];
for (const bi of haltIdx) {
  let i0 = bi, i1 = bi;
  while (i0 > 0 && cum0[bi] - cum0[i0] < WIN) i0--;
  while (i1 < pts.length - 1 && cum0[i1] - cum0[bi] < WIN) i1++;
  const l = wins[wins.length - 1];
  if (l && i0 <= l[1]) l[1] = Math.max(l[1], i1); else wins.push([i0, i1]);
}

const out = [];
let last = 0, routed = 0, fallback = 0;
for (const [i0, i1] of wins) {
  for (let i = last; i < i0; i++) out.push(pts[i]);
  const seg = pts.slice(i0, i1 + 1);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of seg) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const g = buildGraph(railsIn(x0 - 0.3, y0 - 0.3, x1 + 0.3, y1 + 0.3));
  const sn = seg.map((p) => snapAll(g, p)); // Kandidaten je Stützpunkt
  const scw = cumOf(seg);
  // Abstand jedes Gleisknotens zur Strecke der Daten
  g.dr = new Float32Array(g.nodes.length);
  g.nodes.forEach((q, i) => { let d = Infinity; for (let k = 1; k < seg.length; k++) { const a = seg[k - 1], b = seg[k], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((q[0] - a[0]) * vx + (q[1] - a[1]) * vy) / L)) : 0; d = Math.min(d, Math.hypot(a[0] + vx * t - q[0], a[1] + vy * t - q[1])); } g.dr[i] = d; });
  const zones = [];
  // Wendestellen in den Daten (Richtung 300 m davor gegen 300 m danach): von mehreren Stützpunkten dort zählt nur der
  // erste, der auf einem Gleis liegt (die anderen liegen oft hinter dem Prellbock oder auf einem fremden Gleis)
  {
    const sc = cumOf(seg), at = (s) => { let i = 1; while (i < seg.length - 1 && sc[i] < s) i++; const t = (s - sc[i - 1]) / (sc[i] - sc[i - 1] || 1); return [seg[i - 1][0] + (seg[i][0] - seg[i - 1][0]) * t, seg[i - 1][1] + (seg[i][1] - seg[i - 1][1]) * t]; };
    let inZone = false;
    for (let k = 1; k < seg.length - 1; k++) {
      const a = at(sc[k] - 0.3), b = seg[k], c = at(sc[k] + 0.3), ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
      const rev = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1) < -0.3;
      if (!rev) { inZone = false; continue; }
      if (!inZone) { inZone = true; zones.push({ k0: k, pt: seg[k] }); }
      sn[k] = []; // Stützpunkte an der Wende liegen oft hinter dem Prellbock oder auf fremden Gleisen (S-Bahn-Tunnel)
    }
  }
  // Von Stützpunkt zu Stützpunkt übers Gleisnetz. Stützpunkte ohne Gleis daneben (z. B. auf dem Vorplatz hinter
  // dem Prellbock) werden übersprungen. Geht es vorwärts nicht weiter, darf der Zug dort wenden (Kopfbahnhof).
  if (process.env.FAHRT_DEBUG) (await import(pathToFileURL(process.env.FAHRT_DEBUG))).default({ g, seg, sn, zones, W, route });
  // ka: Stützpunkt der Daten, bis zu dem geroutet ist; cur: Gleisknoten, auf dem der Zug gerade steht (null: daneben)
  // hist: Gleisknoten, über die der Zug seit dem letzten Sprung gefahren ist (für die Wende auf demselben Gleis)
  // on[i]: Gleisknoten von out[wb + i] (-1: Punkt neben den Gleisen), über Sprünge hinweg
  let prev = null, ka = 0, cur = sn[0][0] ?? null, k = 1, hist = cur !== null ? [cur] : [];
  const wb = out.length, on = [cur ?? -1];
  out.push(cur !== null ? g.nodes[cur] : seg[0]);
  const N = g.nodes, near = (u, p, r) => Math.hypot(N[u][0] - p[0], N[u][1] - p[1]) <= r;
  const lenOf = (r) => { let L = 0; for (let i = 1; i < r.length; i++) L += Math.hypot(N[r[i]][0] - N[r[i - 1]][0], N[r[i]][1] - N[r[i - 1]][1]); return L; };
  // Kopfbahnhof: Bahnsteiggleis so wählen, dass Einfahrt + Ausfahrt zusammen am kürzesten sind (das kürzeste
  // Einfahrgleis hat oft keine Weiche zur Ausfahrt). Dafür ab gut 1 km vor dem Bahnhof neu routen. Prellböcke am
  // Bahnhofspunkt (die Wende in den Daten liegt oft schon im Gleisvorfeld, Stuttgart).
  const viaPlatform = (z, B, kk) => {
    const hp = P.halte.map(W).reduce((a, p) => (Math.hypot(p[0] - z.pt[0], p[1] - z.pt[1]) < Math.hypot(a[0] - z.pt[0], a[1] - z.pt[1]) ? p : a));
    const center = Math.hypot(hp[0] - z.pt[0], hp[1] - z.pt[1]) < 1.2 ? hp : z.pt;
    // nur die Prellbockreihe am Bahnhof (nicht kurze Stumpfgleise im Vorfeld): bis 200 m weiter weg als der nächste
    const cand = []; g.adj.forEach((ns, u) => { if (ns.size === 1 && near(u, center, 0.35)) cand.push([u, Math.hypot(N[u][0] - center[0], N[u][1] - center[1])]); });
    if (!cand.length) return null;
    const dmin = Math.min(...cand.map((c) => c[1])), ends = cand.filter((c) => c[1] <= dmin + 0.2).map((c) => c[0]);
    const hl = (i) => Math.hypot(out[wb + i][0] - out[wb + i - 1][0], out[wb + i][1] - out[wb + i - 1][1]);
    // Ausfahrt gleich bis gut 4 km hinter den Bahnhof mitbewerten: welches Bahnsteiggleis führt auf die Strecke der Daten
    // (Frankfurt: von den nördlichen Gleisen geht es vor Stadion nur über eine Verbindungskurve, die der ICE nicht fährt)
    let kf = kk;
    for (let j = kk + 1; j < seg.length && scw[j] - scw[kk] < 4.5; j++) if (sn[j].length) kf = j;
    const Bf = new Set(sn[kf]);
    const solve = (backKm) => {
      let i0 = on.length - 1, back = 0;
      for (; i0 > 0 && (back < backKm || on[i0] < 0); i0--) back += hl(i0);
      if (on[i0] < 0) return null;
      const pv = i0 > 0 && on[i0 - 1] >= 0 && g.adj[on[i0]].has(on[i0 - 1]) ? on[i0 - 1] : null;
      let best = null;
      for (const e of ends) {
        const rin = route(g, on[i0], new Set([e]), pv, back * 1.6 + 1.5, null, false);
        if (!rin) continue;
        const rout = route(g, e, Bf, null, Math.hypot(seg[kf][0] - N[e][0], seg[kf][1] - N[e][1]) * 5 + 3); // Platz für die Zusatzkosten abseits der Daten
        if (!rout) continue;
        const len = lenOf(rin) + lenOf(rout), L = lenOf(rin) + rout.cost + 3 * Math.hypot(N[e][0] - center[0], N[e][1] - center[1]); // Gleisende nah am Bahnhof bevorzugen
        if (!best || L < best.L) best = { L, len, rin, rout, i0 };
        if (best) best.minLen = Math.min(best.minLen ?? Infinity, len); // kürzester Weg überhaupt (für den Vergleich unten)
      }
      return best;
    };
    let best = solve(1.2);
    // weiter zurück neu routen, wenn das deutlich kürzer ist: die Daten nehmen manchmal einen Umweg, den der Zug nicht
    // fährt (Frankfurt: von Mannheim über die Ostseite statt über Stadion und Niederrad, wie in echt)
    for (const b of [3, 5, 7]) {
      const c = solve(b);
      if (!c || !best || c.i0 >= best.i0) continue;
      let had = best.minLen; for (let i = c.i0 + 1; i <= best.i0; i++) had += hl(i);
      if (c.minLen < had * 0.93) { console.log("Abkürzung vor dem Kopfbahnhof:", had.toFixed(2), "→", c.minLen.toFixed(2), "km"); best = c; }
    }
    if (!best) return null;
    if (process.env.DBG) console.log("viaPlatform rout", lenOf(best.rout).toFixed(2), "max dr", Math.max(...best.rout.map((u) => g.dr[u])).toFixed(3), "kk", kk, "k0", z.k0);
    out.length = wb + best.i0 + 1; on.length = best.i0 + 1; hist = [on[best.i0]];
    return { r: [...best.rin, ...best.rout.slice(1)], kk: kf };
  };
  // Wende, wenn der kürzeste Weg mit Wende zu lang ist: bis zum Prellbock vorfahren, dann auf dem Einfahrgleis
  // zurück, bis eine Weiche zum Ziel abzweigt
  const reverseOut = (z, B, kk) => {
    const ends = new Set();
    g.adj.forEach((ns, u) => { if (ns.size === 1 && near(u, z.pt, 0.45)) ends.add(u); });
    const r1 = ends.has(cur) ? [cur] : route(g, cur, ends, prev, 1.5);
    if (!r1) return null;
    const h = [...hist, ...r1.slice(1)];
    for (let i = h.length - 2, back = 0; i >= 0 && back < 3.5; i--) {
      back += Math.hypot(N[h[i]][0] - N[h[i + 1]][0], N[h[i]][1] - N[h[i + 1]][1]);
      const chord = Math.hypot(seg[kk][0] - N[h[i]][0], seg[kk][1] - N[h[i]][1]);
      const r2 = route(g, h[i], B, h[i + 1], chord * 2.5 + 0.8);
      if (r2) return [...r1, ...h.slice(i, h.length - 1).reverse(), ...r2.slice(1)];
    }
    return null;
  };
  while (k < seg.length) {
    let done = false;
    if (cur !== null) {
      for (let kk = k; kk <= Math.min(seg.length - 1, k + 4) && !done; kk++) {
        if (!sn[kk].length) continue;
        const chord = Math.hypot(seg[kk][0] - seg[ka][0], seg[kk][1] - seg[ka][1]);
        const z = zones.find((z) => z.k0 > ka && z.k0 < kk), B = new Set(sn[kk]);
        let r = null, kkU = kk;
        if (z) { const v = viaPlatform(z, B, kk); if (v) { r = v.r; kkU = v.kk; } }
        r = r || route(g, cur, B, prev, chord * 2.5 + 0.8 + (z ? 1 : 0), z ? z.pt : null) || (z ? reverseOut(z, B, kk) : null) ||
          (prev !== null && !z ? route(g, cur, B, null, chord * 2.5 + 0.8) : null);
        if (r && r.length > 1) {
          for (let i = 1; i < r.length; i++) out.push(N[r[i]]);
          hist.push(...r.slice(1)); on.push(...r.slice(1));
          prev = r[r.length - 2]; cur = r[r.length - 1]; routed++; ka = kkU; k = kkU + 1; done = true;
          if (process.env.DBG && r.some((u) => g.dr[u] > 0.025)) console.log("Abweichung", ka, kk, r.length, Math.max(...r.map((u) => g.dr[u])).toFixed(3), z ? "zone" : "");
          if (z) console.log("Wende bei", z.pt.map((v) => v.toFixed(2)).join(","), "über", r.length, "Knoten");
        }
      }
    }
    if (!done) { cur = sn[k][0] ?? null; out.push(cur !== null ? N[cur] : seg[k]); on.push(cur ?? -1); prev = null; hist = cur !== null ? [cur] : []; ka = k; k++; fallback++; }
  }
  // Durchgangsbahnhof mit großer Halle: das Gleis nehmen, das am nächsten unter der Mitte der Halle liegt
  // (Köln: die Daten treffen ein Randgleis, der Zug stand dann neben dem Gewölbe statt darunter)
  for (const name of HALL_TRACK) {
    const w = W(name);
    if (!seg.some((p) => Math.hypot(p[0] - w[0], p[1] - w[1]) < 0.5)) continue;
    const hc = hallCenter(w); if (process.env.DBG) console.log("Halle", name, hc); if (!hc) continue;
    const hl = (i) => Math.hypot(out[wb + i][0] - out[wb + i - 1][0], out[wb + i][1] - out[wb + i - 1][1]);
    let ic = 0; for (let i = 1; i < on.length; i++) if (Math.hypot(out[wb + i][0] - hc[0], out[wb + i][1] - hc[1]) < Math.hypot(out[wb + ic][0] - hc[0], out[wb + ic][1] - hc[1])) ic = i;
    let ia = ic, ib = ic, d = 0;
    for (; ia > 0 && (d < 1.0 || on[ia] < 0); ia--) d += hl(ia);
    for (d = 0; ib < on.length - 1 && (d < 1.0 || on[ib] < 0); ib++) d += hl(ib + 1);
    if (process.env.DBG) console.log("Halle ia/ib", ia, ic, ib, on[ia], on[ib]); if (on[ia] < 0 || on[ib] < 0) continue;
    let had = 0; for (let i = ia + 1; i <= ib; i++) had += hl(i);
    const pv = ia > 0 && on[ia - 1] >= 0 && g.adj[on[ia]].has(on[ia - 1]) ? on[ia - 1] : null;
    const dSeg = (r) => { let m = Infinity; for (let i = 1; i < r.length; i++) { const a = N[r[i - 1]], b = N[r[i]], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((hc[0] - a[0]) * vx + (hc[1] - a[1]) * vy) / L)) : 0; m = Math.min(m, Math.hypot(a[0] + vx * t - hc[0], a[1] + vy * t - hc[1])); } return m; };
    const was = dSeg(on.slice(ia, ib + 1));
    let best = null;
    g.nodes.forEach((q, v) => {
      if (!near(v, hc, 0.15)) return;
      const r1 = route(g, on[ia], new Set([v]), pv, had + 0.5, null, false); if (!r1) return;
      const r2 = route(g, v, new Set([on[ib]]), r1.length > 1 ? r1[r1.length - 2] : pv, had + 0.5, null, false); if (!r2) return;
      const r = [...r1, ...r2.slice(1)], len = lenOf(r);
      if (len > had + 0.15) return; // kein Umweg
      const dc = dSeg(r);
      if (!best || dc < best.dc - 0.003 || (dc < best.dc + 0.003 && len < best.len)) best = { r, dc, len };
    });
    if (process.env.DBG) console.log("Halle best", was, best && best.dc, best && best.len, had); if (!best || best.dc > was - 0.01) continue;
    out.splice(wb + ia + 1, ib - ia, ...best.r.slice(1).map((u) => N[u]));
    on.splice(ia + 1, ib - ia, ...best.r.slice(1));
    console.log(`${name}: Gleis unter der Hallenmitte (${Math.round(was * 1000)} → ${Math.round(best.dc * 1000)} m neben der Mitte)`);
  }
  last = i1 + 1;
}
for (let i = last; i < pts.length; i++) out.push(pts[i]);
// doppelte und fast doppelte Punkte raus
const fin = [out[0]];
for (const p of out) { const l = fin[fin.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 0.002) fin.push(p); }
let cum = cumOf(fin);

// Kopfbahnhof: die Gleise enden manchmal weit vor dem Empfangsgebäude (Stuttgart: seit der Baustelle von Stuttgart 21
// gut 100 m vor dem Bonatzbau). Dort das Gleis in Fahrtrichtung bis kurz vor das Gebäude verlängern, damit der Zug am
// Bahnhof hält; er fährt auf demselben Stück zurück.
function buildingAhead(p, u) {
  railsIn(p[0] - 0.4, p[1] - 0.4, p[0] + 0.4, p[1] + 0.4); // Kacheln laden
  let best = null;
  for (const t of tileCache.values()) {
    if (!t) continue;
    const [lon0, lat0] = t.o, kx = 111320 * Math.cos(((lat0 + TY / 2) * Math.PI) / 180);
    const toW = (x, y) => [(lon0 + x / kx) * K * COS0, (lat0 + y / 111320) * K];
    for (const rec of t.b) {
      if (rec[6] !== 1) continue;
      const r = rec[7], n = r.length / 2; let A = 0;
      for (let i = 0; i < n; i++) { const k = (i + 1) % n; A += r[2 * i] * r[2 * k + 1] - r[2 * k] * r[2 * i + 1]; }
      if (Math.abs(A / 2) < 1000) continue;
      // steht der Prellbock schon im Gebäude (Halle als Bahnhofsgebäude erfasst, Frankfurt), zählt es nicht
      let inside = false;
      for (let i = 0, j = n - 1; i < n; j = i++) { const a = toW(r[2 * i], r[2 * i + 1]), b = toW(r[2 * j], r[2 * j + 1]); if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside; }
      if (inside) continue;
      for (let i = 0; i < n; i++) {
        const a = toW(r[2 * i], r[2 * i + 1]), b = toW(r[2 * ((i + 1) % n)], r[2 * ((i + 1) % n) + 1]);
        const ex = b[0] - a[0], ey = b[1] - a[1], den = u[0] * ey - u[1] * ex;
        if (Math.abs(den) < 1e-12) continue;
        const tt = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den, ss = ((a[0] - p[0]) * u[1] - (a[1] - p[1]) * u[0]) / den;
        if (tt > 0 && ss >= 0 && ss <= 1 && (best === null || tt < best)) best = tt;
      }
    }
  }
  return best;
}
{
  const pos = (s) => { let i = 1; while (i < fin.length - 1 && cum[i] < s) i++; const k = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return [fin[i - 1][0] + (fin[i][0] - fin[i - 1][0]) * k, fin[i - 1][1] + (fin[i][1] - fin[i - 1][1]) * k]; };
  const idx = [];
  for (let i = 1; i < fin.length - 1; i++) {
    const a = pos(cum[i] - 0.05), b = fin[i], c = pos(cum[i] + 0.05), ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    if ((ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1) < -0.6 && (!idx.length || cum[i] - cum[idx[idx.length - 1]] > 1)) idx.push(i);
  }
  for (const i of idx.reverse()) {
    const a = pos(cum[i] - 0.06), b = fin[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const hit = buildingAhead(b, u);
    if (hit === null || hit < 0.03 || hit > 0.3) continue;
    // vor dem Empfangsgebäude (Stuttgart: Bonatzbau) liegt die rund 95 m tiefe Querbahnsteighalle; der Zug hält gut
    // 10 m davor, nicht bis an die Mauer
    const e = hit - 0.109;
    if (e < 0.005) continue;
    fin.splice(i + 1, 0, [b[0] + u[0] * e, b[1] + u[1] * e], [b[0], b[1]]);
    console.log(`Kopfbahnhof: Gleis um ${Math.round(e * 1000)} m bis vor das Bahnhofsgebäude verlängert`);
  }
  cum = cumOf(fin);
}

// ---------- Halte: nächster Punkt, Wendepunkt am Kopfbahnhof ----------
const posAt = (s) => { let i = 1; while (i < fin.length - 1 && cum[i] < s) i++; const k = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return [fin[i - 1][0] + (fin[i][0] - fin[i - 1][0]) * k, fin[i - 1][1] + (fin[i][1] - fin[i - 1][1]) * k]; };
const revs = [], revCos = [];
for (let i = 1; i < fin.length - 1; i++) {
  const a = posAt(cum[i] - 0.05), b = fin[i], c = posAt(cum[i] + 0.05);
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
  const cs = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
  if (cs >= -0.6) continue;
  // mehrere Kandidaten dicht beieinander (kurze Verlängerung vor dem Prellbock): die schärfste Wende zählt
  if (!revs.length || cum[i] - revs[revs.length - 1] > 1) { revs.push(cum[i]); revCos.push(cs); }
  else if (cs < revCos[revCos.length - 1]) { revs[revs.length - 1] = cum[i]; revCos[revCos.length - 1] = cs; }
}
// Mitte der Bahnsteige: Bahnsteigdächer (st 2) aus den Kacheln nahe am Bahnhofspunkt und direkt an der Strecke,
// nach Fläche gewichtet. Der Bahnhofspunkt der Daten liegt oft am Empfangsgebäude oder daneben (Aachen: 185 m östlich
// der Bahnsteighallen, der Zug hielt davor).
function platformCenter(w) {
  let sx = 0, sy = 0, sa = 0;
  const near = fin.filter((p) => Math.abs(p[0] - w[0]) < 0.5 && Math.abs(p[1] - w[1]) < 0.5);
  const dRoute = (q) => { let d = Infinity; for (let i = 1; i < near.length; i++) { const a = near[i - 1], b = near[i], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((q[0] - a[0]) * vx + (q[1] - a[1]) * vy) / L)) : 0; d = Math.min(d, Math.hypot(a[0] + vx * t - q[0], a[1] + vy * t - q[1])); } return d; };
  railsIn(w[0] - 0.4, w[1] - 0.4, w[0] + 0.4, w[1] + 0.4); // lädt die Kacheln in tileCache
  for (const t of tileCache.values()) {
    if (!t) continue;
    const [lon0, lat0] = t.o, kx = 111320 * Math.cos(((lat0 + TY / 2) * Math.PI) / 180);
    for (const rec of t.b) {
      if (rec[6] !== 2) continue;
      const r = rec[7], n = r.length / 2; let A = 0, cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { const k = (i + 1) % n, c = r[2 * i] * r[2 * k + 1] - r[2 * k] * r[2 * i + 1]; A += c; cx += (r[2 * i] + r[2 * k]) * c; cy += (r[2 * i + 1] + r[2 * k + 1]) * c; }
      if (Math.abs(A / 2) < 300) continue;
      const q = [(lon0 + cx / (3 * A) / kx) * K * COS0, (lat0 + cy / (3 * A) / 111320) * K];
      if (Math.hypot(q[0] - w[0], q[1] - w[1]) > 0.35 || dRoute(q) > 0.12) continue;
      sx += q[0] * Math.abs(A); sy += q[1] * Math.abs(A); sa += Math.abs(A);
    }
  }
  return sa ? [sx / sa, sy / sa] : w;
}
let si = 0;
const stops = P.halte.map((name, j, arr) => {
  const w = j > 0 && j < arr.length - 1 ? (HALL_TRACK.includes(name) && hallCenter(W(name))) || platformCenter(W(name)) : W(name);
  const moved = Math.round(Math.hypot(w[0] - W(name)[0], w[1] - W(name)[1]) * 1000);
  if (moved > 30) console.log(`  ${name}: Bahnsteigmitte ${moved} m neben dem Bahnhofspunkt`);
  let bs = 0, bd = Infinity;
  for (let i = si + 1; i < fin.length; i++) {
    const a = fin[i - 1], b = fin[i], vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, ((w[0] - a[0]) * vx + (w[1] - a[1]) * vy) / L)) : 0;
    const d = Math.hypot(a[0] + vx * t - w[0], a[1] + vy * t - w[1]);
    if (d < bd - 1e-9) { bd = d; bs = cum[i - 1] + Math.sqrt(L) * t; si = i - 1; }
    if (cum[i] - bs > 25 && bd < 0.5) break; // nicht über spätere Durchfahrten hinaus suchen
  }
  if (j === 0) bs = 0;
  if (j === arr.length - 1) bs = cum[cum.length - 1];
  const rev = revs.find((r) => Math.abs(r - bs) < 0.9) ?? null;
  return { name, s: +bs.toFixed(4), rev: rev === null ? null : +rev.toFixed(4), off: Math.round(bd * 1000) };
});

const file = path.join(V4, "data/fahrt.json");
fs.writeFileSync(file, JSON.stringify({ start: P.start, ziel: P.ziel, datum: P.datum, pts: fin.flatMap(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]), stops: stops.map(({ off, ...s }) => s) }));
console.log(`${pts.length} → ${fin.length} Punkte, ${routed} Abschnitte übers Gleisnetz, ${fallback} gerade gelassen, Länge ${cum0[cum0.length - 1].toFixed(1)} → ${cum[cum.length - 1].toFixed(1)} km`);
for (const s of stops) console.log(`  ${s.name.padEnd(30)} s ${s.s.toFixed(2).padStart(7)}  ${s.off} m neben der Strecke${s.rev !== null ? `  Kopfbahnhof, Wende bei ${s.rev.toFixed(2)}` : ""}`);
console.log(`${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
