// Bordbistro V4, zweite Seite (karte.html): zwei Tabs, "Karte" (Punktraster-Karte mit 3D-Bahnhöfen) und "Stats" (interaktive Statistiken).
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

// Von der Statistik auf die Karte: Stelle merken, damit man mit "Zurück" (Knopf oder Browser) genau dort weitermacht
let statsScroll = 0, fromStats = false, tab = "karte";
function fromStatsGo(fn) {
  statsScroll = viewStats.scrollTop;
  fromStats = true;
  document.body.classList.add("from-stats");
  history.pushState(null, "", "#karte");
  fn();
}
const stats = createStats(data, viewStats, {
  onStation: (key) => fromStatsGo(() => { if (key) map.stationFromStats(key, () => go("karte", false)); else go("karte", false); }),
  onTrip: (i) => fromStatsGo(() => map.rideFromStats(i, () => go("karte", false))),
});

// Reiterwechsel mit weicher Überblendung (View Transitions), wo der Browser es kann
const swap = (fn) => (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches ? document.startViewTransition(fn) : fn());
function go(next, push = true) {
  const isMap = next !== "stats";
  if (tab === "stats") statsScroll = viewStats.scrollTop;
  tab = isMap ? "karte" : "stats";
  viewMap.hidden = !isMap;
  viewStats.hidden = isMap;
  document.body.dataset.tab = tab;
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  if (isMap) { stats.hide(); map.show(); }
  else {
    // zurück zur Statistik: an derselben Stelle weitermachen; die Karte wird beendet
    if (fromStats) { map.home(); viewStats.scrollTop = statsScroll; }
    fromStats = false;
    document.body.classList.remove("from-stats");
    map.hide(); stats.show();
    viewStats.scrollTop = statsScroll;
  }
  if (push) history.replaceState(null, "", isMap ? "#karte" : "#stats");
}
// "Karte" setzt immer auf die normale Kartenübersicht zurück
function plainMap() { fromStats = false; document.body.classList.remove("from-stats"); }
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
  if (b.classList.contains("on")) return;
  swap(() => {
    if (b.dataset.tab === "karte") plainMap();
    go(b.dataset.tab);
    if (b.dataset.tab === "karte") map.home();
  });
}));
// Knopf oben rechts: zurück zur Statistik, an dieselbe Stelle
document.getElementById("back-stats").addEventListener("click", () => { history.pushState(null, "", "#stats"); swap(() => go("stats", false)); });
// Pixel um die Maus (überall) und Pixel-Zerfall auf dem Logo
cursorPixels();
grain(); // feines Pixelrauschen auf der ganzen Seite
const brand = document.querySelector(".brand");
brand.addEventListener("pointerenter", () => scramble(brand));
setTimeout(() => scramble(brand, 900), 300);
document.querySelectorAll(".tabs button, .tabs a").forEach((b) => b.addEventListener("pointerenter", () => scramble(b, 360)));
go(/^#(stats|zahlen)$/.test(location.hash) ? "stats" : "karte", false);
// Browser-Zurück/Vor: zwischen Statistik und Karte wechseln
addEventListener("hashchange", () => swap(() => go(/^#(stats|zahlen)$/.test(location.hash) ? "stats" : "karte", false)));
document.body.classList.add("ready");
