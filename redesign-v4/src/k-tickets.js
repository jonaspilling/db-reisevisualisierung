// Konzept C "Fahrkarten": jede Fahrt ist eine Fahrkarte. Stapel zum Durchblättern, Raster, Rangliste mit Balken.
import { init, nf, hm, short, dateLabel } from "./k-common.js";

const data = await init(-1);
const { trips } = data;
const app = document.getElementById("app");
app.innerHTML = `<div class="tk-head"><div><p class="kicker">Konzept C</p><h1>16 Fahrten,<br>16 Fahrkarten.</h1></div>
  <div class="tk-ctl"><div class="seg" id="mode"><button data-m="stack" class="on">Stapel</button><button data-m="grid">Raster</button><button data-m="bars">Rangliste</button></div>
  <div class="seg" id="sort"><button data-s="date" class="on">Datum</button><button data-s="km">Kilometer</button><button data-s="min">Dauer</button><button data-s="kmh">Tempo</button></div></div></div>
  <div class="tk-stage" id="stage"></div>
  <p class="kicker" id="axis" style="margin-top:10px"></p><div class="tk-info" id="info"><div class="story" id="story"></div><div class="tk-facts" id="facts"></div><div class="tk-nav" id="tknav"><button class="pill" id="prev">← Zurück</button><span class="mono" id="count"></span><button class="pill dark" id="next">Weiter →</button></div></div>`;
const stage = document.getElementById("stage");
const TW = 560, TH = 230;
const METRIC = {
  date: { v: (t) => t.km, f: (t) => nf(t.km) + " km", name: "km" },
  km: { v: (t) => t.km, f: (t) => nf(t.km) + " km" },
  min: { v: (t) => t.minutes, f: (t) => hm(t.minutes) },
  kmh: { v: (t) => t.kmh, f: (t) => nf(t.kmh) + " km/h" },
};
let mode = "stack", sort = "date", cur = 0, order = [...trips];

// ---- Karten bauen ----
const cards = trips.map((t) => {
  const el = document.createElement("div");
  el.className = "ticket";
  el.innerHTML = `<div class="tk-main"><canvas class="tk-map" width="300" height="300"></canvas><div class="tk-txt">
    <span class="d">${t.p.datum} · ${t.p.abfahrt}–${t.p.ankunft}</span>
    <div class="r">${short(t.from.name)}<i>→ ${short(t.to.name)}</i></div>
    <div class="t"><span>${hm(t.minutes)}</span><span>·</span><span>${nf(t.kmh)} km/h</span></div>
    <div class="z">${t.p.zuege}${t.p.umstiege ? " · Umstieg" : ""}</div></div>${t.story ? `<span class="stamp">${t.story.tag}</span>` : ""}</div>
    <div class="tk-stub"><div class="km">${nf(t.km)}<small>Kilometer</small></div><div class="bar"></div><div class="no">Nr. ${String(t.no + 1).padStart(2, "0")} / 16</div></div>`;
  drawMap(el.querySelector("canvas"), t);
  stage.appendChild(el);
  return el;
});
const bars = trips.map(() => { const b = document.createElement("div"); b.className = "tk-bar"; b.style.opacity = 0; stage.appendChild(b); return b; });

function drawMap(c, t) {
  const g = c.getContext("2d"), S = 300, pad = 26, [x0, y0, x1, y1] = t.bbox, sc = Math.min((S - pad * 2) / (x1 - x0 || 1), (S - pad * 2) / (y1 - y0 || 1));
  const ox = (S - (x1 - x0) * sc) / 2, oy = (S - (y1 - y0) * sc) / 2, P = ([x, y]) => [ox + (x - x0) * sc, oy + (y1 - y) * sc];
  g.fillStyle = "#111";
  let carry = 0, prev = P(t.pts[0]);
  for (let i = 1; i < t.pts.length; i++) {
    const q = P(t.pts[i]), d = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    for (let s = carry; s < d; s += 7) { g.beginPath(); g.arc(prev[0] + ((q[0] - prev[0]) * s) / d, prev[1] + ((q[1] - prev[1]) * s) / d, 2.6, 0, 6.283); g.fill(); }
    carry = ((carry - d) % 7 + 7) % 7 || 0; prev = q;
  }
  const a = P(t.pts[0]), b = P(t.pts[t.pts.length - 1]);
  g.beginPath(); g.arc(a[0], a[1], 9, 0, 6.283); g.fill();
  g.beginPath(); g.arc(b[0], b[1], 11, 0, 6.283); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 5; g.stroke();
}

// ---- Anordnung ----
function sortOrder() {
  order = [...trips];
  if (sort !== "date") order.sort((a, b) => METRIC[sort].v(b) - METRIC[sort].v(a));
}
function layout() {
  const SW = stage.clientWidth, n = trips.length;
  let h = 0;
  const m = METRIC[sort], max = Math.max(...trips.map(m.v)), base = sort === "kmh" ? 80 : 0;
  order.forEach((t, k) => {
    const el = cards[t.no], bar = bars[t.no];
    let x = 0, y = 0, s = 1, rot = 0, op = 1, z = 0;
    bar.style.opacity = 0; bar.style.transform = "scaleX(.02)";
    if (mode === "stack") {
      s = Math.min(1, (SW - 40) / (TW + 40)); const r = (k - cur + n) % n;
      x = (SW - TW * s) / 2; y = 30 * s;
      z = 100 - r;
      if (r === 0) { /* vorne */ }
      else if (r < 6) { x += r * 16 * (r % 2 ? 1 : -0.7); y += r * 10; rot = (r % 2 ? 1 : -1) * r * 1.2; s *= 1 - r * 0.025; op = 1; }
      else if (r === n - 1) { x -= 160; y += 30; rot = -10; op = 0; }
      else { y += 60; op = 0; s *= 0.85; }
      h = TH * s + 120;
    } else if (mode === "grid") {
      const cols = SW > 1000 ? 4 : SW > 720 ? 3 : 2, gap = 14; s = (SW - gap * (cols - 1)) / cols / TW;
      x = (k % cols) * (TW * s + gap); y = Math.floor(k / cols) * (TH * s + gap); h = Math.ceil(n / cols) * (TH * s + gap);
    } else {
      s = Math.min(0.36, (SW * 0.42) / TW); const row = TH * s + 14, bx = TW * s + 18, bw = SW - bx - 6;
      x = 0; y = k * row; h = n * row;
      bar.style.opacity = 1; bar.style.top = y + (TH * s - 34) / 2 + "px"; bar.style.left = bx + "px";
      bar.style.width = Math.max(70, (bw * (m.v(t) - base)) / (max - base)) + "px"; bar.style.transform = "scaleX(1)"; bar.textContent = (k + 1) + ".  " + m.f(t);
      bar.style.background = t.story ? "#111" : "#8a8a8a";
    }
    el.style.zIndex = z;
    el.style.opacity = op;
    el.style.pointerEvents = op ? "auto" : "none";
    el.style.transform = `translate(${x}px,${y}px) rotate(${rot}deg) scale(${s})`;
  });
  stage.style.height = h + "px";
  document.getElementById("axis").textContent = mode === "bars" ? (sort === "kmh" ? "Die Balken beginnen bei 80 km/h, damit man die Unterschiede sieht." : "Länge der Balken: " + (sort === "min" ? "Fahrzeit" : "Kilometer") + ". Karte antippen, um sie im Stapel zu öffnen.") : "";
  info();
}
function info() {
  const t = order[cur];
  document.getElementById("info").style.display = mode === "stack" ? "grid" : "none";
  if (mode !== "stack") return;
  document.getElementById("story").textContent = t.story ? t.story.line + "." : `${t.label}. Eine Fahrt ohne große Geschichte, aber mit ${nf(t.km)} Kilometern.`;
  const rank = (key) => [...trips].sort((a, b) => METRIC[key].v(b) - METRIC[key].v(a)).indexOf(t) + 1;
  document.getElementById("facts").innerHTML = `<div><b>${nf(t.km)} km</b><span>Platz ${rank("km")} von 16 bei der Strecke</span></div><div><b>${hm(t.minutes)}</b><span>Platz ${rank("min")} bei der Dauer</span></div><div><b>${nf(t.kmh)} km/h</b><span>Platz ${rank("kmh")} beim Tempo</span></div><div><b>${nf(t.co2, 0)} kg</b><span>CO₂ gespart gegenüber dem Auto</span></div>`;
  document.getElementById("count").textContent = `${cur + 1} / ${trips.length}`;
}

// ---- Bedienung ----
const go = (d) => { cur = (cur + d + trips.length) % trips.length; layout(); };
document.getElementById("next").onclick = () => go(1);
document.getElementById("prev").onclick = () => go(-1);
addEventListener("keydown", (e) => { if (mode === "stack") { if (e.key === "ArrowRight" || e.key === " ") go(1); if (e.key === "ArrowLeft") go(-1); } });
document.getElementById("mode").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; document.querySelectorAll("#mode button").forEach((x) => x.classList.toggle("on", x === b)); layout(); };
document.getElementById("sort").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; sort = b.dataset.s; cur = 0; sortOrder(); document.querySelectorAll("#sort button").forEach((x) => x.classList.toggle("on", x === b)); layout(); };
addEventListener("resize", layout);

// Karte antippen: im Stapel weiterblättern, sonst Karte nach vorne holen; im Stapel auch wischen
cards.forEach((el, i) => {
  let x0 = null, dx = 0, moved = false;
  el.addEventListener("pointerdown", (e) => { if (mode !== "stack" || order[cur].no !== i) return; x0 = e.clientX; dx = 0; moved = false; el.setPointerCapture(e.pointerId); el.classList.add("drag"); });
  el.addEventListener("pointermove", (e) => {
    if (x0 === null) return; dx = e.clientX - x0; if (Math.abs(dx) > 5) moved = true;
    const base = el.style.transform.replace(/translate\(([-\d.]+)px/, (m, a) => `translate(${+a}px`); el.dataset.base ??= base;
    el.style.transform = el.dataset.base.replace(/translate\(([-\d.]+)px,([-\d.]+)px\) rotate\(([-\d.]+)deg\)/, (m, a, b) => `translate(${+a + dx}px,${b}px) rotate(${dx / 30}deg)`);
  });
  const end = () => {
    if (x0 === null) return; x0 = null; el.classList.remove("drag"); delete el.dataset.base;
    if (Math.abs(dx) > 90) go(dx < 0 ? 1 : -1); else if (!moved) go(1); else layout();
  };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  el.addEventListener("click", () => { if (mode !== "stack") { cur = order.findIndex((t) => t.no === i); mode = "stack"; document.querySelectorAll("#mode button").forEach((x) => x.classList.toggle("on", x.dataset.m === "stack")); layout(); scrollTo({ top: 0, behavior: "smooth" }); } });
});
sortOrder();
document.fonts.ready.then(layout);
layout();
