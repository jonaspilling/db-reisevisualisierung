// Die Stadt um einen Bahnhof aus OpenStreetMap (ausgeschnitten mit tools/extract_city.py aus den OSM-Dateien im Projekt).
// Jedes Gebäude wird einmal in ein kleines 3D-Netz umgerechnet: Wände, Dachflächen (nach roof:shape), Dachdeckel.
// Koordinaten danach in Welt-Kilometern (wie die Fahrtlinien), Höhen ebenfalls in Kilometern.

const file = (key) => key.replace(/[() ]/g, "_");

// ---------- kleine Geometrie-Helfer (lokale Meter) ----------
function signedArea(p) {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
  }
  return a / 2;
}
function reverseRing(p) {
  const out = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i], p[i + 1]);
  return out;
}
function centroid(p) {
  let x = 0, y = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) { x += p[2 * i]; y += p[2 * i + 1]; }
  return [x / n, y / n];
}
// Hauptachse (Richtung der größten Ausdehnung) eines Punkthaufens
function principalAxis(p) {
  const [cx, cy] = centroid(p);
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < p.length; i += 2) {
    const dx = p[i] - cx, dy = p[i + 1] - cy;
    sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  return 0.5 * Math.atan2(2 * sxy, sxx - syy);
}
// Flächennormale nach Newell (robust auch für Dreiecke mit doppelten Punkten)
function newell(pts) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// Umriss vereinfachen (Douglas-Peucker für geschlossene Ringe): Punkte auf geraden Kanten fallen weg,
// sonst wird aus jedem Zwischenpunkt eine senkrechte Wandkante
function simplifyRing(p, tol) {
  const n = p.length / 2;
  if (n <= 4) return p;
  const pt = (i) => [p[2 * (i % n)], p[2 * (i % n) + 1]];
  // Startpunkt und der am weitesten entfernte Punkt teilen den Ring in zwei Hälften
  let far = 0, fd = -1;
  const [x0, y0] = pt(0);
  for (let i = 1; i < n; i++) { const [x, y] = pt(i); const d = (x - x0) ** 2 + (y - y0) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n);
  keep[0] = keep[far] = 1;
  const rdp = (a, b) => {
    const [ax, ay] = pt(a), [bx, by] = pt(b);
    const L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pt(i);
      const d = Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best % n] = 1; rdp(a, best); rdp(best, b); }
  };
  rdp(0, far);
  rdp(far, n);
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[2 * i], p[2 * i + 1]);
  return out.length >= 6 ? out : p;
}

// ---------- ein Gebäude als Netz ----------
export function buildMesh(rec, toW) {
  let [h, mh, rs, rh, rd, across, st, outer, holes] = rec;
  outer = simplifyRing(outer, rs === 5 ? 0.35 : 0.6);
  holes = (holes || []).map((r) => simplifyRing(r, 0.6));
  if (signedArea(outer) < 0) outer = reverseRing(outer); // außen gegen den Uhrzeigersinn
  holes = (holes || []).map((r) => (signedArea(r) > 0 ? reverseRing(r) : r)); // innen im Uhrzeigersinn
  if (holes.length) rs = 0; // Dächer mit Innenhof: flach
  const n = outer.length / 2;
  const area = Math.abs(signedArea(outer));

  // Firstrichtung u, quer dazu v
  let ang;
  if (rd >= 0) ang = Math.PI / 2 - ((rd + 90) * Math.PI) / 180; // roof:direction ist die Gefällerichtung (Kompass)
  else ang = principalAxis(outer);
  if (across) ang += Math.PI / 2;
  const ux = Math.cos(ang), uy = Math.sin(ang), vx = -uy, vy = ux;
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
  for (let i = 0; i < n; i++) {
    const u = outer[2 * i] * ux + outer[2 * i + 1] * uy, v = outer[2 * i] * vx + outer[2 * i + 1] * vy;
    umin = Math.min(umin, u); umax = Math.max(umax, u); vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
  }
  const L = umax - umin, Wd = vmax - vmin, cu = (umin + umax) / 2, cv = (vmin + vmax) / 2;

  if (rs && rh < 0) rh = Math.min(12, Wd * [0, 0.35, 0.35, 0.45, 0.5, 0.3, 0.15][rs]);
  if (!rs) rh = 0;
  const area0 = Math.abs(signedArea(outer));
  // Bahnsteighallen: fast halbkreisförmige Tonnen (wie die großen Hallen in Frankfurt), nicht flach
  const hall = rs === 5 && st > 0 && area0 / Math.max(1, L * Wd) > 0.72;
  if (hall) rh = Math.max(rh, Math.min((rec.rise ?? 0.42) * Wd, h - mh - 1.5));
  if (hall && rec.rise != null && rec.rise < 0.3) rh = Math.min(rh, rec.rise * Wd); // flache Hallen (Lille)
  if (h - rh < mh + 0.5) rh = Math.max(0, h - mh - 0.5);
  const ze = h - rh;

  // Dachringe: jeder Ring ist der Grundriss, in u und v zum Mittelpunkt gestaucht, auf einer Höhe
  let rings;
  switch (rs) {
    case 1: rings = [[1, 1, ze], [1, 0, h]]; break; // Satteldach
    case 2: rings = [[1, 1, ze], [Math.max(0, (L - Wd) / L), 0, h]]; break; // Walmdach
    case 3: rings = [[1, 1, ze], [0, 0, h]]; break; // Zeltdach
    case 4: rings = [0, 1, 2, 3, 4].map((k) => { const t = (k / 4) * (Math.PI / 2); return [Math.cos(t), Math.cos(t), ze + rh * Math.sin(t)]; }); break; // Kuppel
    case 5: rings = [0, 1, 2, 3, 4].map((k) => { const t = (k / 4) * (Math.PI / 2); return [1, Math.cos(t), ze + rh * Math.sin(t)]; }); break; // Tonnendach
    default: rings = [[1, 1, ze]];
  }

  const V = []; // Weltpunkte (x, y, z) in km
  const add = (x, y, z) => { const [X, Y] = toW(x, y); V.push(X, Y, z / 1000); return V.length / 3 - 1; };
  const ringIdx = (sc, z, skillion) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const x = outer[2 * i], y = outer[2 * i + 1];
      const u = x * ux + y * uy - cu, v = x * vx + y * vy - cv;
      const U = cu + u * sc[0], Vv = cv + v * sc[1];
      const zz = skillion ? ze + rh * ((v + Wd / 2) / (Wd || 1)) : z;
      out.push(add(U * ux + Vv * vx, U * uy + Vv * vy, zz));
    }
    return out;
  };
  const base = [];
  for (let i = 0; i < n; i++) base.push(add(outer[2 * i], outer[2 * i + 1], mh));
  const R = rings.map((r) => ringIdx(r, r[2], rs === 6));

  const P = (i) => [V[3 * i], V[3 * i + 1], V[3 * i + 2]];
  const F = [];
  const face = (idx, kind) => {
    const pts = idx.map(P);
    // Normale in Metern rechnen (Höhe ist in km wie x/y, also passt das Verhältnis)
    F.push({ i: idx, n: newell(pts), kind });
  };
  // Wände außen (mit Länge und Höhe für Fenster und Türen)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face([base[i], base[j], R[0][j], R[0][i]], 0);
    const f = F[F.length - 1];
    f.len = Math.hypot(outer[2 * j] - outer[2 * i], outer[2 * j + 1] - outer[2 * i + 1]);
    f.wh = ze - mh;
    f.a = [outer[2 * i], outer[2 * i + 1]]; // Wandanfang und -ende in lokalen Metern (für Türen)
    f.b = [outer[2 * j], outer[2 * j + 1]];
  }
  // Wände der Innenhöfe und Deckel mit Löchern
  const holeIdx = [];
  for (const hr of holes) {
    const m = hr.length / 2, b2 = [], t2 = [];
    for (let i = 0; i < m; i++) { b2.push(add(hr[2 * i], hr[2 * i + 1], mh)); t2.push(add(hr[2 * i], hr[2 * i + 1], ze)); }
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      face([b2[i], b2[j], t2[j], t2[i]], 0);
    }
    holeIdx.push(t2);
  }
  // Sattel- und Tonnendächer auf (fast) rechteckigen Grundrissen: richtig als Streifen mit senkrechten Giebeln
  // bauen (sonst sehen Bahnsteighallen von vorn wie Kuppeln aus)
  const rectish = area / Math.max(1, L * Wd) > 0.72;
  if ((rs === 1 || rs === 5) && rectish) {
    const segs = hall ? 18 : 10;
    const prof = rs === 1
      ? [[-1, 0], [0, 1], [1, 0]]
      : Array.from({ length: segs + 1 }, (_, k) => { const t = Math.PI - (k / segs) * Math.PI; return [Math.cos(t), Math.sin(t)]; });
    const P0 = (u, pv) => add((cu + u) * ux + (cv + pv[0] * Wd / 2) * vx, (cu + u) * uy + (cv + pv[0] * Wd / 2) * vy, ze + rh * pv[1]);
    const A = prof.map((pv) => P0(-L / 2, pv)), B = prof.map((pv) => P0(L / 2, pv));
    const center = [ (cu) * ux + cv * vx, cu * uy + cv * vy ];
    const [cX, cY] = toW(center[0], center[1]);
    const outward = (idx) => {
      // Fläche so drehen, dass die Normale vom Gebäude weg zeigt
      const pts = idx.map(P);
      const n0 = newell(pts);
      let mx = 0, my = 0, mz = 0;
      for (const p of pts) { mx += p[0]; my += p[1]; mz += p[2]; }
      mx /= pts.length; my /= pts.length; mz /= pts.length;
      const dot = n0[0] * (mx - cX) + n0[1] * (my - cY) + n0[2] * (mz - (ze / 1000)) * 0.3;
      return dot >= 0 ? idx : idx.slice().reverse();
    };
    // Querrippen über das Dach (Hallen alle ~9 m, sonst ~12 m) als Linien auf den Dachstreifen
    const nr = rs === 5 ? Math.max(1, Math.round(L / (hall ? 9 : 12))) : 0;
    for (let k = 0; k < prof.length - 1; k++) {
      const idx = outward([A[k], A[k + 1], B[k + 1], B[k]]);
      const f = { i: idx, n: newell(idx.map(P)), kind: 1 };
      if (nr > 1) {
        f.lines = [];
        for (let r = 1; r < nr; r++) {
          const u = -L / 2 + (L * r) / nr;
          f.lines.push([P0(u, prof[k]), P0(u, prof[k + 1])]);
        }
      }
      F.push(f);
    }
    // Giebel mit senkrechten Sprossen (Glasfront der Halle)
    for (const [G, u] of [[A, -L / 2], [B, L / 2]]) {
      const idx = outward(G.slice());
      const f = { i: idx, n: newell(idx.map(P)), kind: 1 };
      if (rs === 5 && hall) {
        // verglaster Halbkreisgiebel: Rahmenbogen innen, senkrechte Sprossen, Kämpferband, kurze Bogensteine
        f.lines = [];
        const fi = 0.86;
        const inner = prof.map(([x, z]) => P0(u, [x * fi, z * fi]));
        for (let k = 0; k < prof.length - 1; k++) f.lines.push([inner[k], inner[k + 1]]);
        for (let k = 1; k < prof.length - 1; k++) {
          f.lines.push([inner[k], P0(u, [prof[k][0] * fi, 0])]);
          if (k % 2 === 0) f.lines.push([G[k], inner[k]]);
        }
        for (const zq of [0.38, 0.62]) {
          const xq = Math.sqrt(1 - (zq / fi) ** 2) * fi;
          f.lines.push([P0(u, [-xq, zq]), P0(u, [xq, zq])]);
        }
      } else if (rs === 5) {
        f.lines = [];
        for (let k = 1; k < prof.length - 1; k++) f.lines.push([G[k], P0(u, [prof[k][0], 0])]);
        const zq = 0.55; // Kämpferlinie
        const xq = Math.sqrt(1 - zq * zq);
        f.lines.push([P0(u, [-xq, zq]), P0(u, [xq, zq])]);
      }
      F.push(f);
    }
  } else {
    // alle anderen Dächer: Grundriss in Ringen zum Mittelpunkt hin stauchen
    for (let k = 0; k < R.length - 1; k++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face([R[k][i], R[k][j], R[k + 1][j], R[k + 1][i]], 1);
      }
  }
  // Deckel (flaches Dach, Pultdach oder oberster Kuppelring)
  if (rs === 0 || rs === 6 || rs === 4) {
    const top = R[R.length - 1];
    const f = { i: top, n: rs === 6 ? newell(top.map(P)) : [0, 0, 1], kind: 2, holes: holeIdx };
    // München: flaches Hallendach mit aufgesetzten Oberlicht-Kästen quer über die Halle
    let pushed = false;
    if (rs === 0 && rec.lantern && area > 2000 && rectish && !holes.length) {
      F.push(f); // erst das Dach, dann die Aufbauten darauf
      pushed = true;
      const bandW = 4, gap = 13, hz = h + 2.6;
      const box = (u0, u1, v0, v1) => {
        const c = (u, v) => [(cu + u) * ux + (cv + v) * vx, (cu + u) * uy + (cv + v) * vy];
        const ring = [c(u0, v0), c(u1, v0), c(u1, v1), c(u0, v1)];
        const b = ring.map(([x, y]) => add(x, y, h)), t = ring.map(([x, y]) => add(x, y, hz));
        for (let i = 0; i < 4; i++) face([b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]], 0);
        const topF = { i: t, n: [0, 0, 1], kind: 2, lines: [[add(...c((u0 + u1) / 2, v0), hz), add(...c((u0 + u1) / 2, v1), hz)]] };
        F.push(topF);
      };
      for (let u = -L / 2 + gap / 2; u < L / 2 - bandW; u += gap) box(u, u + bandW, -Wd * 0.44, Wd * 0.44);
    } else if (rs === 0 && st > 0 && area > 1500 && rectish && !holes.length) {
      // große flache Bahnhofsdächer: Oberlichtbänder quer über das Dach
      f.lines = [];
      const step = Math.max(6, Math.min(12, L / 14));
      for (let u = -L / 2 + step; u < L / 2 - step / 2; u += step) {
        const pa = (cu + u) * ux + (cv - Wd * 0.42) * vx, pb = (cu + u) * uy + (cv - Wd * 0.42) * vy;
        const qa = (cu + u) * ux + (cv + Wd * 0.42) * vx, qb = (cu + u) * uy + (cv + Wd * 0.42) * vy;
        f.lines.push([add(pa, pb, h), add(qa, qb, h)]);
      }
    }
    if (!pushed) F.push(f);
  }
  const [cx, cy] = centroid(outer);
  let rad = 0;
  for (let i = 0; i < n; i++) rad = Math.max(rad, Math.hypot(outer[2 * i] - cx, outer[2 * i + 1] - cy));
  const [wx, wy] = toW(cx, cy);
  return { V: new Float64Array(V), F, st, lo: outer, top: R[0], h: h / 1000, ze: ze / 1000, mh: mh / 1000, c: [wx, wy, h / 2000], lc: [cx, cy], rad: rad / 1000, area, floors: Math.max(0, Math.floor((ze - mh) / 3.2)) };
}

// ---------- Bahnhofsdetails (Zugfahrt und Karte): woran man den Bahnhof erkennt ----------
// Bahnsteigdächer sind in OSM nur Umrisse (sie würden als massive Kästen über den Gleisen stehen). Am Bahnhof werden
// sie zu dünnen Dachplatten auf einer Stützenreihe, darunter ein erhöhter Bahnsteig, der über das Dach hinausreicht.
// Empfangsgebäude bekommen Geschoss- und Fensterlinien auf den Fassaden.
// Ablauf: fixHeight(rec) -> boxes = canopyBoxes(rec) -> m = buildMesh(rec) -> boxes ? addBoxes(m, toW, boxes) : addFacade(m, toW)
export function axisOf(o) {
  const n = o.length / 2; let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += o[2 * i]; cy += o[2 * i + 1]; }
  cx /= n; cy /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const x = o[2 * i] - cx, y = o[2 * i + 1] - cy; sxx += x * x; syy += y * y; sxy += x * y; }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(a), uy = Math.sin(a);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, A = 0;
  for (let i = 0; i < n; i++) {
    const x = o[2 * i] - cx, y = o[2 * i + 1] - cy, u = x * ux + y * uy, v = -x * uy + y * ux, j = (i + 1) % n;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    A += o[2 * i] * o[2 * j + 1] - o[2 * j] * o[2 * i + 1];
  }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  // Punkt (u, v) relativ zur Mitte des Rechtecks -> lokale Meter
  const at = (u, v) => [cx + (cu + u) * ux - (cv + v) * uy, cy + (cu + u) * uy + (cv + v) * ux];
  return { L: u1 - u0, W: v1 - v0, A: Math.abs(A / 2), at };
}
function newellW(V, idx) {
  let x = 0, y = 0, z = 0;
  for (let k = 0; k < idx.length; k++) {
    const p = idx[k] * 3, q = idx[(k + 1) % idx.length] * 3;
    x += (V[p + 1] - V[q + 1]) * (V[p + 2] + V[q + 2]); y += (V[p + 2] - V[q + 2]) * (V[p] + V[q]); z += (V[p] - V[q]) * (V[p + 1] + V[q + 1]);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
// Quader (Grundriss: 4 Punkte gegen den Uhrzeigersinn, lokale Meter) an ein fertiges Netz anhängen
export function addBoxes(m, toW, boxes) {
  const V = Array.from(m.V);
  const add = (x, y, z) => { const [X, Y] = toW(x, y); V.push(X, Y, z / 1000); return V.length / 3 - 1; };
  for (const { ring, z0, z1, low } of boxes) {
    const b = ring.map(([x, y]) => add(x, y, z0)), t = ring.map(([x, y]) => add(x, y, z1));
    const walls = [0, 1, 2, 3].map((i) => [b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]]);
    for (const w of walls) m.F.push({ i: w, n: newellW(V, w), kind: 0 });
    m.F.push({ i: t, n: [0, 0, 1], kind: 2, low }); // low: Bahnsteig (liegt unter dem Zug, nie halbdurchsichtig darüber)
  }
  m.V = new Float64Array(V);
}
export function canopyBoxes(rec) {
  if (rec[6] !== 2 || rec[2] === 5) return null;
  // alle schwebenden flachen Dächer: dünne Platte statt Kasten (auch die großen, verzweigten wie in Stuttgart)
  if (rec[2] === 0 && rec[1] > 0.5) rec[1] = Math.max(rec[1], rec[0] - 0.6);
  const g = axisOf(rec[7]);
  const wide = g.W > 16; // breite Dächer über mehreren Gleisen (Berlin Südkreuz): mehrere Stützenreihen, kein Bahnsteig
  if (g.W < 3 || g.A / (g.L * g.W) < 0.7 || g.L / g.W < (wide ? 1.4 : 3) || g.W > 90) return [];
  const top = Math.max(4.2, Math.min(rec[0], 8));
  rec[0] = top; rec[1] = top - 0.6; rec[2] = 0; // dünne Platte
  const boxes = [], rect = (u0, u1, v0, v1, z0, z1, low) => boxes.push({ ring: [g.at(u0, v0), g.at(u1, v0), g.at(u1, v1), g.at(u0, v1)], z0, z1, low });
  // Stützen in der Mitte (breite Dächer: zwei Reihen), alle ~16 m
  const nr = wide ? Math.max(2, Math.round(g.W / 12)) : 0;
  const rows = wide ? Array.from({ length: nr }, (_, j) => -g.W / 2 + (g.W * (j + 0.5)) / nr) : g.W > 11 ? [-g.W * 0.22, g.W * 0.22] : [0];
  const k = Math.max(1, Math.round(g.L / 16));
  for (let i = 0; i <= k; i++) {
    const u = -g.L / 2 + 2 + ((g.L - 4) * i) / k;
    for (const v of rows) rect(u - 0.22, u + 0.22, v - 0.22, v + 0.22, 0.76, rec[1]);
  }
  if (wide) return boxes;
  // Bahnsteig: etwas schmaler als das Dach, an beiden Enden ein Stück länger
  const pw = Math.min(g.W * 0.82, g.W - 1), ext = Math.min(45, g.L * 0.25);
  rect(-g.L / 2 - ext, g.L / 2 + ext, -pw / 2, pw / 2, 0, 0.76, true);
  return boxes;
}
// Fassaden: Geschosslinien (alle ~4,2 m) und Fensterachsen (alle ~4 m) auf den Wänden der Bahnhofsgebäude
export function addFacade(m, toW) {
  if (m.st !== 1) return;
  const V = Array.from(m.V), mh = m.mh * 1000;
  const add = (x, y, z) => { const [X, Y] = toW(x, y); V.push(X, Y, z / 1000); return V.length / 3 - 1; };
  for (const f of m.F) {
    if (f.kind !== 0 || !f.len || f.len < 5 || f.wh < 5) continue;
    const ze = mh + f.wh, [ax, ay] = f.a, [bx, by] = f.b, P = (t, z) => add(ax + (bx - ax) * t, ay + (by - ay) * t, z);
    f.lines = [];
    for (let z = mh + 4.2; z < ze - 1.2; z += 4.2) f.lines.push([P(0, z), P(1, z)]);
    const n = Math.round(f.len / 4);
    if (n >= 2) for (let i = 1; i < n; i++) f.lines.push([P(i / n, mh + 1.2), P(i / n, ze - 0.8)]);
  }
  m.V = new Float64Array(V);
}
// Höhen korrigieren: Bahnhofsgebäude, die in OSM ohne (oder mit unplausibler) Höhe erfasst sind,
// bekommen eine realistische Höhe; dazu gezielte Werte je Bahnhof (boost: Kreis in lokalen Metern + Höhe)
export function fixHeight(rec, opts) {
  const boost = opts.boost;
  rec.rise = opts.rise;
  const o = rec[7], n = o.length / 2;
  let cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { cx += o[2 * i]; cy += o[2 * i + 1]; }
  cx /= n; cy /= n;
  let boosted = false;
  for (const bo of boost || []) {
    if (Math.hypot(cx - bo.c[0], cy - bo.c[1]) < bo.r && rec[2] !== 5) {
      rec[0] = Math.max(rec[0], bo.h);
      if (bo.roof) { rec[2] = bo.roof; rec[3] = bo.rh ?? -1; }
      boosted = true;
      break;
    }
  }
  // gezielte Umbauten je Bahnhof (shape: Kreis in lokalen Metern): rect ersetzt den Umriss durch sein Rechteck,
  // dazu Höhe, Mindesthöhe, Dachform, Bogenhöhe (rise) und Art (st: 1 Gebäude, 2 Bahnsteigdach)
  for (const sh of opts.shape || []) {
    if (boosted || Math.hypot(cx - sh.c[0], cy - sh.c[1]) >= sh.r) continue;
    if (sh.rect) { const g = axisOf(o); rec[7] = [g.at(-g.L / 2, -g.W / 2), g.at(g.L / 2, -g.W / 2), g.at(g.L / 2, g.W / 2), g.at(-g.L / 2, g.W / 2)].flat(); rec[8] = []; }
    if (sh.h != null) rec[0] = sh.h;
    if (sh.mh != null) rec[1] = sh.mh;
    if (sh.roof != null) { rec[2] = sh.roof; rec[3] = sh.rh ?? -1; }
    if (sh.st != null) rec[6] = sh.st;
    if (sh.rise != null) rec.rise = sh.rise;
    boosted = true;
  }
  // kleine Bauten ohne Höhe in OSM (Treppenhäuser, Aufzüge, Kioske auf den Bahnsteigen) stehen sonst mit der
  // Standardhöhe von 13 m als hohe Scheiben im Gleisfeld
  if (!boosted && !opts.keep && rec[0] === 13 && rec[1] === 0 && Math.abs(signedArea(o)) < 90) rec[0] = 3.5;
  if (!boosted && !opts.keep && rec[6] === 1 && rec[2] === 0 && rec[0] < 18 && Math.abs(signedArea(o)) > 400) rec[0] = 20;
  // Markante Bahnhofsdächer: in OSM sind viele Hallen flach erfasst. Lange, große Bahnhofsbauten bekommen
  // ein Tonnendach (Bahnsteighalle), kleine schlichte Empfangsgebäude ein Walmdach.
  // je Bahnhof nach dem echten Vorbild: halls = Bogenhallen erlaubt, hips = Walmdächer, lanterns = Oberlichter
  if (rec[6] > 0 && rec[2] === 0 && opts.lanterns) rec.lantern = true;
  if (rec[6] > 0 && rec[2] === 0 && (opts.halls !== false || opts.hips !== false)) {
    const s = simplifyRing(o, 0.8), a = principalAxis(s);
    const ux = Math.cos(a), uy = Math.sin(a);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < s.length; i += 2) {
      const u = s[i] * ux + s[i + 1] * uy, v = -s[i] * uy + s[i + 1] * ux;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const L = u1 - u0, Wd = v1 - v0, area = Math.abs(signedArea(s)), rect = area / Math.max(1, L * Wd);
    if (opts.halls !== false && area > 1500 && L / Wd > 1.5 && rect > 0.78 && Wd > 14) {
      rec[2] = 5;
      rec[3] = Math.min(Wd * 0.2, 15);
      rec[0] = Math.max(rec[0], rec[1] + 6) + rec[3];
    } else if (opts.hips !== false && rec[6] === 1 && area > 250 && s.length / 2 <= 8 && rect > 0.82 && Wd < 40) {
      rec[2] = 2;
      rec[3] = Math.min(5, Wd * 0.28);
      rec[0] += rec[3];
    }
  }
}

// Zuerst nur der Kern um den Bahnhof (sofort sichtbar), der Rest der Stadt wird danach in kleinen Portionen im
// Leerlauf nachgebaut (onGrow meldet jede Portion), damit Ein- und Ausfahrten nicht stocken.
const CORE_M = 650;
export async function loadCity(key, w, kx, opts = {}, onGrow) {
  const r = await fetch(`data/city/${file(key)}.json`);
  if (!r.ok) return null;
  const d = await r.json();
  const toW = (x, y) => [w[0] + (x / 1000) * kx, w[1] + y / 1000];
  // Abstand zum nächsten Gleis meiner Fahrten: Häuser entlang der Ein- und Ausfahrt werden mit dem Kern gebaut
  const S = opts.track || [], [CM, CX] = opts.corr || [0, 0], [OX, OY] = opts.origin || [0, 0];
  const trackD = (px, py) => {
    let best = Infinity;
    for (let i = 0; i < S.length; i += 4) {
      const ax = S[i], ay = S[i + 1], dx = S[i + 2] - ax, dy = S[i + 3] - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      best = Math.min(best, (ax + dx * t - px) ** 2 + (ay + dy * t - py) ** 2);
    }
    return Math.sqrt(best);
  };
  // ergänzte Bauteile je Bahnhof (add: Umriss in lokalen Metern), z. B. ein durchgehendes Bahnsteigdach
  const extra = (opts.add || []).map((a) => [a.h, a.mh ?? 0, a.roof ?? 0, -1, -1, 0, a.st ?? 2, a.ring, []]);
  const recs = d.b.concat(extra).filter((rec) => rec[0] > 2 && rec[7].length >= 6).map((rec) => {
    const gd = Math.hypot(rec[7][0] - OX, rec[7][1] - OY);
    const td = gd < CX ? trackD(rec[7][0], rec[7][1]) : Infinity;
    return [gd, rec, td, td < CM + 30 ? 0 : gd];
  }).sort((a, b) => a[3] - b[3]);
  const buildings = [];
  let i = 0;
  const buildOne = () => {
    const [gd, rec, td] = recs[i++];
    fixHeight(rec, opts);
    // Bahnhofsdetails nur rund um den Bahnhof (Dächer auf Stützen, Bahnsteige, Fassaden; Hallen bleiben, wie sie sind)
    const cb = gd < 700 ? canopyBoxes(rec) : null;
    try {
      const m = buildMesh(rec, toW);
      if (cb) addBoxes(m, toW, cb); else if (gd < 500 && rec[6] === 1 && rec[2] !== 5) addFacade(m, toW);
      m.gd = gd; m.td = td - m.rad * 1000; buildings.push(m); } catch { /* kaputte Geometrie überspringen */ }
  };
  // Kern in kurzen Portionen (laufende Kamerafahrten stocken nicht)
  let t0 = performance.now();
  while (i < recs.length && recs[i][3] < CORE_M) {
    if (opts.alive && !opts.alive()) return null; // während des Ladens schon wieder freigegeben
    buildOne();
    if (performance.now() - t0 > 6) { await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }
  }
  const lines = (arr, off = 0) =>
    arr.map((l) => {
      const m = (l.length - off) / 2, g = new Float64Array(m * 2);
      let gd = Infinity; // kleinster Abstand zum Bahnhof (Meter), damit weit entfernte Linien übersprungen werden können
      for (let i = 0; i < m; i++) {
        const x = l[off + 2 * i], y = l[off + 2 * i + 1], [X, Y] = toW(x, y);
        g[2 * i] = X; g[2 * i + 1] = Y;
        gd = Math.min(gd, Math.hypot(x - OX, y - OY));
      }
      return { g, cls: off ? l[0] : 0, gd };
    });
  const areas = (d.wa || []).map(([o, hs]) => {
    const conv = (ring) => { const m = ring.length / 2, g = new Float64Array(m * 2); for (let i = 0; i < m; i++) { const [X, Y] = toW(ring[2 * i], ring[2 * i + 1]); g[2 * i] = X; g[2 * i + 1] = Y; } return g; };
    return [conv(o), ...hs.map(conv)];
  });
  const city = { axis: d.axis, r: d.r, buildings, dead: false, road: lines(d.road, 1), rail: lines(d.rail), water: lines(d.water), wa: areas, toW, complete: i >= recs.length };
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 16));
  const more = () => {
    if (city.dead) return; // Stadt wurde freigegeben (anderer Bahnhof gewählt): nicht weiterbauen
    const s = performance.now();
    while (i < recs.length && performance.now() - s < 2.5) buildOne();
    onGrow && onGrow();
    if (i < recs.length) idle(more, { timeout: 120 }); else city.complete = true;
  };
  if (i < recs.length) idle(more, { timeout: 250 });
  return city;
}

// Der Bahnhof selbst: alle als Bahnhof gekennzeichneten Gebäude in der Nähe; dazu Mitte, Achsen und Ausdehnung
export function stationCluster(city, spot) {
  if (spot) {
    // fest eingestellt: alle (oder alle als Bahnhof markierten) Gebäude in einem Kreis
    const inR = spot.rect
      ? (b) => b.lc[0] > spot.rect[0] && b.lc[0] < spot.rect[2] && b.lc[1] > spot.rect[1] && b.lc[1] < spot.rect[3]
      : (b) => Math.hypot(b.lc[0] - spot.c[0], b.lc[1] - spot.c[1]) < spot.r;
    for (const b of city.buildings) b.station = inR(b) && (spot.all || b.st > 0);
    if (!city.buildings.some((b) => b.station)) for (const b of city.buildings) b.station = Math.hypot(b.lc[0] - spot.c[0], b.lc[1] - spot.c[1]) < spot.r * 0.5;
    return city.buildings.filter((b) => b.station);
  }
  const dist = (b) => Math.hypot(b.lc[0], b.lc[1]);
  // Keim: das als Bahnhof gekennzeichnete Gebäude, das dem Stationspunkt am nächsten liegt
  // (nicht alle "Gare"-Gebäude der Stadt, sonst zählt z. B. Lille Flandres mit)
  const cand = city.buildings.filter((b) => b.st === 1 && dist(b) < 400).sort((a, b) => dist(a) - dist(b));
  let seed = cand[0];
  if (!seed) seed = city.buildings.filter((b) => b.st === 2 && dist(b) < 300).sort((a, b) => dist(a) - dist(b))[0];
  if (!seed) seed = city.buildings.slice().sort((a, b) => dist(a) - dist(b))[0];
  for (const b of city.buildings) b.station = false;
  if (!seed) return [];
  const near = (b, r) => Math.hypot(b.lc[0] - seed.lc[0], b.lc[1] - seed.lc[1]) < r + seed.rad * 1000;
  for (const b of city.buildings) {
    if (b === seed || (b.st === 1 && near(b, 140)) || (b.st === 2 && near(b, 220))) b.station = true;
  }
  return city.buildings.filter((b) => b.station);
}
