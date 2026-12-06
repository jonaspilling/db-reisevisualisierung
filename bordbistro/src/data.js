// Lädt nur deine Daten (data/routes.geojson, data/stations.json) und rechnet alles Weitere daraus.
const R = 6371, LAT0 = (50 * Math.PI) / 180;
export const COS0 = Math.cos(LAT0);
export const proj = ([lon, lat]) => [((R * lon * Math.PI) / 180) * COS0, (R * lat * Math.PI) / 180];
export const nice = (s) => s.replace(/([a-zäöü])\(/gi, "$1 (").replace(/\)([A-Za-zÄÖÜ])/g, ") $1");
export const nf = (n, d = 0) => Number(n).toLocaleString("de-DE", { maximumFractionDigits: d, minimumFractionDigits: d });
export const hm = (min) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, "0")} min`;
export const EARTH_KM = 40075, MOON_KM = 384400, WALK_KMH = 5;

function stamp(datum, zeit) {
  const [d, m, y] = datum.split(".").map(Number);
  const [hh, mm] = (zeit || "00:00").split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm).getTime();
}
function flatten(g) {
  if (g.type === "LineString") return g.coordinates;
  const out = [];
  for (const part of g.coordinates)
    for (const pt of part) {
      const last = out[out.length - 1];
      if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
    }
  return out;
}
function measure(t) {
  t.cum = [0];
  for (let i = 1; i < t.pts.length; i++) t.cum.push(t.cum[i - 1] + Math.hypot(t.pts[i][0] - t.pts[i - 1][0], t.pts[i][1] - t.pts[i - 1][1]));
  t.len = t.cum[t.cum.length - 1];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of t.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  t.bbox = [x0, y0, x1, y1];
}

// Lille: die Strecke in den Daten endet vor Lille Flandres; das letzte Stück führt zur Einfahrt Lille Europe
const LILLE_IN = [[400, -240], [300, -60], [215, 150], [150, 290], [105, 360], [60, 420]];
function lilleFix(t, s) {
  const toW = ([x, y]) => [s.w[0] + (x / 1000) * s.kx, s.w[1] + y / 1000];
  const anchor = toW(LILLE_IN[0]);
  const near = (pts) => { let bi = 0, bd = Infinity; pts.forEach((p, i) => { const d = (p[0] - anchor[0]) ** 2 + (p[1] - anchor[1]) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
  if (t.p.ziel === s.key) { const k = near(t.pts); t.pts = [...t.pts.slice(0, k + 1), ...LILLE_IN.slice(1).map(toW)]; }
  if (t.p.start === s.key) { const k = near(t.pts); t.pts = [...LILLE_IN.slice(1).reverse().map(toW), ...t.pts.slice(k)]; }
}

export async function loadData() {
  const [routes, raw] = await Promise.all([
    fetch("data/routes.geojson").then((r) => r.json()),
    fetch("data/stations.json").then((r) => r.json()),
  ]);
  const stations = new Map(raw.map((s) => [s.name, {
    key: s.name, name: nice(s.name), w: proj(s.coords), visits: s.visits,
    kx: COS0 / Math.cos((s.coords[1] * Math.PI) / 180), terminal: false, city: null,
  }]));
  const trips = routes.features.map((f) => {
    const p = f.properties;
    const t0 = stamp(p.datum, p.abfahrt);
    let t1 = stamp(p.datum, p.ankunft);
    if (t1 < t0) t1 += 86400000;
    return { p, pts: flatten(f.geometry).map(proj), km: p.distanz_km, t0, t1, minutes: Math.round((t1 - t0) / 60000) };
  }).sort((a, b) => a.t0 - b.t0);
  const lille = stations.get("Lille Europe");
  trips.forEach((t, i) => {
    if (lille && (t.p.ziel === lille.key || t.p.start === lille.key)) lilleFix(t, lille);
    measure(t);
    t.g = Float64Array.from(t.pts.flat());
    t.no = i;
    t.from = stations.get(t.p.start);
    t.to = stations.get(t.p.ziel);
    t.from.terminal = t.to.terminal = true;
  });
  // Lille Europe liegt laut OSM rund 400 m nordöstlich des Stationspunkts in den Daten (der liegt bei Lille
  // Flandres). Für die Darstellung den Punkt verschieben; w0 bleibt der Bezug der Stadtdaten.
  if (lille) {
    lille.w0 = lille.w;
    lille.w = [lille.w[0] + (100 / 1000) * lille.kx, lille.w[1] + 0.35];
  }
  let acc = 0;
  for (const t of trips) { t.kmBefore = acc; acc += t.km; }
  const totalKm = acc;
  const totalMin = trips.reduce((a, t) => a + t.minutes, 0);
  return { trips, stations, totalKm, totalMin };
}
