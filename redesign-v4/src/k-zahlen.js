// Konzept D "Zahl für Zahl": eine riesige Zahl pro Bildschirm, ein klares Bild dazu, scrollen zum Weiterblättern.
import { init, nf, hm, short, summary, barsHTML, dateLabel, fastLines } from "./k-common.js";

const data = await init(1);
const S = summary(data), { trips } = data;
const app = document.getElementById("app");
const days = Math.floor(S.hours / 24);
const FAST = fastLines(trips);

const visTime = () => {
  const rows = Math.ceil(S.hours / 24);
  let h = '<div class="sn-days">';
  for (let r = 0; r < rows; r++) {
    h += `<div class="d"><span>Tag ${r + 1}</span>`;
    for (let k = 0; k < 24; k++) { const hr = r * 24 + k + 1; h += `<i class="${hr <= Math.floor(S.hours) ? "f" : hr - S.hours < 1 && hr > S.hours ? "h" : ""}"></i>`; }
    h += "</div>";
  }
  return h + `</div><p class="sn-cap">Jeder Punkt ist eine Stunde im Zug. Ein Tag hat 24.</p>`;
};
const visTrips = () => {
  const max = S.byKm[0].km;
  return `<div class="sn-cols">${trips.map((t, i) => `<b data-i="${i}" class="${t === S.byKm[0] ? "hl" : ""}" style="--h:${(t.km / max) * 100}%"></b>`).join("")}</div><p class="sn-cap" id="trip-cap">Jede Säule ist eine Fahrt, in zeitlicher Reihenfolge. Fahr mit der Maus drüber.</p>`;
};

const SCREENS = [
  { label: "Strecke", num: S.km, unit: "km", title: "Fast einmal quer über den Atlantik.", text: "Frankfurt – New York sind rund 6.200 Kilometer. Meine Fahrten waren länger, nur eben auf Schienen.",
    vis: () => barsHTML([{ label: "Einmal um die Erde", v: 40075, text: "40.075 km" }, { label: "Mein Bahnjahr", v: S.km, text: nf(S.km) + " km", hl: 1 }, { label: "Frankfurt – New York", v: 6200, text: "6.200 km" }]) + `<p class="sn-cap">Das sind ${nf((S.km / 40075) * 100)} % des Erdumfangs.</p>` },
  { label: "Zeit", num: S.hours, unit: "h", dec: 1, title: `${days} Tage und ${Math.round(S.hours - days * 24)} Stunden im Zug.`, text: "Zusammengerechnet saß ich gut zweieinhalb Tage am Stück in der Bahn, ohne Schlaf und ohne Pause.", vis: visTime },
  { label: "Fahrten", num: S.n, unit: "Fahrten", title: "Von 171 bis 928 Kilometer.", text: "Von Innsbruck bis Lille. Die kürzeste Fahrt ging nach Tirol, die längste nach Nordfrankreich.", vis: visTrips },
  { label: "Lieblingsbahnhof", num: S.topSt[0].visits, unit: "×", title: "Frankfurt Hbf. Fast jede Fahrt kam hier vorbei.", text: "14 Mal gehalten, vor München mit 11 und Stuttgart mit 6. Dazwischen pendle ich zwischen Uni und Zuhause.",
    vis: () => barsHTML(S.topSt.slice(0, 6).map((s, i) => ({ label: short(s.name), v: s.visits, text: s.visits + "×", hl: i === 0 }))) },
  { label: "Tempo", num: S.kmh, unit: "km/h", title: "Fast so schnell wie die Autobahn-Richtgeschwindigkeit.", text: "Der Durchschnitt aus allen Fahrten inklusive Umstieg und Wartezeit liegt knapp darunter.",
    vis: () => barsHTML([{ label: "ICE-Höchstgeschwindigkeit", v: 300, text: "300 km/h" }, { label: "Autobahn-Richtgeschw.", v: 130, text: "130 km/h" }, { label: "Mein Durchschnitt", v: S.kmh, text: nf(S.kmh) + " km/h", hl: 1 }, { label: "Fahrrad", v: 20, text: "20 km/h" }]) },
  { label: "Höchsttempo", num: 300, unit: "km/h", title: `Auf ${FAST.at300.length} von ${S.n} Fahrten.`, text: `So schnell darf der Zug auf den Neubaustrecken Nürnberg – Ingolstadt, Köln – Rhein/Main und Erfurt – Leipzig fahren, in Belgien ebenso. Insgesamt war ich auf ${FAST.lines.length} Strecken für 250 km/h und mehr unterwegs.`,
    vis: () => barsHTML(FAST.lines.map((L) => ({ label: L.name, v: L.v, text: `${L.v} km/h · ${L.trips.length}×`, hl: L.v >= 300 }))) + `<p class="sn-cap">Höchstgeschwindigkeit der Strecke und wie oft ich darüber gefahren bin.</p>` },
  { label: "CO₂", num: S.co2.auto - S.co2.zug, unit: "kg CO₂ gespart", title: "So viel weniger als mit dem Auto.", text: "Dieselben Kilometer im Auto hätten 1.137 kg verursacht, im Flugzeug mehr als das Zehnfache von dem, was der Zug verursacht hat.",
    vis: () => barsHTML([{ label: "Flugzeug", v: S.co2.flug, text: nf(S.co2.flug) + " kg" }, { label: "Auto", v: S.co2.auto, text: nf(S.co2.auto) + " kg" }, { label: "Fernzug (meiner)", v: S.co2.zug, text: nf(S.co2.zug) + " kg", hl: 1 }]) + `<p class="sn-cap">Mittelwerte Umweltbundesamt 2024 je Personenkilometer.</p>` },
];

app.innerHTML = SCREENS.map((s, i) => `<section class="sn-screen" id="s${i}"><div><p class="sn-lab">${String(i + 1).padStart(2, "0")} / ${SCREENS.length} · ${s.label}</p>
  <div class="sn-num bigtxt" data-n="${s.num}" data-dec="${s.dec || 0}">0<small>${s.unit}</small></div><h2 class="sn-title">${s.title}</h2><p class="sn-text">${s.text}</p></div><div class="sn-vis">${s.vis()}</div></section>`).join("")
  + `<section class="sn-screen" id="s${SCREENS.length}" style="grid-template-columns:1fr"><div><p class="sn-lab">Fazit</p><div class="sn-num bigtxt" style="font-size:clamp(3rem,10vw,8rem)">16 Fahrten.<br>Eine Menge Kilometer.</div><p class="sn-text" style="margin-top:22px">Alle Zahlen stammen aus meiner DB-Reisehistorie 2026.</p><div class="end-links"><a class="pill" href="konzepte.html">Zur Übersicht</a><a class="pill" href="karte.html#stats">Aktuelle Stats-Seite</a></div></div></section>`;

const dots = document.createElement("nav");
dots.className = "sn-dots";
dots.innerHTML = SCREENS.concat([{}]).map((_, i) => `<a href="#s${i}" aria-label="Seite ${i + 1}" class="${i % 2 ? "inv" : ""}"></a>`).join("");
document.body.appendChild(dots);

function count(el) {
  const to = +el.dataset.n, dec = +el.dataset.dec, small = el.querySelector("small"), t0 = performance.now();
  const f = (now) => { const k = Math.min(1, (now - t0) / 1400), e = 1 - Math.pow(1 - k, 3); el.firstChild.nodeValue = nf(to * e, dec); if (k < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
const seen = new Set();
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  const sc = e.target, i = +sc.id.slice(1);
  dots.querySelectorAll("a").forEach((a, k) => a.classList.toggle("on", k === i));
  sc.classList.add("in");
  sc.querySelectorAll(".bars").forEach((b) => requestAnimationFrame(() => b.classList.add("go")));
  const n = sc.querySelector("[data-n]");
  if (n && !seen.has(i)) { seen.add(i); count(n); }
}), { threshold: 0.55 });
document.querySelectorAll(".sn-screen").forEach((s) => io.observe(s));

// Hover auf den Fahrt-Säulen
document.addEventListener("pointerover", (e) => {
  const b = e.target.closest(".sn-cols b"); if (!b) return;
  const t = trips[+b.dataset.i];
  document.getElementById("trip-cap").textContent = `${dateLabel(t)} · ${t.label} · ${nf(t.km)} km · ${hm(t.minutes)}${t.story ? " · " + t.story.line : ""}`;
});
