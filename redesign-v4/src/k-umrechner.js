// Konzept F "Umrechner": eine Zahl, drei Umrechnungen (Strecke, Zeit, CO₂). Du wählst den Vergleich.
import { init, nf, summary, barsHTML } from "./k-common.js";

const data = await init(3);
const S = summary(data);
const app = document.getElementById("app");
app.className = "um";

const dur = (h) => (h >= 48 ? `${nf(h / 24, 1)} Tage` : h >= 1 ? `${nf(h, 1)} Stunden` : `${nf(h * 60)} Minuten`);
const TABS = {
  km: { name: "Strecke", hero: [nf(S.km), "km"], hint: "6.933 Kilometer in 16 Fahrten.",
    chips: [
      { n: "Sylt – Zugspitze", f: () => ref(876, "Sylt bis Zugspitze, einmal quer durch Deutschland") },
      { n: "Frankfurt – New York", f: () => ref(6200, "Frankfurt nach New York") },
      { n: "Um die Erde", f: () => ref(40075, "Erdumfang") },
      { n: "Zum Mond", f: () => ref(384400, "Entfernung zum Mond") },
      { n: "Zu Fuß", f: () => mode("zu Fuß", 5, 5.0) },
      { n: "Mit dem Rad", f: () => mode("mit dem Rad", 20) },
      { n: "Im Flugzeug", f: () => mode("im Flugzeug", 800) },
    ] },
  zeit: { name: "Zeit", hero: [nf(S.hours, 1), "h"], hint: "60 Stunden und 29 Minuten reine Fahrzeit.",
    chips: [
      { n: "Kinofilme", f: () => units(2, "Kinofilme à 2 Stunden", "film") },
      { n: "Nächte Schlaf", f: () => units(8, "Nächte Schlaf à 8 Stunden", "nacht") },
      { n: "Volle Tage", f: () => units(24, "volle Tage", "tag") },
      { n: "Serienfolgen", f: () => units(0.75, "Serienfolgen à 45 Minuten", "folge") },
      { n: "Flüge nach New York", f: () => units(8.5, "Flüge Frankfurt – New York à 8,5 Stunden", "flug") },
    ] },
  co2: { name: "CO₂", hero: [nf(S.co2.auto - S.co2.zug), "kg gespart"], hint: "Gegenüber derselben Strecke im Auto.",
    chips: [
      { n: "Im Auto", f: () => co2("Auto", S.co2.auto) },
      { n: "Im Flugzeug", f: () => co2("Flugzeug", S.co2.flug) },
      { n: "Im Zug (echt)", f: () => co2("Fernzug", S.co2.zug) },
    ] },
};

function ref(km, name) {
  const x = S.km / km, big = x >= 1 ? `${nf(x, x < 10 ? 1 : 0)}×` : `${nf(x * 100, x < 0.1 ? 1 : 0)} %`;
  const txt = x >= 1 ? `so weit wie ${name}` : `von ${name}`;
  const max = Math.max(S.km, km);
  return { big, sub: txt, vis: barsHTML([{ label: "Mein Bahnjahr", v: S.km, text: nf(S.km) + " km", hl: 1 }, { label: name.split(",")[0], v: km, text: nf(km) + " km" }], max), note: x >= 1 ? `Meine Strecke ist ${nf(x, 1)}-mal so lang.` : "" };
}
function mode(name, kmh) {
  const h = S.km / kmh;
  return { big: dur(h), sub: `ohne Pause, wenn ich dieselbe Strecke ${name} zurückgelegt hätte`, vis: barsHTML([{ label: "Im Zug (echt)", v: S.hours, text: dur(S.hours), hl: 1 }, { label: name[0].toUpperCase() + name.slice(1), v: h, text: dur(h) }], Math.max(S.hours, h))};
}
function units(h, name, key) {
  const x = S.hours / h, whole = Math.floor(x), cells = whole + (x - whole >= 0.25 ? 1 : 0);
  return { big: nf(x, x < 10 ? 1 : 0), sub: name, grid: { whole, cells, frac: x - whole }, note: "Jeder Punkt steht für eine Einheit." };
}
function co2(name, kg) {
  const saved = kg - S.co2.zug;
  return { big: `${nf(kg)} kg`, sub: `CO₂-Äquivalent, wenn ich ${name === "Fernzug" ? "mit dem Fernzug" : name === "Auto" ? "im Auto" : "im Flugzeug"} gefahren wäre${saved > 0 ? `. Der Zug spart ${nf(saved)} kg.` : "."}`,
    vis: barsHTML([{ label: "Flugzeug", v: S.co2.flug, text: nf(S.co2.flug) + " kg", hl: name === "Flugzeug" }, { label: "Auto", v: S.co2.auto, text: nf(S.co2.auto) + " kg", hl: name === "Auto" }, { label: "Fernzug", v: S.co2.zug, text: nf(S.co2.zug) + " kg", hl: name === "Fernzug" }]), note: "Mittelwerte Umweltbundesamt 2024 (g je Personenkilometer: Zug 26, Auto 164, Flug 290)." };
}

let tab = "km", chip = 1;
function render() {
  const T = TABS[tab], r = T.chips[chip].f();
  app.innerHTML = `<div class="um-hero"><div class="bigtxt">${T.hero[0]}<small>${T.hero[1]}</small></div><p>${T.hint} Was heißt das? Such dir einen Vergleich aus.</p></div>
  <div class="um-tabs">${Object.entries(TABS).map(([k, v]) => `<button data-t="${k}" class="${k === tab ? "on" : ""}">${v.name}</button>`).join("")}</div>
  <div class="um-chips"><span class="lab">Vergleich</span>${T.chips.map((c, i) => `<button data-c="${i}" class="${i === chip ? "on" : ""}">${c.n}</button>`).join("")}</div>
  <div class="um-out"><div class="um-res">${r.big}<small>${r.sub}</small></div>${r.grid ? `<div class="um-grid" id="grid">${Array.from({ length: r.grid.cells }, () => "<i></i>").join("")}</div>` : `<div id="vis">${r.vis}</div>`}${r.note ? `<p class="um-note">${r.note}</p>` : ""}</div>`;
  app.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => { tab = b.dataset.t; chip = tab === "km" ? 1 : 0; render(); }));
  app.querySelectorAll("[data-c]").forEach((b) => (b.onclick = () => { chip = +b.dataset.c; render(); }));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const v = document.getElementById("vis"); if (v) v.classList.add("go");
    const g = document.getElementById("grid");
    if (g) [...g.children].forEach((c, i) => setTimeout(() => c.classList.add(i < r.grid.whole ? "on" : "half"), i * 35));
  }));
}
render();
