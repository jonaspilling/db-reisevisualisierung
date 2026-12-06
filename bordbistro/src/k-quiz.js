// Konzept A "Rate mal": du schätzt, danach kommt die echte Zahl mit Geschichte.
import { init, nf, hm, short } from "./k-common.js";

const data = await init(-1);
const { trips, stations, totalKm, totalMin } = data;
const app = document.getElementById("app");

// ---- Antworten aus den Daten ----
const byKm = [...trips].sort((a, b) => b.km - a.km);
const byKmh = [...trips].sort((a, b) => b.kmh - a.kmh);
const topStations = [...stations.values()].sort((a, b) => b.visits - a.visits);
const pendel = trips.filter((t) => t.story && t.story.tag === "Pendeln").length;
const routeKey = (t) => [t.from.key, t.to.key].sort().join("|");
// Auswahl mit unterschiedlichen Strecken, die richtige an einer festen, "gemischten" Stelle
function options(sorted, right, pickIdx) {
  const seen = new Set([routeKey(right)]), out = [right];
  for (const i of pickIdx) { const t = sorted[i]; if (t && !seen.has(routeKey(t))) { seen.add(routeKey(t)); out.push(t); } }
  const order = [2, 0, 3, 1];
  return out.slice(0, 4).map((t, i) => ({ t, k: order[i] })).sort((a, b) => a.k - b.k).map((o) => o.t);
}
const longOpts = options(byKm, byKm[0], [3, 6, 9, 12]);
const fastOpts = options(byKmh, byKmh[0], [4, 8, 11, 14]);
const tripLabel = (t) => `${short(t.from.name)} → ${short(t.to.name)}`;
const kmhTxt = (t) => `${nf(t.kmh)} km/h`;

const Q = [
  { kind: "slider", title: "Wie viele Kilometer bin ich 2026 mit dem Fernzug gefahren?", min: 0, max: 15000, step: 100, start: 3000, unit: "km",
    real: totalKm, fmt: (v) => nf(v) + " km", ticks: ["0", "5.000", "10.000", "15.000"],
    story: `${nf(totalKm)} Kilometer in 16 Fahrten, also fast einmal von Frankfurt nach New York. Der Erdumfang wäre zu ${nf((totalKm / 40075) * 100)} % geschafft.` },
  { kind: "choice", title: "Welchen Bahnhof habe ich am häufigsten gesehen?", hint: "Gezählt wird, wie oft ein Zug dort gehalten hat.",
    opts: [topStations[2], topStations[0], topStations[1], topStations[8]].map((s) => ({ label: short(s.name), v: s.visits, right: s === topStations[0] })), val: (o) => o.v + "×",
    story: "Frankfurt Hbf, 14 Mal. Es ist Zuhause oder Umstieg, je nach Fahrt. München folgt knapp dahinter, denn zwischen den beiden pendle ich zwischen Uni und Zuhause." },
  { kind: "slider", title: "Wie viele Stunden saß ich dabei im Zug?", min: 0, max: 120, step: 1, start: 30, unit: "h",
    real: totalMin / 60, fmt: (v) => nf(v, v % 1 ? 1 : 0) + " h", ticks: ["0 h", "40 h", "80 h", "120 h"],
    story: `${hm(totalMin)}. Das sind ${nf(totalMin / 60 / 24, 1)} volle Tage, ohne Pause durchgefahren.` },
  { kind: "choice", title: "Welche war meine längste Fahrt?", hint: "Nach Kilometern.", opts: longOpts.map((t) => ({ label: tripLabel(t), v: t.km, right: t === byKm[0] })), val: (o) => nf(o.v) + " km",
    story: "München ↔ Lille mit zwei Umstiegen: 928 km und gut acht Stunden. Hin und zurück kommen sogar auf dieselbe Strecke, nur andersherum." },
  { kind: "choice", title: "Und welche Fahrt war die schnellste?", hint: "Durchschnitt aus Strecke und Fahrzeit, Umstiege inklusive.", opts: fastOpts.map((t) => ({ label: tripLabel(t), v: t.kmh, right: t === byKmh[0] })), val: (o) => nf(o.v) + " km/h",
    story: `${tripLabel(byKmh[0])}, im Schnitt ${kmhTxt(byKmh[0])}. Wo der Zug selten hält, kommt auch der Durchschnitt hoch. Umstiege und viele Halte drücken ihn.` },
  { kind: "slider", title: "Wie oft bin ich zwischen Frankfurt und München gependelt?", hint: "Hin- und Rückfahrten einzeln gezählt.", min: 0, max: 20, step: 1, start: 5, unit: "×",
    real: pendel, fmt: (v) => nf(v) + "×", ticks: ["0", "5", "10", "20"],
    story: `${pendel} Mal zwischen Uni und Zuhause. Das ist fast die Hälfte aller meiner Fahrten.` },
];

const state = { i: 0, answers: [], points: 0 };

function dots() { return `<div class="qz-dots">${Q.map((_, i) => `<i class="${i < state.i ? "done" : i === state.i ? "now" : ""}"></i>`).join("")}</div>`; }

function intro() {
  app.innerHTML = `<p class="kicker">Konzept A</p><h2 style="font-size:clamp(2.6rem,9vw,6rem)">Wie gut kennst du mein Bahnjahr?</h2>
  <p class="qz-story" style="margin-bottom:30px">Sechs Fragen, danach weißt du, wie 2026 wirklich aussah. Du schätzt, ich verrate die Zahl und die Geschichte dahinter.</p>
  <button class="pill dark" id="go">Los geht’s →</button>`;
  document.getElementById("go").onclick = () => ask();
}

function ask() {
  const q = Q[state.i];
  let h = `<div class="qz-top"><span class="kicker">Frage ${state.i + 1} von ${Q.length}</span>${dots()}</div><h2>${q.title}</h2>${q.hint ? `<p class="qz-hint">${q.hint}</p>` : ""}`;
  if (q.kind === "slider") {
    h += `<div class="qz-big" id="val">${q.fmt(q.start)}</div><input class="qz-slider" id="sl" type="range" min="${q.min}" max="${q.max}" step="${q.step}" value="${q.start}"><div class="qz-ticks">${q.ticks.map((t) => `<span>${t}</span>`).join("")}</div>
    <div class="qz-actions"><button class="pill dark" id="ok">Tipp abgeben</button></div>`;
  } else {
    h += `<div class="qz-choices">${q.opts.map((o, k) => `<button class="qz-choice" data-k="${k}"><span>${o.label}</span><span class="mono"></span><i class="bar"></i></button>`).join("")}</div>`;
  }
  h += `<div id="rev"></div>`;
  app.innerHTML = h;
  if (q.kind === "slider") {
    const sl = document.getElementById("sl"), val = document.getElementById("val");
    sl.oninput = () => (val.textContent = q.fmt(+sl.value));
    document.getElementById("ok").onclick = () => resolveSlider(q, +sl.value);
  } else app.querySelectorAll(".qz-choice").forEach((b) => (b.onclick = () => resolveChoice(q, +b.dataset.k)));
}

function pts(n) { state.points += n; return n; }
function reveal(q, n, extra) {
  const last = state.i === Q.length - 1;
  document.getElementById("rev").innerHTML = `<div class="qz-reveal"><span class="qz-pts">+${n} Punkte</span>${extra || ""}<p class="qz-story">${q.story}</p>
    <div class="qz-actions"><button class="pill dark" id="nx">${last ? "Ergebnis ansehen →" : "Nächste Frage →"}</button></div></div>`;
  document.getElementById("nx").onclick = () => { state.i++; state.i < Q.length ? ask() : end(); };
  document.getElementById("rev").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function resolveSlider(q, guess) {
  const err = Math.abs(guess - q.real) / q.real, n = pts(Math.max(0, Math.round(100 * (1 - err))));
  state.answers.push({ q: q.title, you: q.fmt(guess), real: q.fmt(q.real), n });
  document.getElementById("sl").disabled = true; document.getElementById("ok").remove();
  const span = q.max - q.min, pos = (v) => ((v - q.min) / span) * 100;
  document.getElementById("rev").innerHTML = ""; // Platz anlegen, dann animieren
  reveal(q, n, `<div class="qz-line"><div class="rail"></div><div class="mk you" style="left:${pos(guess)}%"><b>${q.fmt(guess)}</b>dein Tipp</div><div class="mk real" id="mr" style="left:0%"><b>${q.fmt(q.real)}</b>echt</div></div>`);
  requestAnimationFrame(() => requestAnimationFrame(() => (document.getElementById("mr").style.left = Math.min(100, pos(q.real)) + "%")));
}

function resolveChoice(q, k) {
  const ok = q.opts[k].right, n = pts(ok ? 100 : 0), right = q.opts.find((o) => o.right), max = Math.max(...q.opts.map((o) => o.v));
  state.answers.push({ q: q.title, you: q.opts[k].label, real: right.label, n });
  app.querySelectorAll(".qz-choice").forEach((b, i) => {
    b.disabled = true; const o = q.opts[i];
    b.classList.toggle("right", !!o.right); b.classList.toggle("mine", i === k);
    b.querySelector(".mono").textContent = q.val(o);
    requestAnimationFrame(() => requestAnimationFrame(() => (b.querySelector(".bar").style.width = (o.v / max) * 100 + "%")));
  });
  reveal(q, n, `<p style="margin:0 0 10px;font-weight:600">${ok ? "Richtig." : "Knapp daneben."}</p>`);
}

function end() {
  const max = Q.length * 100, p = state.points, pct = p / max;
  const verdict = pct > 0.8 ? "Du kennst mein Jahr fast besser als ich." : pct > 0.5 ? "Solide, du hast ein Gefühl für Fernzüge." : pct > 0.25 ? "Man merkt: Du warst nicht in jedem dieser Züge." : "Ehrlich gesagt, das Jahr war auch für mich überraschend.";
  app.innerHTML = `<div class="qz-end"><div class="qz-top"><span class="kicker">Ergebnis</span>${dots()}</div><p class="kicker">Dein Punktestand</p><div class="qz-score">${p}<span style="font-size:.3em;color:#949494"> / ${max}</span></div>
  <h2 style="margin:14px 0 6px;font-size:clamp(1.6rem,4vw,2.4rem)">${verdict}</h2>
  <div class="qz-recap">${state.answers.map((a) => `<div><span>${a.q}</span><span class="mono">${a.you}</span><span class="mono ok">${a.real}</span></div>`).join("")}</div>
  <div class="qz-actions"><button class="pill dark" id="again">Nochmal raten</button></div></div>`;
  document.getElementById("again").onclick = () => { state.i = 0; state.answers = []; state.points = 0; intro(); };
}

intro();
