// Bordbistro V4, zweite Seite (karte.html): die Karte (Punktraster-Karte mit 3D-Bahnhöfen).
import { loadData } from "./data.js";
import { createMap } from "./map.js";
import { cursorPixels, scramble, grain } from "./cursor.js";

const data = await loadData();
const viewMap = document.getElementById("view-map");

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

// Pixel um die Maus (überall) und Pixel-Zerfall auf dem Logo
cursorPixels();
grain(); // feines Pixelrauschen auf der ganzen Seite
const brand = document.querySelector(".brand");
brand.addEventListener("pointerenter", () => scramble(brand));
setTimeout(() => scramble(brand, 900), 300);
document.querySelectorAll(".tabs button, .tabs a").forEach((b) => b.addEventListener("pointerenter", () => scramble(b, 360)));
map.show();
document.body.classList.add("ready");
