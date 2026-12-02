"""Staatsgrenzen (admin_level=2, ohne Seegrenzen) und Küstenlinie aus den OSM-Extrakten des Projekts.
Ausgabe: redesign-v4/data/borders.json  -> [[lon, lat, lon, lat, ...], ...] vereinfacht."""
import json, sys, time
import osmium
from shapely.geometry import LineString, MultiLineString
from shapely.ops import linemerge

ROOT = sys.argv[1]
PBFS = ["germany", "austria", "belgium", "nord-pas-de-calais"]
ways = {}  # id -> node ids
for name in PBFS:
    t = time.time()
    path = f"{ROOT}/data/pbf/{name}.osm.pbf"
    fp = osmium.FileProcessor(path, osmium.osm.WAY).with_filter(osmium.filter.TagFilter(("admin_level", "2"), ("natural", "coastline")))
    n = 0
    for w in fp:
        tg = w.tags
        if tg.get("natural") == "coastline" or (tg.get("boundary") == "administrative" and tg.get("maritime") != "yes"):
            if w.id not in ways:
                ways[w.id] = [nd.ref for nd in w.nodes]; n += 1
    print(name, "Wege", n, f"{time.time() - t:.0f}s", flush=True)

need = set(i for nds in ways.values() for i in nds)
print("Knoten gesucht", len(need), flush=True)
loc = {}
for name in PBFS:
    t = time.time()
    path = f"{ROOT}/data/pbf/{name}.osm.pbf"
    fp = osmium.FileProcessor(path, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(need))
    for nd in fp:
        loc[nd.id] = (nd.location.lon, nd.location.lat)
    print(name, "Knoten", len(loc), f"{time.time() - t:.0f}s", flush=True)

lines = []
for nds in ways.values():
    pts = [loc[i] for i in nds if i in loc]
    if len(pts) >= 2: lines.append(LineString(pts))
merged = linemerge(MultiLineString(lines))
geoms = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
out = []
for g in geoms:
    s = g.simplify(0.004)  # etwa 300 m
    if s.length < 0.03: continue  # winzige Inselchen weg
    out.append([round(v, 4) for p in s.coords for v in p])
json.dump(out, open(f"{ROOT}/redesign-v4/data/borders.json", "w"), separators=(",", ":"))
print("Linien", len(out), "Punkte", sum(len(o) for o in out) // 2)
