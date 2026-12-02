// Bordbistro V4: zwei Tabs, "Karte" (Punktraster-Karte mit 3D-Bahnhöfen) und "Zahlen" (interaktive Statistiken).
import { loadData } from "./data.js";
import { createMap } from "./map.js";
import { createStats } from "./stats.js";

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
const stats = createStats(data, viewStats, {
  onStation: (key) => { go("karte"); if (key) setTimeout(() => map.enterStation(key), 350); },
  onTrip: (i) => { go("karte"); setTimeout(() => map.playTrip(i), 350); },
});

function go(tab, push = true) {
  const isMap = tab !== "zahlen";
  viewMap.hidden = !isMap;
  viewStats.hidden = isMap;
  document.body.dataset.tab = isMap ? "karte" : "zahlen";
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === (isMap ? "karte" : "zahlen")));
  if (isMap) { map.show(); } else { map.hide(); stats.show(); viewStats.scrollTop = 0; }
  if (push) history.replaceState(null, "", isMap ? "#karte" : "#zahlen");
}
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => go(b.dataset.tab)));
// Logo: immer zurück zur Kartenübersicht
document.querySelector(".brand").addEventListener("click", (e) => { e.preventDefault(); go("karte"); map.home(); });
go(location.hash === "#zahlen" ? "zahlen" : "karte", false);
addEventListener("hashchange", () => go(location.hash === "#zahlen" ? "zahlen" : "karte", false));
document.body.classList.add("ready");
