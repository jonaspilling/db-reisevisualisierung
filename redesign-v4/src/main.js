// Bordbistro V4: zwei Tabs, "Karte" (Punktraster-Karte mit 3D-Bahnhöfen) und "Zahlen" (interaktive Statistiken).
import { loadData } from "./data.js";
import { createMap } from "./map.js";
import { createStats } from "./stats.js";
import { cursorPixels, scramble, grain } from "./cursor.js";

const data = await loadData();
const viewMap = document.getElementById("view-map");
const viewStats = document.getElementById("view-stats");

const map = createMap(data, {
  root: viewMap,
  canvas: document.getElementById("map"),
  caption: document.getElementById("ycap"),
  track: document.getElementById("ytrack"),
  card: document.getElementById("card"),
  tip: document.getElementById("tip"),
  fact: document.getElementById("fact"),
  overlay: document.getElementById("map-top"),
  head: document.getElementById("sthead"),
  wipe: document.getElementById("wipe"),
  headKm: document.getElementById("hkm"),
});
if (import.meta.env.DEV) window.__v4 = map; // nur im Live-Server: für Messungen
const stats = createStats(data, viewStats, {
  onStation: (key) => { go("karte"); if (key) setTimeout(() => map.enterStation(key), 350); },
  onTrip: (i) => { go("karte"); setTimeout(() => map.playTrip(i), 350); },
});

function go(tab, push = true) {
  const isMap = tab !== "stats";
  viewMap.hidden = !isMap;
  viewStats.hidden = isMap;
  document.body.dataset.tab = isMap ? "karte" : "stats";
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === (isMap ? "karte" : "stats")));
  if (isMap) { stats.hide(); map.show(); } else { map.hide(); stats.show(); }
  if (push) history.replaceState(null, "", isMap ? "#karte" : "#stats");
}
// "Karte" setzt immer auf die normale Kartenübersicht zurück
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { go(b.dataset.tab); if (b.dataset.tab === "karte") map.home(); }));
// Logo: immer zurück zur Kartenübersicht
document.querySelector(".brand").addEventListener("click", (e) => { e.preventDefault(); go("karte"); map.home(); });
// Pixel um die Maus (überall) und Pixel-Zerfall auf dem Logo
cursorPixels();
grain(); // feines Pixelrauschen auf der ganzen Seite
const brand = document.querySelector(".brand");
brand.addEventListener("pointerenter", () => scramble(brand));
setTimeout(() => scramble(brand, 900), 300);
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("pointerenter", () => scramble(b, 360)));
go(/^#(stats|zahlen)$/.test(location.hash) ? "stats" : "karte", false);
addEventListener("hashchange", () => go(/^#(stats|zahlen)$/.test(location.hash) ? "stats" : "karte", false));
document.body.classList.add("ready");
