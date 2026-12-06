// Schneidet für die Zugfahrt den Bahnhof aus den Stadtdaten der Karte (data/city) aus, wo die Kacheln der Strecke
// (data/route) zu grob sind: in Frankfurt sind die fünf Bogenhallen und das Empfangsgebäude dort nur ein flacher
// Umriss, in den Stadtdaten dagegen einzelne Gebäudeteile aus OSM.
// Aufruf: node redesign-v4/tools/station_city.mjs   → data/route/hbf_<Bahnhof>.json  { key, c, r, b }
// c, r: Kreis (lokale Meter um den Bahnhof), in dem die Fahrt die Gebäude der Kacheln durch diese ersetzt.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const V4 = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PICK = [{ key: "Frankfurt(Main)Hbf", c: [-20, 20], r: 300 }];
const file = (key) => key.replace(/[() ]/g, "_");
const mid = (o) => { let x = 0, y = 0; const n = o.length / 2; for (let i = 0; i < n; i++) { x += o[2 * i]; y += o[2 * i + 1]; } return [x / n, y / n]; };

for (const p of PICK) {
  const d = JSON.parse(fs.readFileSync(path.join(V4, "data/city", file(p.key) + ".json"), "utf8"));
  const b = d.b.filter((rec) => rec[7].length >= 6 && Math.hypot(mid(rec[7])[0] - p.c[0], mid(rec[7])[1] - p.c[1]) < p.r);
  const out = path.join(V4, "data/route", "hbf_" + file(p.key) + ".json");
  fs.writeFileSync(out, JSON.stringify({ key: p.key, c: p.c, r: p.r, b }));
  console.log(p.key, b.length, "Gebäude →", path.relative(V4, out), Math.round(fs.statSync(out).size / 1024), "kB");
}
