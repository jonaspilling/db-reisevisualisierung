// Gemeinsames für die drei Konzept-Prototypen: Daten laden, abgeleitete Werte je Fahrt, Kopfleiste.
import { loadData, nf, hm, nice } from "./data.js";
import { storyFor } from "./stories.js";
export { nf, hm, nice, storyFor };

const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
export const short = (s) => nice(s).replace(/ Hbf$/, "").replace(/^Frankfurt\(Main\)$/, "Frankfurt").replace("Frankfurt (Main)", "Frankfurt");
export const dateLabel = (t) => { const d = new Date(t.t0); return `${d.getDate()}. ${MON[d.getMonth()]}`; };

export async function init(active) {
  const data = await loadData();
  data.trips.forEach((t) => {
    t.kmh = t.km / (t.minutes / 60);
    t.story = storyFor(t);
    t.label = `${short(t.from.name)} → ${short(t.to.name)}`;
    t.co2 = (164 - 26) * t.km / 1000; // kg gespart gegenüber dem Auto
  });
  data.totalCo2 = data.trips.reduce((a, t) => a + t.co2, 0);
  const links = [["konzepte.html", "Übersicht"], ["konzept-quiz.html", "A · Rate mal"], ["konzept-netz.html", "B · Das Netz"], ["konzept-tickets.html", "C · Fahrkarten"]];
  const nav = document.createElement("nav");
  nav.className = "k-nav";
  nav.innerHTML = `<a class="k-brand" href="index.html">← Bordbistro</a>` + links.map(([h, l], i) => `<a href="${h}"${i === active ? ' class="on"' : ""}>${l}</a>`).join("");
  document.body.prepend(nav);
  return data;
}
