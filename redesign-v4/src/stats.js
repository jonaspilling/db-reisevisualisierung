// Tab "Zahlen": alle Kennzahlen aus deinen Fahrten als animierte, interaktive Punkt-Diagramme (schwarz-weiß).
import { Halftone } from "./halftone.js";
import { nice, nf, hm, EARTH_KM, MOON_KM, WALK_KMH } from "./data.js";
import { LOW } from "./map.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const WEEK = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const NS = "http://www.w3.org/2000/svg";

export function createStats(data, root, { onStation, onTrip }) {
  const { trips, stations, totalKm, totalMin } = data;
  const hours = totalMin / 60;
  const kmh = totalKm / hours;
  const longest = trips.reduce((a, t) => (t.km > a.km ? t : a), trips[0]);
  const shortest = trips.reduce((a, t) => (t.km < a.km ? t : a), trips[0]);
  const earliest = trips.reduce((a, t) => (toMin(t.p.abfahrt) < toMin(a.p.abfahrt) ? t : a), trips[0]);
  const stops = trips.reduce((a, t) => a + Math.max(0, t.p.halte.length - 2), 0);
  const span = Math.round((trips[trips.length - 1].t0 - trips[0].t0) / 86400000);
  const byMonth = MONTHS.map((_, m) => trips.filter((t) => new Date(t.t0).getMonth() === m));
  const byDay = WEEK.map((_, d) => trips.filter((t) => (new Date(t.t0).getDay() + 6) % 7 === d));
  const topStations = [...stations.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)).slice(0, 10);
  const routes = (() => {
    const m = new Map();
    for (const t of trips) {
      const k = [t.p.start, t.p.ziel].sort().join("|");
      const e = m.get(k) || { a: nice(t.p.start), b: nice(t.p.ziel), list: [] };
      e.list.push(t);
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.list.length - a.list.length || b.list[0].km - a.list[0].km);
  })();
  const trains = (() => {
    const m = new Map();
    for (const t of trips) for (const z of t.p.zuege.split(/,\s*/)) { const typ = z.trim().split(" ")[0]; if (typ) m.set(typ, (m.get(typ) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  })();
  const walkH = totalKm / WALK_KMH;

  // ---------------- Gerüst ----------------
  const sec = (n, kick, a, b, body, note = "") => `
    <section class="s-sec" data-n="${n}">
      <div class="s-head"><span class="pill-label"><i></i>${kick}</span><span class="s-num">(${String(n).padStart(2, "0")})</span></div>
      <h2 class="s-title">${a}<br><span class="g">${b}</span></h2>
      ${body}
      ${note ? `<p class="s-note mono">${note}</p>` : ""}
    </section>`;

  root.innerHTML = `
    <section class="s-hero">
      <div class="s-hero-text">
        <h1 class="s-h1">Mein Bahnjahr<br><span class="g">in Punkten.</span></h1>
        <div class="s-meta mono"><span>Fahrten 2026 · ${trips.length} Stück</span><span>[ Bordbistro ]</span><span>Scrollen ↓</span></div>
      </div>
      <div class="s-hero-art"><canvas id="s-net" aria-label="Mein Streckennetz als Punktraster, dreht sich mit der Maus"></canvas><p class="mono s-art-cap">Mein Streckennetz · Maus bewegen zum Drehen</p></div>
    </section>

    <section class="s-big">
      ${[
        [totalKm, "Kilometer", "auf Schienen, alle Fernverkehrsfahrten"],
        [hours, "Stunden", "im Zug, laut Fahrplanzeiten"],
        [trips.length, "Fahrten", `in ${span} Tagen, vom ${trips[0].p.datum.slice(0, 6)} bis ${trips[trips.length - 1].p.datum.slice(0, 6)}`],
        [stations.size, "Bahnhöfe", `besucht, ${stops} Halte unterwegs`],
      ].map(([v, k, d]) => `<div class="s-circle" tabindex="0"><b data-count="${v}">0</b><span>${k}</span><em>${d}</em></div>`).join("")}
      <div class="s-wide"><div><b data-count="${kmh}">0</b><span>km/h im Schnitt</span></div><p>Gesamtstrecke durch Gesamtzeit, mit allen Halten und Umstiegen.</p></div>
    </section>

    ${sec(1, "Kilometer", "Kilometer", "im Jahresverlauf.", `
      <div class="seg mono" role="group" aria-label="Einheit"><button type="button" class="on" data-unit="km">Kilometer</button><button type="button" data-unit="n">Fahrten</button></div>
      <div class="chart" id="c-months"></div>
      <p class="s-cap mono" id="cap-months">Fahre über einen Monat.</p>`, "Ein Punkt = 25 km bzw. eine Fahrt.")}

    ${sec(2, "Uhrzeit", "Wann", "ich unterwegs bin.", `
      <div class="two"><div class="chart" id="c-clock"></div><div><div class="chart" id="c-week"></div><p class="s-cap mono" id="cap-clock">Fahre über einen Ring: jede Fahrt ist ein Bogen von Abfahrt bis Ankunft.</p></div></div>`,
      `Früheste Abfahrt ${earliest.p.abfahrt} Uhr (${earliest.p.datum.slice(0, 6)}, ${nice(earliest.p.start)}).`)}

    ${sec(3, "Bahnhöfe", "Wo", "ich am meisten war.", `<div class="rows" id="c-stations"></div>`, "Ein Punkt = ein Besuch (Start, Ziel oder Halt). Klick auf einen großen Bahnhof öffnet ihn auf der Karte.")}

    ${sec(4, "Strecken", "Welche Strecken", "ich immer wieder fahre.", `<div class="rows" id="c-routes"></div>`, "Hin und zurück zählen zusammen. Ein Punkt = eine Fahrt.")}

    ${sec(5, "Fahrten", "Weit, weiter,", `${nf(longest.km)} Kilometer.`, `<div class="rows" id="c-trips"></div>`, `Alle Fahrten nach Länge. Ein Punkt = 20 km. Die kürzeste: ${nice(shortest.p.start)} → ${nice(shortest.p.ziel)}, ${nf(shortest.km)} km.`)}

    ${sec(6, "Vergleich", "Einmal um die Erde,", "zum Mond und zu Fuß.", `
      <div class="cmp">
        <div class="cmp-box"><p class="mono">Erdumfang ${nf(EARTH_KM)} km</p><div class="chart" id="c-earth"></div><p class="cmp-v"><b>${nf((totalKm / EARTH_KM) * 100, 1)} %</b> geschafft</p></div>
        <div class="cmp-box"><p class="mono">Bis zum Mond ${nf(MOON_KM)} km</p><div class="chart" id="c-moon"></div><p class="cmp-v"><b>${nf((totalKm / MOON_KM) * 100, 1)} %</b> geschafft</p></div>
        <div class="cmp-box"><p class="mono">Zu Fuß mit ${WALK_KMH} km/h · ein Punkt = 10 Stunden</p><div class="chart" id="c-walk"></div><p class="cmp-v"><b>${nf(walkH / 24)} Tage</b> zu Fuß statt <b>${nf(hours)} h</b> im Zug</p></div>
      </div>`)}

    ${sec(7, "Züge", "Womit", "ich gefahren bin.", `<div class="rows" id="c-trains"></div>`, "Gezählt sind die Zugnummern aus den Fahrten (mit Umstiegen mehrere je Fahrt).")}

    ${sec(8, "Tempo", "Wie schnell", "jede Fahrt war.", `<div class="rows" id="c-speed"></div>`, "Strecke durch Fahrzeit laut Fahrplan, inklusive Halte.")}

    <section class="s-end"><h2 class="s-title">Lust auf die Strecke?<br><span class="g">Ab auf die Karte.</span></h2><button type="button" class="pill dark" id="s-to-map">Zur Karte →</button></section>`;

  const tip = document.getElementById("tip");
  const showTip = (e, html) => { tip.hidden = false; tip.innerHTML = html; tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`; };
  const hideTip = () => (tip.hidden = true);
  const tripLine = (t) => `${t.p.datum.slice(0, 6)} ${nice(t.p.start)} → ${nice(t.p.ziel)} · ${nf(t.km)} km`;

  // ---------------- Punkt-Hilfen ----------------
  const svg = (w, h) => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", `0 0 ${w} ${h}`); s.classList.add("dots"); return s; };
  function dot(parent, x, y, r, { cls = "", delay = 0, fill = true } = {}) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", x); c.setAttribute("cy", y); c.setAttribute("r", r);
    c.setAttribute("class", `d ${fill ? "" : "hollow"} ${cls}`);
    c.style.setProperty("--d", `${delay}ms`);
    parent.appendChild(c);
    return c;
  }
  function textEl(parent, x, y, str, cls = "lbl", anchor = "middle") {
    const t = document.createElementNS(NS, "text");
    t.setAttribute("x", x); t.setAttribute("y", y); t.setAttribute("class", cls); t.setAttribute("text-anchor", anchor);
    t.textContent = str;
    parent.appendChild(t);
    return t;
  }

  // (01) Monate: Punktsäulen, 4 Punkte breit
  function months(unit) {
    const box = root.querySelector("#c-months");
    box.innerHTML = "";
    const per = unit === "km" ? 25 : 1;
    const vals = byMonth.map((l) => (unit === "km" ? l.reduce((a, t) => a + t.km, 0) : l.length));
    const n = vals.map((v) => Math.round(v / per));
    const cols = unit === "km" ? 4 : 1, gap = 9, rows = Math.max(...n.map((v) => Math.ceil(v / cols)), 4);
    const colW = 74, H = Math.max(rows * gap + 40, 120), s = svg(12 * colW, H);
    byMonth.forEach((list, m) => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "col");
      const x0 = m * colW + colW / 2 - ((cols - 1) * gap) / 2;
      for (let k = 0; k < n[m]; k++) dot(g, x0 + (k % cols) * gap, H - 30 - Math.floor(k / cols) * gap, unit === "km" ? 3.2 : 4.2, { delay: k * 6 + m * 30 });
      if (!n[m]) dot(g, m * colW + colW / 2, H - 30, 2, { fill: false });
      textEl(g, m * colW + colW / 2, H - 8, MONTHS[m]);
      if (vals[m]) textEl(g, m * colW + colW / 2, H - 38 - Math.ceil(n[m] / cols) * gap, unit === "km" ? nf(vals[m]) : String(vals[m]), "val");
      const hit = document.createElementNS(NS, "rect");
      hit.setAttribute("x", m * colW); hit.setAttribute("y", 0); hit.setAttribute("width", colW); hit.setAttribute("height", H); hit.setAttribute("class", "hit");
      g.appendChild(hit);
      g.addEventListener("pointerenter", () => {
        root.querySelector("#cap-months").innerHTML = list.length ? `<b>${MONTHS[m]}</b> · ${list.map(tripLine).join(" · ")}` : `<b>${MONTHS[m]}</b> · keine Fernverkehrsfahrt`;
        s.classList.add("focus"); g.classList.add("on");
      });
      g.addEventListener("pointerleave", () => { s.classList.remove("focus"); g.classList.remove("on"); });
      s.appendChild(g);
    });
    box.appendChild(s);
    requestAnimationFrame(() => box.closest(".s-sec").classList.contains("in") && box.classList.add("in"));
  }
  root.querySelectorAll("[data-unit]").forEach((b) => b.addEventListener("click", () => {
    root.querySelectorAll("[data-unit]").forEach((x) => x.classList.toggle("on", x === b));
    months(b.dataset.unit);
  }));
  months("km");

  // (02) Uhr: 24 Stunden, jede Fahrt ein gepunkteter Bogen von Abfahrt bis Ankunft
  {
    const S = 420, c = S / 2, s = svg(S, S);
    for (let h = 0; h < 24; h++) {
      const a = (h / 24) * Math.PI * 2 - Math.PI / 2;
      dot(s, c + Math.cos(a) * 196, c + Math.sin(a) * 196, h % 6 === 0 ? 3 : 1.6, { delay: h * 15 });
      if (h % 3 === 0) textEl(s, c + Math.cos(a) * 178, c + Math.sin(a) * 178 + 4, String(h).padStart(2, "0"));
    }
    trips.forEach((t, i) => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "ring");
      const r = 52 + i * 7.4;
      const a0 = toMin(t.p.abfahrt), a1 = a0 + t.minutes;
      for (let m = a0; m <= a1; m += 10) {
        const a = (m / 1440) * Math.PI * 2 - Math.PI / 2;
        dot(g, c + Math.cos(a) * r, c + Math.sin(a) * r, 2.1, { delay: 300 + i * 40 + (m - a0) / 4 });
      }
      g.addEventListener("pointerenter", (e) => {
        root.querySelector("#cap-clock").innerHTML = `<b>${tripLine(t)}</b> · ${t.p.abfahrt}–${t.p.ankunft} · ${hm(t.minutes)}`;
        s.classList.add("focus"); g.classList.add("on");
      });
      g.addEventListener("pointerleave", () => { s.classList.remove("focus"); g.classList.remove("on"); });
      s.appendChild(g);
    });
    textEl(s, c, c - 4, `${nf(hours)} h`, "big");
    textEl(s, c, c + 16, "im Zug", "lbl");
    root.querySelector("#c-clock").appendChild(s);
    // Wochentage
    const w = svg(300, 150);
    const max = Math.max(...byDay.map((l) => l.length));
    byDay.forEach((list, d) => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "col");
      for (let k = 0; k < list.length; k++) dot(g, 22 + d * 42, 118 - k * 16, 6, { delay: d * 60 + k * 50 });
      textEl(g, 22 + d * 42, 142, WEEK[d]);
      const hit = document.createElementNS(NS, "rect");
      hit.setAttribute("x", d * 42); hit.setAttribute("y", 0); hit.setAttribute("width", 42); hit.setAttribute("height", 150); hit.setAttribute("class", "hit");
      g.appendChild(hit);
      g.addEventListener("pointerenter", () => {
        root.querySelector("#cap-clock").innerHTML = `<b>${WEEK[d]}</b> · ${list.length} Fahrten${list.length ? " · " + list.map(tripLine).join(" · ") : ""}`;
        w.classList.add("focus"); g.classList.add("on");
      });
      g.addEventListener("pointerleave", () => { w.classList.remove("focus"); g.classList.remove("on"); });
      w.appendChild(g);
    });
    void max;
    root.querySelector("#c-week").appendChild(w);
  }

  // Zeilen aus Punkten (Bahnhöfe, Strecken, Fahrten, Züge, Tempo)
  function rows(sel, items, { per = 1, r = 4.2, gap = 12, max = 64 } = {}) {
    const box = root.querySelector(sel);
    items.forEach((it, i) => {
      const row = document.createElement("div");
      row.className = "row" + (it.click ? " link" : "");
      row.tabIndex = 0;
      const n = Math.min(max, Math.round(it.v / per));
      const s = svg(Math.max(1, n) * gap + 4, 2 * r + 4);
      for (let k = 0; k < n; k++) dot(s, r + 2 + k * gap, r + 2, r, { delay: i * 60 + k * 18 });
      row.innerHTML = `<span class="r-name">${it.name}</span><span class="r-dots"></span><span class="r-val mono">${it.label}</span>`;
      row.querySelector(".r-dots").appendChild(s);
      if (it.tip) {
        row.addEventListener("pointermove", (e) => showTip(e, it.tip));
        row.addEventListener("pointerleave", hideTip);
      }
      if (it.click) { row.addEventListener("click", it.click); row.addEventListener("keydown", (e) => e.key === "Enter" && it.click()); }
      box.appendChild(row);
    });
  }
  rows("#c-stations", topStations.map((s) => ({
    name: s.name, v: s.visits, label: `${s.visits}×`,
    tip: `<b>${s.name}</b><span>${trips.filter((t) => t.p.halte.includes(s.key)).length} Fahrten halten hier${s.terminal ? " · Klick: auf der Karte öffnen" : ""}</span>`,
    click: s.terminal ? () => onStation(s.key) : null,
  })));
  rows("#c-routes", routes.slice(0, 7).map((rt) => ({
    name: `${rt.a} ⇄ ${rt.b}`, v: rt.list.length, label: `${rt.list.length}×`, r: 6,
    tip: `<b>${rt.a} ⇄ ${rt.b}</b><span>${rt.list.map((t) => t.p.datum.slice(0, 6)).join(" · ")}</span>`,
  })), { r: 6, gap: 17 });
  rows("#c-trips", trips.slice().sort((a, b) => b.km - a.km).map((t) => ({
    name: `${nice(t.p.start)} → ${nice(t.p.ziel)}`, v: t.km, label: `${nf(t.km)} km`,
    tip: `<b>${tripLine(t)}</b><span>${t.p.abfahrt}–${t.p.ankunft} · ${t.p.zuege} · Klick: auf der Karte abspielen</span>`,
    click: () => onTrip(t.no),
  })), { per: 20, r: 3, gap: 8.5 });
  rows("#c-trains", trains.map(([typ, n]) => ({ name: typ, v: n, label: `${n}×`, tip: `<b>${typ}</b><span>${n} Zugnummern in deinen Fahrten</span>` })), { r: 6, gap: 17 });
  rows("#c-speed", trips.map((t) => ({ t, v: t.km / (t.minutes / 60) })).sort((a, b) => b.v - a.v).map(({ t, v }) => ({
    name: `${nice(t.p.start)} → ${nice(t.p.ziel)}`, v, label: `${nf(v)} km/h`,
    tip: `<b>${tripLine(t)}</b><span>${hm(t.minutes)} · ${t.p.zuege}</span>`,
  })), { per: 5, r: 3, gap: 8.5 });

  // (06) Vergleiche als Punktfelder
  function field(sel, total, filled, cols, r = 4.6, gap = 13) {
    const rowsN = Math.ceil(total / cols), s = svg(cols * gap + 4, rowsN * gap + 4);
    for (let k = 0; k < total; k++) dot(s, r + 2 + (k % cols) * gap, r + 2 + Math.floor(k / cols) * gap, k < filled ? r : r * 0.45, { delay: k < filled ? k * 25 : 300 + k * 2, cls: k < filled ? "" : "faint" });
    root.querySelector(sel).appendChild(s);
  }
  field("#c-earth", 100, Math.round((totalKm / EARTH_KM) * 100), 10);
  field("#c-moon", 400, Math.round((totalKm / MOON_KM) * 400), 20, 3.2, 9);
  {
    const s = svg(20 * 13 + 4, 9 * 13 + 30), train = Math.max(1, Math.round(hours / 10)), walk = Math.round(walkH / 10);
    for (let k = 0; k < walk; k++) dot(s, 6 + (k % 20) * 13, 6 + Math.floor(k / 20) * 13, 4, { delay: k * 8, cls: "faint2" });
    for (let k = 0; k < train; k++) dot(s, 6 + k * 13, 6, 4.6, { delay: k * 120 });
    root.querySelector("#c-walk").appendChild(s);
  }

  // ---------------- Animationen beim Scrollen und Hochzählen ----------------
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.querySelectorAll(".chart").forEach((c) => c.classList.add("in"));
    e.target.querySelectorAll("[data-count]").forEach((n) => countUp(n));
    io.unobserve(e.target);
  }), { threshold: 0.2 });
  root.querySelectorAll(".s-sec, .s-big, .s-end").forEach((x) => io.observe(x));
  function countUp(n) {
    const v = Number(n.dataset.count), t0 = performance.now(), dur = 1600;
    const step = (now) => {
      const k = clamp((now - t0) / dur, 0, 1), e = 1 - (1 - k) ** 3;
      n.textContent = nf(v * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  root.querySelectorAll(".s-circle").forEach((c) => {
    c.addEventListener("pointerenter", () => c.classList.add("on"));
    c.addEventListener("pointerleave", () => c.classList.remove("on"));
  });

  // ---------------- Hero: Streckennetz als Punktraster, dreht sich ----------------
  const net = root.querySelector("#s-net");
  const ht = new Halftone(net, { cell: LOW ? 7 : 5, maxDpr: LOW ? 1 : 2 });
  let lastNet = 0;
  let cx = 0, cy = 0, scale = 1;
  {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of trips) { x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]); }
    cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; scale = 1 / Math.max(x1 - x0, y1 - y0);
  }
  let mouse = 0, angle = 0, visible = true, running = false;
  function sizeNet() { const r = net.parentElement.getBoundingClientRect(); ht.resize(Math.max(200, r.width), Math.max(200, r.width * 0.86)); }
  function drawNet(now) {
    if (!visible || root.hidden) { running = false; return; }
    // Lo-Fi: nur etwa 20 Bilder pro Sekunde
    if (LOW && now - lastNet < 50) { requestAnimationFrame(drawNet); return; }
    angle += (0.0025 + mouse * 0.02) * (LOW ? 2.5 : 1);
    lastNet = now;
    const W = ht.W, H = ht.H, tilt = 1.0;
    const P = (x, y) => {
      const u = (x - cx) * scale, v = (y - cy) * scale;
      const xr = u * Math.cos(angle) - v * Math.sin(angle), yr = u * Math.sin(angle) + v * Math.cos(angle);
      const depth = 2.2 + yr * Math.sin(tilt);
      return [W / 2 + (xr * W * 1.55) / depth, H * 0.52 - (yr * Math.cos(tilt) * W * 1.55) / depth];
    };
    ht.render((b) => {
      // Boden: ein leichtes Punktfeld unter dem Netz, dreht mit
      b.fillStyle = "rgb(238,238,238)";
      b.beginPath();
      [[-0.55, -0.55], [0.55, -0.55], [0.55, 0.55], [-0.55, 0.55]].forEach(([u, v], i) => { const [X, Y] = P(cx + u / scale, cy + v / scale); i ? b.lineTo(X, Y) : b.moveTo(X, Y); });
      b.fill();
      b.strokeStyle = "#000"; b.lineWidth = 3.4; b.lineJoin = b.lineCap = "round";
      b.beginPath();
      for (const t of trips) { t.pts.forEach(([x, y], i) => { if (i % 2 && i !== t.pts.length - 1) return; const [X, Y] = P(x, y); i ? b.lineTo(X, Y) : b.moveTo(X, Y); }); }
      b.stroke();
      for (const s of stations.values()) { const [X, Y] = P(...s.w); b.fillStyle = s.terminal ? "#000" : "#555"; b.beginPath(); b.arc(X, Y, 2.5 + Math.sqrt(s.visits) * 2, 0, 7); b.fill(); }
    }, { noise: LOW ? 0 : 0.1, time: now / 1000 });
    requestAnimationFrame(drawNet);
  }
  const startNet = () => { if (!running) { running = true; requestAnimationFrame(drawNet); } };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) startNet(); }).observe(net);
  // Maus oder Finger dreht das Netz
  net.parentElement.addEventListener("pointermove", (e) => { const r = net.getBoundingClientRect(); mouse = ((e.clientX - r.left) / r.width - 0.5) * 2; });
  net.parentElement.style.touchAction = "pan-y";
  net.parentElement.addEventListener("pointerleave", () => (mouse = 0));
  addEventListener("resize", sizeNet);
  root.querySelector("#s-to-map").addEventListener("click", () => onStation(null));

  return {
    show() { sizeNet(); startNet(); },
  };
}
