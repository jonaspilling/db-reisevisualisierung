// V3: Intro vor der Fahrt. Wer neu auf die Seite kommt, wird nicht direkt in die Fahrt geworfen, sondern bekommt in
// ein paar Szenen erklärt, worum es geht (mein Bahnjahr), was gleich passiert (die längste Fahrt, Halt für Halt) und
// wie die Seite aufgebaut ist (Fahrt · Karte · Stats). Szenen laufen von selbst weiter; Klick, Leertaste oder → springen
// weiter, Esc oder "Intro überspringen" beendet es.
import { loadData, nf, nice } from "./data.js";

const root = document.getElementById("intro");
const stage = document.getElementById("instage");
const bars = document.getElementById("inbars");
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

const [data, fahrt] = await Promise.all([loadData(), fetch("data/fahrt.json").then((r) => r.json()).catch(() => null)]);
const km = data.trips.reduce((a, t) => a + t.km, 0), n = data.trips.length;
const longest = [...data.trips].sort((a, b) => b.km - a.km)[0];
const nStops = fahrt ? fahrt.stops.length : 14;
const from = nice(longest.p.start).replace(/ (Hbf|Europe)$/, ""), to = nice(longest.p.ziel).replace(/ (Hbf|Europe)$/, "");

// Zeilen, die von unten hereinfahren (gestaffelt)
const lines = (arr, d0 = 0, step = 90) => arr.map((t, i) => `<span class="ln"><span style="--d:${d0 + i * step}ms">${t}</span></span>`).join("");

const SCENES = [
  { dur: 3200, html: () => `<div class="in-scene">
      <p class="in-kick fade-in">Ein Bahnjahr in Punkten</p>
      <h1 class="in-big">${lines(["Bordbistro"], 150)}</h1>
      <p class="in-tx fade-in" style="--d:700ms">Meine Fernzugfahrten 2026, erzählt als eine Zugfahrt.</p>
    </div>` },
  { dur: 4200, html: () => `<div class="in-scene">
      <p class="in-kick fade-in">Mein Jahr 2026</p>
      <p class="in-big"><span class="ln"><span><b class="cnt" data-to="${Math.round(km)}">0</b><small>km</small></span></span></p>
      <p class="in-tx fade-in" style="--d:500ms">bin ich Fernzug gefahren, in ${n} Fahrten. Weiter als von Frankfurt nach New York.</p>
    </div>`, on: (el) => countUp(el.querySelector(".cnt")) },
  { dur: 5200, html: () => {
      const stops = fahrt ? fahrt.stops : [];
      const total = stops.length ? stops[stops.length - 1].s || 1 : 1;
      const dots = stops.map((s, i) => `<b style="left:${((s.s ?? (i / Math.max(1, stops.length - 1)) * total) / total) * 100}%"></b>`).join("");
      return `<div class="in-scene">
      <p class="in-kick fade-in">Gleich steigst du ein</p>
      <h2 class="in-big">${lines([`${from} <span class="g">→</span> ${to}`], 100)}</h2>
      <p class="in-tx fade-in" style="--d:450ms">Meine längste Fahrt des Jahres: ${nf(longest.km)} km, ${nStops} Halte. Du fährst mit, auf den echten Gleisen und durch die echten Städte.</p>
      <div class="in-route fade-in" style="--d:350ms"><div class="rl"></div><div class="rf"></div>${dots}<span class="lbl" style="left:0">${from}</span><span class="lbl" style="right:0">${to}</span></div>
    </div>`; } },
  { dur: 4600, html: () => `<div class="in-scene">
      <p class="in-kick fade-in">An jedem Halt</p>
      <h2 class="in-big">${lines(["Eine Zahl", '<span class="g">aus meinem Jahr.</span>'], 100, 120)}</h2>
      <p class="in-tx fade-in" style="--d:600ms">Jeder Bahnhof erzählt ein Stück davon: wie viel, warum und wohin. Unterwegs steigt die Kamera auf und zeigt die Strecke.</p>
    </div>` },
  { dur: 8400, html: () => `<div class="in-scene">
      <p class="in-kick fade-in">So ist die Seite aufgebaut</p>
      <div class="in-tabs fade-in" style="--d:150ms"><span data-k="0">Fahrt</span><span data-k="1">Karte</span><span data-k="2">Stats</span></div>
      <div class="in-cols fade-in" style="--d:300ms">
        <div class="in-col" data-k="0"><span class="mono">1 · Hier startest du</span><h3>Fahrt</h3><p>Halt für Halt mitfahren. Weiter mit dem Knopf oder der Leertaste, springen über die Punkte unten.</p></div>
        <div class="in-col" data-k="1"><span class="mono">2 · Das ganze Netz</span><h3>Karte</h3><p>Alle ${n} Fahrten auf einer Karte. Klick auf einen großen Bahnhof: hinein in die Stadt, mitfahren.</p></div>
        <div class="in-col" data-k="2"><span class="mono">3 · Auf einen Blick</span><h3>Stats</h3><p>Das Jahr in Diagrammen: wann, wie oft und aus welchem Anlass.</p></div>
      </div>
    </div>`, on: (el) => cycleCols(el) },
  { dur: 0, html: () => `<div class="in-scene">
      <p class="in-kick fade-in">${nice(longest.p.start)} · ${longest.p.abfahrt || ""} Uhr</p>
      <h2 class="in-big">${lines(["Gleis frei.", '<span class="g">Bitte einsteigen.</span>'], 100, 140)}</h2>
      <button type="button" class="in-go fade-in" style="--d:500ms" id="ingo">Los geht's ▸</button>
    </div>`, on: (el) => el.querySelector("#ingo").addEventListener("click", (e) => { e.stopPropagation(); finish(); }) },
];

bars.innerHTML = SCENES.map(() => "<i></i>").join("");
const barEls = [...bars.children];
let k = -1, t0 = 0, raf = 0, timers = [];

function show(i) {
  timers.forEach(clearTimeout); timers = [];
  k = i;
  stage.innerHTML = SCENES[i].html();
  root.classList.remove("flip"); void root.offsetWidth; // Punktraster läuft neu ein
  SCENES[i].on && SCENES[i].on(stage);
  barEls.forEach((b, j) => b.style.setProperty("--p", j < i ? 1 : 0));
  t0 = performance.now();
}
function tick(now) {
  raf = requestAnimationFrame(tick);
  if (k < 0) return;
  const d = SCENES[k].dur;
  if (!d) { barEls[k].style.setProperty("--p", 1); return; } // letzte Szene wartet auf den Knopf
  const p = Math.min(1, (now - t0) / d);
  barEls[k].style.setProperty("--p", p);
  if (p >= 1 && !still) next();
}
const next = () => (k < SCENES.length - 1 ? show(k + 1) : finish());
const prev = () => k > 0 && show(k - 1);
let done = false;
function finish() {
  if (done) return;
  done = true;
  cancelAnimationFrame(raf); timers.forEach(clearTimeout);
  root.classList.add("out");
  document.body.classList.remove("intro-on");
  setTimeout(() => { root.hidden = true; }, still ? 0 : 950);
  removeEventListener("keydown", onKey, true);
}
function onKey(e) {
  if (done) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); finish(); }
  else if (e.key === " " || e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); next(); }
  else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); prev(); }
}
// Tasten gehen zuerst an das Intro (die Fahrt dahinter reagiert sonst auf die Leertaste)
addEventListener("keydown", onKey, true);
root.addEventListener("click", (e) => { if (!e.target.closest("button")) next(); });
document.getElementById("inskip").addEventListener("click", (e) => { e.stopPropagation(); finish(); });

function countUp(el) {
  const to = +el.dataset.to, start = performance.now(), D = still ? 0 : 1800;
  const step = (now) => {
    const u = D ? Math.min(1, (now - start) / D) : 1, e = 1 - (1 - u) ** 3;
    el.textContent = nf(to * e);
    if (u < 1 && !done) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function cycleCols(el) {
  const tabs = el.querySelectorAll(".in-tabs span"), cols = el.querySelectorAll(".in-col");
  const mark = (j) => { tabs.forEach((t) => t.classList.toggle("on", +t.dataset.k === j)); cols.forEach((c) => c.classList.toggle("on", +c.dataset.k === j)); };
  [0, 1, 2].forEach((j) => timers.push(setTimeout(() => mark(j), 500 + j * 2400)));
  timers.push(setTimeout(() => cols.forEach((c) => c.classList.add("on")), 500 + 3 * 2400));
}

show(0);
raf = requestAnimationFrame(tick);
