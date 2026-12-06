// Umgebung entlang meiner Strecken (data/route, ausgeschnitten mit tools/extract_route.py): Kacheln von 0,05° x 0,035°
// mit Gebäuden (bis 260 m neben den Gleisen, bis 800 m um die Bahnhöfe), Wald, Wasser, Flüssen, Straßen und Gleisen.
// Geladen wird nur, was gebraucht wird; die Gebäude-Netze entstehen in kleinen Portionen im Leerlauf (kein Ruckeln).
import { buildMesh, fixHeight, canopyBoxes, addBoxes } from "./city.js";
import { COS0 } from "./data.js";

const K = (6371 * Math.PI) / 180, TX = 0.05, TY = 0.035;
const lonOf = (X) => X / (K * COS0), latOf = (Y) => Y / K;
const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 6 }), 16));

// skip(x, y): Gebäude an diesem Weltpunkt gar nicht erst bauen (z. B. dort, wo schon Stadtdaten liegen)
export function createCorridor({ budget = 6, onGrow, skip } = {}) {
  const tiles = new Map();
  let version = 0, building = false, fx = 0, fy = 0;
  function load(key) {
    if (tiles.has(key)) return tiles.get(key).p;
    const t = { key, st: "load", b: [], f: [], w: [], wl: [], r: [], rl: [], recs: [], ri: 0, mid: null };
    tiles.set(key, t);
    t.p = fetch(`data/route/${key}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d || !tiles.has(key)) { t.st = "none"; return; }
      const [lon0, lat0] = d.o, kx = 111320 * Math.cos(((lat0 + TY / 2) * Math.PI) / 180);
      t.toW = (x, y) => [(lon0 + x / kx) * K * COS0, (lat0 + y / 111320) * K];
      t.mid = t.toW(1750, 1950);
      const conv = (a, off = 0) => { const g = new Float64Array(a.length - off); for (let i = off; i < a.length; i += 2) { const [X, Y] = t.toW(a[i], a[i + 1]); g[i - off] = X; g[i - off + 1] = Y; } return g; };
      t.f = d.f.map((a) => conv(a)); t.w = d.w.map((a) => conv(a)); t.wl = d.wl.map((a) => conv(a)); t.rl = d.rl.map((a) => conv(a));
      t.r = d.r.map((a) => ({ cls: a[0], g: conv(a, 1) }));
      // nächste Gebäude zuerst bauen
      t.recs = d.b.map((rec) => { const r = [rec[0], rec[1], rec[2], rec[3], rec[4], rec[5], rec[6], rec[7], []]; r.part = rec[8] === 1; return r; });
      t.st = "ok"; version++;
      onGrow && onGrow();
      grow();
    }).catch(() => { t.st = "none"; });
    return t.p;
  }
  const dist = (t) => (t.mid ? Math.hypot(t.mid[0] - fx, t.mid[1] - fy) : 99);
  function grow() {
    if (building) return;
    building = true;
    const step = (dl) => {
      const t0 = performance.now(), lim = Math.max(2, Math.min(budget, dl && dl.timeRemaining ? dl.timeRemaining() : budget));
      const order = [...tiles.values()].filter((t) => t.st === "ok" && t.ri < t.recs.length).sort((a, b) => dist(a) - dist(b));
      let n = 0;
      for (const t of order) {
        while (t.ri < t.recs.length && performance.now() - t0 < lim) {
          const rec = t.recs[t.ri++];
          if (skip && skip(...t.toW(rec[7][0], rec[7][1]))) continue;
          try {
            fixHeight(rec, rec.part ? { keep: true, hips: false } : {}); // Gebäudeteile (station_parts.py) haben echte Höhen
            const cb = canopyBoxes(rec), m = buildMesh(rec, t.toW); m.st = rec[6];
            if (cb) addBoxes(m, t.toW, cb); // Bahnsteigdächer auf Stützen statt Kästen
            t.b.push(m); n++;
          } catch { /* kaputte Geometrie */ }
        }
        if (performance.now() - t0 >= lim) break;
      }
      if (n) { version++; onGrow && onGrow(); }
      if (order.length) idle(step, { timeout: 60 }); else building = false;
    };
    idle(step, { timeout: 60 });
  }
  // Kacheln für eine Liste von Weltpunkten (Nachbarkacheln nur, wenn ein Punkt nahe am Rand liegt)
  function keysFor(pts) {
    const keys = new Set();
    for (const [x, y] of pts) {
      const lo = lonOf(x) / TX, la = latOf(y) / TY, ix = Math.floor(lo), iy = Math.floor(la), ax = lo - ix, ay = la - iy;
      keys.add(`${ix}_${iy}`);
      if (ax < 0.4) keys.add(`${ix - 1}_${iy}`); if (ax > 0.6) keys.add(`${ix + 1}_${iy}`);
      if (ay < 0.4) keys.add(`${ix}_${iy - 1}`); if (ay > 0.6) keys.add(`${ix}_${iy + 1}`);
    }
    return keys;
  }
  return {
    want: (pts) => Promise.all([...keysFor(pts)].map(load)),
    keysFor,
    // alles außer diesen Kacheln freigeben
    keep(keys) { for (const k of [...tiles.keys()]) if (!keys.has(k) && tiles.get(k).st !== "load") tiles.delete(k); },
    clear() { tiles.clear(); version++; },
    focus(x, y) { fx = x; fy = y; },
    ready: () => [...tiles.values()].filter((t) => t.st === "ok"),
    get version() { return version; },
  };
}
