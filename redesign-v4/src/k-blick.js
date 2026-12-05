// Konzept E "Auf einen Blick": alle starken Zahlen als Kacheln auf einer Seite, Details per Klick.
import { init, nf, hm, short, summary, barsHTML, dateLabel, MONTHS } from "./k-common.js";

const data = await init(2);
const S = summary(data), { trips } = data;
const app = document.getElementById("app");
app.className = "bk";
const trip = (t) => ({ label: `${short(t.from.name)} → ${short(t.to.name)}`, sub: dateLabel(t) });

const TILES = [
  { hero: 1, l: "Strecke", n: nf(S.km), u: "km", t: "Fast einmal von Frankfurt nach New York. 17 % um die Erde.", lead: "Meine Fahrten waren zusammen länger als Frankfurt – New York (rund 6.200 km), nur auf Schienen.",
    cap: "Im Vergleich", rows: () => [{ label: "Sylt – Zugspitze", v: 876, text: "876 km" }, { label: "Frankfurt – New York", v: 6200, text: "6.200 km" }, { label: "Mein Bahnjahr", v: S.km, text: nf(S.km) + " km", hl: 1 }, { label: "Einmal um die Erde", v: 40075, text: "40.075 km" }] },
  { l: "Im Zug", n: nf(S.hours, 1), u: "h", t: "Gut zweieinhalb Tage am Stück.", lead: "60 Stunden und 29 Minuten reine Fahrzeit. Der November war mit Abstand der Reisemonat.",
    cap: "Stunden pro Monat", rows: () => Object.entries(S.months).map(([m, o]) => ({ label: MONTHS[m], v: o.min / 60, text: nf(o.min / 60, 1) + " h", hl: o.min === Math.max(...Object.values(S.months).map((x) => x.min)) })) },
  { l: "Fahrten", n: S.n, u: "", t: "Von Innsbruck bis Lille.", lead: "Jede Fahrt nach Länge. Fast die Hälfte davon ist Pendeln zwischen Frankfurt und München.",
    cap: "Kilometer pro Fahrt", rows: () => S.byKm.map((t, i) => ({ label: trip(t).label, v: t.km, text: nf(t.km) + " km", hl: i === 0 })) },
  { l: "Bahnhöfe", n: S.nSt, u: "", t: "In vier Ländern: D, B, F, A.", lead: "43 verschiedene Bahnhöfe haben mich gesehen. Frankfurt Hbf führt mit 14 Besuchen.",
    cap: "Meistbesuchte Bahnhöfe", rows: () => S.topSt.slice(0, 8).map((s, i) => ({ label: short(s.name), v: s.visits, text: s.visits + "×", hl: i === 0 })) },
  { l: "CO₂ gespart", n: nf(S.co2.auto - S.co2.zug), u: "kg", t: "Gegenüber derselben Strecke im Auto.", lead: "Nach Zahlen des Umweltbundesamts: Fernzug 26, Pkw 164, Inlandsflug 290 g CO₂ je Personenkilometer.",
    cap: "Dieselbe Strecke mit …", rows: () => [{ label: "Flugzeug", v: S.co2.flug, text: nf(S.co2.flug) + " kg" }, { label: "Auto", v: S.co2.auto, text: nf(S.co2.auto) + " kg" }, { label: "Fernzug", v: S.co2.zug, text: nf(S.co2.zug) + " kg", hl: 1 }] },
  { l: "Tempo", n: nf(S.kmh), u: "km/h", t: "Durchschnitt über alle Fahrten.", lead: "Strecke geteilt durch Fahrzeit, Umstiege und Wartezeiten eingerechnet. Die schnellste Fahrt kam auf 135 km/h.",
    cap: "Die fünf schnellsten Fahrten", rows: () => S.byKmh.slice(0, 5).map((t, i) => ({ label: trip(t).label, v: t.kmh, text: nf(t.kmh) + " km/h", hl: i === 0 })) },
  { l: "Längste Fahrt", n: nf(S.byKm[0].km), u: "km", t: "München – Lille, mit zwei Umstiegen.", lead: "8 Stunden 6 Minuten, hin wie zurück. Zu meiner Freundin im Auslandssemester.",
    cap: "Die fünf längsten Fahrten", rows: () => S.byKm.slice(0, 5).map((t, i) => ({ label: trip(t).label, v: t.km, text: nf(t.km) + " km", hl: i === 0 })) },
  { l: "Pendeln", n: S.pendel.length, u: "×", t: "Frankfurt ↔ München, zwischen Uni und Zuhause.", lead: "Fast jede zweite Fahrt war Pendeln. Die Fahrzeit schwankt zwischen 3 h 16 und gut 4 h.",
    cap: "Fahrzeit je Pendelfahrt", rows: () => S.pendel.map((t) => ({ label: `${trip(t).sub} · ${short(t.from.name)} →`, v: t.minutes, text: hm(t.minutes) })) },
];

app.innerHTML = `<h1>Mein Bahnjahr 2026. <span>Auf einen Blick.</span></h1><p class="bk-sub">Acht Zahlen, die alles sagen. Klick auf eine Kachel für die Details.</p>
<div class="bk-grid">${TILES.map((t, i) => `<button class="bk-tile${t.hero ? " hero" : ""}${i === TILES.length - 1 ? " wide" : ""}" data-i="${i}"><span class="l">${t.l}</span><span class="more">+</span><span class="n">${t.n}<small>${t.u}</small></span><span class="t">${t.t}</span></button>`).join("")}</div>
<div class="bk-modal" id="modal"><div class="bk-card" id="card"></div></div>`;

const modal = document.getElementById("modal"), card = document.getElementById("card");
let cur = -1;
function open(i) {
  cur = (i + TILES.length) % TILES.length;
  const t = TILES[cur];
  card.innerHTML = `<div class="top"><span class="kicker">${t.l} · ${cur + 1} von ${TILES.length}</span><button class="pill" id="x">Schließen ✕</button></div>
  <h2>${t.n}<small>${t.u}</small></h2><p class="lead">${t.lead}</p><p class="cap">${t.cap}</p><div id="bars">${barsHTML(t.rows())}</div>
  <div class="foot"><button class="pill" id="pv">← ${TILES[(cur + TILES.length - 1) % TILES.length].l}</button><button class="pill dark" id="nx">${TILES[(cur + 1) % TILES.length].l} →</button></div>`;
  modal.classList.add("open");
  document.getElementById("x").onclick = close;
  document.getElementById("pv").onclick = () => open(cur - 1);
  document.getElementById("nx").onclick = () => open(cur + 1);
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("bars").classList.add("go")));
}
function close() { modal.classList.remove("open"); cur = -1; }
app.querySelectorAll(".bk-tile").forEach((b) => (b.onclick = () => open(+b.dataset.i)));
modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
addEventListener("keydown", (e) => { if (cur < 0) return; if (e.key === "Escape") close(); if (e.key === "ArrowRight") open(cur + 1); if (e.key === "ArrowLeft") open(cur - 1); });
