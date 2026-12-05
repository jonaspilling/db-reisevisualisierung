"""Schneidet die Umgebung ENTLANG meiner Strecken aus den OSM-Dateien in data/pbf aus (für den Zugfahrt-Prototyp).

Aufruf:  py -I redesign-v4/tools/extract_route.py germany   (oder belgium, austria, nord-pas-de-calais)
Ergebnis: redesign-v4/data/route/<tx>_<ty>.json, Kacheln von 0,05° x 0,035° (rund 3,5 x 3,9 km)
  o   Ursprung der Kachel [lon, lat]; alle Koordinaten danach in ganzen Metern relativ dazu (x = Osten, y = Norden)
  b   Gebäude im Format der Stadtdaten: [Höhe, Mindesthöhe, Dachform, Dachhöhe, Firstrichtung, quer, Bahnhof, Ring]
  f   Wald (Ringe), w Wasserflächen (Ringe), wl Flüsse (Linien), r Straßen [Klasse, ...], rl Gleise
Gebäude: bis 260 m neben den Gleisen und bis 800 m um jeden Bahnhof; Wald und Wasser bis rund 1,5 km.
Vorhandene Kacheln einer anderen Region werden ergänzt (Grenzkacheln).
"""
import importlib.util
import json
import math
import os
import sys
import tempfile
import time

import osmium

HERE = os.path.dirname(os.path.abspath(__file__))
V4 = os.path.dirname(HERE)
ROOT = os.path.dirname(V4)
spec = importlib.util.spec_from_file_location("xc", os.path.join(ROOT, "redesign-v3", "tools", "extract_city.py"))
xc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(xc)
describe = xc.describe

TX, TY = 0.05, 0.035
BUILD_M, STATION_M, WIDE_M = 260, 800, 1500
ROADS = {"motorway": 4, "trunk": 4, "primary": 3, "secondary": 3, "tertiary": 2, "residential": 1, "unclassified": 1}
OUT = os.path.join(V4, "data", "route")


def simplify(pts, tol):
    """Douglas-Peucker für flache Listen [x0, y0, x1, y1, ...]."""
    n = len(pts) // 2
    if n <= 3:
        return pts
    keep = [False] * n
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay, bx, by = pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1]
        L = math.hypot(bx - ax, by - ay) or 1e-9
        best, bd = -1, tol
        for i in range(a + 1, b):
            d = abs((bx - ax) * (ay - pts[2 * i + 1]) - (ax - pts[2 * i]) * (by - ay)) / L
            if d > bd:
                bd, best = d, i
        if best >= 0:
            keep[best] = True
            stack += [(a, best), (best, b)]
    return [v for i in range(n) if keep[i] for v in (pts[2 * i], pts[2 * i + 1])]


def main(region):
    routes = json.load(open(os.path.join(V4, "data", "routes.geojson"), encoding="utf-8"))
    stations = json.load(open(os.path.join(V4, "data", "stations.json"), encoding="utf-8"))
    # Korridor als Gitter (rund 110 m): Zelle -> 1 (Gebäude) bzw. 2 (nur Wald/Wasser)
    G = 0.001
    cells = {}

    def mark(lon, lat, r, level):
        kx = 111320 * math.cos(math.radians(lat))
        ry, rx = r / 111320, r / kx
        for iy in range(int((lat - ry) / G), int((lat + ry) / G) + 1):
            for ix in range(int((lon - rx) / G), int((lon + rx) / G) + 1):
                dx, dy = (ix * G + G / 2 - lon) * kx, (iy * G + G / 2 - lat) * 111320
                if dx * dx + dy * dy <= (r + 80) ** 2:
                    k = (ix, iy)
                    if cells.get(k, 9) > level:
                        cells[k] = level

    t0 = time.time()
    for f in routes["features"]:
        g = f["geometry"]
        lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        for line in lines:
            for i in range(1, len(line)):
                (x0, y0), (x1, y1) = line[i - 1][:2], line[i][:2]
                d = math.hypot((x1 - x0) * 71000, (y1 - y0) * 111320)
                steps = max(1, int(d / 90))
                for s in range(steps + 1):
                    lon, lat = x0 + (x1 - x0) * s / steps, y0 + (y1 - y0) * s / steps
                    mark(lon, lat, BUILD_M, 1)
                    if s % 6 == 0:
                        mark(lon, lat, WIDE_M, 2)
    for s in stations:
        mark(s["coords"][0], s["coords"][1], STATION_M, 1)
    print(f"Korridor: {len(cells):,} Zellen, {time.time() - t0:.0f} s", flush=True)

    def cell(lon, lat):
        return cells.get((int(lon / G), int(lat / G)), 0)

    tiles = {}

    def tile(lon, lat):
        k = (math.floor(lon / TX), math.floor(lat / TY))
        t = tiles.get(k)
        if t is None:
            lon0, lat0 = k[0] * TX, k[1] * TY
            t = tiles[k] = {"o": [round(lon0, 4), round(lat0, 4)], "kx": 111320 * math.cos(math.radians(lat0 + TY / 2)),
                            "b": [], "f": [], "w": [], "wl": [], "r": [], "rl": []}
        return t

    path = os.path.join(ROOT, "data", "pbf", region + ".osm.pbf")
    idx = os.path.join(tempfile.gettempdir(), f"bb_route_nodes_{region}.idx")
    fp = (osmium.FileProcessor(path, osmium.osm.NODE | osmium.osm.WAY)
          .with_locations(osmium.index.create_map("sparse_file_array," + idx))
          .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
          .with_filter(osmium.filter.KeyFilter("building", "building:part", "landuse", "natural", "waterway", "highway", "railway")))
    n = kept = 0
    for w in fp:
        n += 1
        if n % 2_000_000 == 0:
            print(f"  {n:,} Wege, {kept:,} behalten, {time.time() - t0:.0f} s", flush=True)
        t = w.tags
        nodes = w.nodes
        if len(nodes) < 2:
            continue
        try:
            l = nodes[len(nodes) // 2].location
            if not l.valid():
                continue
            mlon, mlat = l.lon, l.lat
        except osmium.InvalidLocationError:
            continue
        is_b = "building" in t or "building:part" in t
        closed = nodes[0].ref == nodes[-1].ref
        lu = t.get("landuse")
        nat = t.get("natural")
        kind = None
        if is_b:
            if closed and cell(mlon, mlat) == 1 and "building:part" not in t:
                kind = "b"
        elif closed and (lu == "forest" or nat == "wood"):
            kind = "f"
        elif closed and (nat == "water" or t.get("waterway") == "riverbank"):
            kind = "w"
        elif t.get("waterway") in ("river", "canal"):
            kind = "wl"
        elif t.get("highway") in ROADS and not closed:
            kind = "r"
        elif t.get("railway") == "rail" and t.get("service") in (None, "crossover", "siding"):  # Bahnhofsgleise und Weichenverbindungen (fürs Nachrouten)
            kind = "rl"
        if kind is None:
            continue
        if kind != "b":
            # Linien und große Flächen: behalten, wenn ein Teil im (weiten) Korridor liegt
            try:
                hit = any(cell(nd.location.lon, nd.location.lat) for nd in (nodes[i] for i in range(0, len(nodes), max(1, len(nodes) // 12))))
            except osmium.InvalidLocationError:
                continue
            if not hit:
                continue
            if kind in ("r", "rl") and not any(cell(nd.location.lon, nd.location.lat) == 1 for nd in (nodes[i] for i in range(0, len(nodes), max(1, len(nodes) // 12)))):
                if kind == "rl" or ROADS[t.get("highway")] < 3:
                    continue
        tl = tile(mlon, mlat)
        lon0, lat0, kx = tl["o"][0], tl["o"][1], tl["kx"]
        try:
            pts = []
            for nd in nodes:
                loc = nd.location
                pts.append(round((loc.lon - lon0) * kx, 1))
                pts.append(round((loc.lat - lat0) * 111320, 1))
        except osmium.InvalidLocationError:
            continue
        kept += 1
        if kind == "b":
            ring = pts[:-2]
            if len(ring) < 6:
                continue
            tl["b"].append(describe(t) + [[round(v) for v in ring]])
        elif kind in ("f", "w"):
            ring = simplify(pts[:-2], 12)
            if len(ring) >= 6:
                tl[kind].append([round(v) for v in ring])
        elif kind == "r":
            tl["r"].append([ROADS[t.get("highway")]] + [round(v) for v in simplify(pts, 4)])
        else:
            tl[kind].append([round(v) for v in simplify(pts, 4)])
    print(f"Wege gelesen: {n:,}, behalten {kept:,} in {time.time() - t0:.0f} s", flush=True)
    try:
        os.remove(idx)
    except OSError:
        pass

    os.makedirs(OUT, exist_ok=True)
    size = 0
    for (ix, iy), t in tiles.items():
        name = os.path.join(OUT, f"{ix}_{iy}.json")
        t.pop("kx")
        if os.path.exists(name):  # Grenzkachel: mit der anderen Region zusammenführen
            old = json.load(open(name, encoding="utf-8"))
            for k in ("b", "f", "w", "wl", "r", "rl"):
                old[k] = old.get(k, []) + t[k]
            t = old
        with open(name, "w", encoding="utf-8") as f:
            json.dump(t, f, separators=(",", ":"))
        size += os.path.getsize(name)
    print(f"{len(tiles)} Kacheln, {size / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
