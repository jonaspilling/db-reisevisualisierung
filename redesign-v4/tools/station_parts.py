"""Ergänzt die Kacheln der Zugfahrt (data/route) an jedem Halt um die Gebäudeteile aus OSM (building:part).

extract_route.py lässt Gebäudeteile weg; an den Bahnhöfen machen sie aber den Unterschied (Stuttgarter Bahnhofsturm,
Schalterhallen, Turmhäuser). Die Teile kommen über die Overpass-API, je Halt im Umkreis von R Metern. Wie beim
Stadtausschnitt (extract_city.py) ersetzen sie den Umriss, in dem sie liegen; was vom Umriss frei bleibt, bleibt
als eigenes Gebäude stehen.

Aufruf:  uv run --no-project --with shapely --with osmium python -I redesign-v4/tools/station_parts.py
             (danach ist jede geänderte Kachel mit "parts": 1 markiert;
         ein zweiter Lauf überspringt sie)
Datensatz eines Teils: wie die anderen Gebäude, dazu als 9. Wert eine 1 (Kennzeichen "Teil": Höhe ist echt)
"""
import importlib.util
import json
import math
import os
import time
import urllib.parse
import urllib.request

from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
V4 = os.path.dirname(HERE)
ROOT = os.path.dirname(V4)
spec = importlib.util.spec_from_file_location("xc", os.path.join(ROOT, "redesign-v4", "tools", "extract_city.py"))
xc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(xc)

TX, TY, R = 0.05, 0.035, 420
# hier sind die Hallen schon ohne Teile richtig (Bögen in Frankfurt, Köln, Lüttich; Aachen passt)
SKIP = {"Frankfurt(Main)Hbf", "Köln Hbf", "Aachen Hbf", "Liège-Guillemins"}
OUT = os.path.join(V4, "data", "route")


def overpass(lat, lon):
    q = f'[out:json][timeout:60];way(around:{R},{lat},{lon})["building:part"];out tags geom;'
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": q}).encode(),
                                 headers={"User-Agent": "zugfahrt-visualisierung/1.0", "Accept": "application/json"})
    for k in range(4):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.load(r)["elements"]
        except Exception as e:  # Overpass ist manchmal überlastet
            print("  Overpass:", e, "- neuer Versuch", flush=True)
            time.sleep(8 * (k + 1))
    raise RuntimeError("Overpass nicht erreichbar")


def main():
    fahrt = json.load(open(os.path.join(V4, "data", "fahrt.json"), encoding="utf-8"))
    stations = {s["name"]: s for s in json.load(open(os.path.join(V4, "data", "stations.json"), encoding="utf-8"))}
    tiles, dirty = {}, set()

    def tile(ix, iy):
        k = (ix, iy)
        if k not in tiles:
            p = os.path.join(OUT, f"{ix}_{iy}.json")
            tiles[k] = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None
        return tiles[k]

    seen = set()
    for stop in fahrt["stops"]:
        if stop["name"] in SKIP:
            continue
        lon, lat = stations[stop["name"]]["coords"]
        els = [e for e in overpass(lat, lon) if e["id"] not in seen and len(e.get("geometry", [])) >= 4]
        seen.update(e["id"] for e in els)
        # Teile nach Kachel (über ihren Mittelpunkt) und in deren Metern
        parts = {}
        for e in els:
            g = e["geometry"]
            if g[0] != g[-1]:
                continue
            clon = sum(p["lon"] for p in g[:-1]) / (len(g) - 1)
            clat = sum(p["lat"] for p in g[:-1]) / (len(g) - 1)
            k = (math.floor(clon / TX), math.floor(clat / TY))
            t = tile(*k)
            if t is None or t.get("parts"):
                continue
            lon0, lat0 = t["o"]
            kx = 111320 * math.cos(math.radians(lat0 + TY / 2))
            ring = [round(v) for p in g[:-1] for v in ((p["lon"] - lon0) * kx, (p["lat"] - lat0) * 111320)]
            parts.setdefault(k, []).append(xc.describe(e["tags"]) + [ring])
        n_out = 0
        for k, ps in parts.items():
            t = tiles[k]
            cs = [xc.centroid(p[7]) for p in ps]
            keep = []
            for rec in t["b"]:
                inner = [p for p, (cx, cy) in zip(ps, cs) if xc.inside(cx, cy, rec[7])]
                if not inner:
                    keep.append(rec)
                    continue
                n_out += 1
                for p in inner:
                    p[6] = max(p[6], rec[6])
                try:
                    outline = xc.to_poly(rec[7])
                    rest = outline.difference(unary_union([xc.to_poly(p[7]) for p in inner])).buffer(-0.5).buffer(0.5)
                    for g in ([rest] if rest.geom_type == "Polygon" else list(getattr(rest, "geoms", []))):
                        if g.geom_type == "Polygon" and g.area > max(150, 0.05 * outline.area):
                            o, _ = xc.from_poly(g)
                            keep.append(rec[:7] + [[round(v) for v in o]])
                except Exception as ex:
                    print("  Rest nicht berechnet:", ex)
            # nur Teile, die in einem Gebäudeumriss liegen (verwaiste Teile sind oft abgerissen oder unterirdisch,
            # z. B. mitten im Stuttgarter Gleisfeld)
            used = {id(p) for rec in t["b"] for p, (cx, cy) in zip(ps, cs) if xc.inside(cx, cy, rec[7])}
            t["b"] = keep + [p[:8] + [1] for p in ps if id(p) in used]
            dirty.add(k)
        print(f"{stop['name']:<28} {len(els):4d} Teile, {n_out} Umrisse ersetzt", flush=True)
        time.sleep(2)

    for k in dirty:
        t = tiles[k]
        t["parts"] = 1
        with open(os.path.join(OUT, f"{k[0]}_{k[1]}.json"), "w", encoding="utf-8") as f:
            json.dump(t, f, separators=(",", ":"))
    print(len(dirty), "Kacheln geschrieben")


if __name__ == "__main__":
    main()
