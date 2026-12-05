// Gemeinsames für die drei Konzept-Prototypen: Daten laden, abgeleitete Werte je Fahrt, Kopfleiste.
import { loadData, nf, hm, nice } from "./data.js";
import { storyFor } from "./stories.js";
export { nf, hm, nice, storyFor };

export const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
export const short = (s) => nice(s).replace(/ Hbf$/, "").replace(/^Frankfurt\(Main\)$/, "Frankfurt").replace("Frankfurt (Main)", "Frankfurt");
export const dateLabel = (t) => { const d = new Date(t.t0); return `${d.getDate()}. ${MONTHS[d.getMonth()]}`; };

export async function init(active) {
  const data = await loadData();
  data.trips.forEach((t) => {
    t.kmh = t.km / (t.minutes / 60);
    t.story = storyFor(t);
    t.label = `${short(t.from.name)} → ${short(t.to.name)}`;
    t.co2 = (164 - 26) * t.km / 1000; // kg gespart gegenüber dem Auto
  });
  data.totalCo2 = data.trips.reduce((a, t) => a + t.co2, 0);
  const links = [["konzepte.html", "Übersicht"], ["konzept-zahlen.html", "D · Zahl für Zahl"], ["konzept-blick.html", "E · Auf einen Blick"], ["konzept-umrechner.html", "F · Umrechner"], ["konzept-fahrt.html", "G · Zugfahrt"]];
  const nav = document.createElement("nav");
  nav.className = "k-nav";
  nav.innerHTML = `<a class="k-brand" href="index.html">← Bordbistro</a>` + links.map(([h, l], i) => `<a href="${h}"${i === active ? ' class="on"' : ""}>${l}</a>`).join("");
  document.body.prepend(nav);
  return data;
}

// Kennzahlen, die alle Konzepte brauchen
export function summary(data) {
  const { trips, stations } = data, km = data.totalKm, min = data.totalMin, months = {};
  trips.forEach((t) => { const m = new Date(t.t0).getMonth(); const o = (months[m] ??= { km: 0, min: 0, n: 0 }); o.km += t.km; o.min += t.minutes; o.n++; });
  return {
    km, min, hours: min / 60, n: trips.length, nSt: stations.size, kmh: km / (min / 60), months,
    byKm: [...trips].sort((a, b) => b.km - a.km), byKmh: [...trips].sort((a, b) => b.kmh - a.kmh),
    topSt: [...stations.values()].sort((a, b) => b.visits - a.visits),
    pendel: trips.filter((t) => t.story && t.story.tag === "Pendeln"),
    co2: { zug: (km * 26) / 1000, auto: (km * 164) / 1000, flug: (km * 290) / 1000 },
  };
}
// Balken-Zeilen als HTML: rows = [{ label, v, text, hl }]; die Balken wachsen, sobald ein Elternelement die Klasse "go" bekommt
export function barsHTML(rows, max) {
  max = max || Math.max(...rows.map((r) => r.v));
  return `<div class="bars">${rows.map((r) => `<div class="row${r.hl ? " hl" : ""}"><span class="lb">${r.label}</span><span class="track"><i class="fill" style="--w:${Math.max(0.6, (r.v / max) * 100)}%"></i></span><span class="vl mono">${r.text}</span></div>`).join("")}</div>`;
}
