// Tab "Zahlen": alle Kennzahlen aus deinen Fahrten als klare, animierte und interaktive Diagramme (schwarz-weiß).
import { nice, nf, hm, EARTH_KM, MOON_KM, WALK_KMH } from "./data.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const WEEK = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const NS = "http://www.w3.org/2000/svg";
const short = (s) => nice(s).replace(/ (Hbf|Europe|Südkreuz)$/, "").replace(" (Main)", "");

export function createStats(data, root, { onStation, onTrip }) {
  const { trips, stations, totalKm, totalMin } = data;
  const hours = totalMin / 60, kmh = totalKm / hours;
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
  const tripLine = (t) => `${t.p.datum.slice(0, 6)} ${nice(t.p.start)} → ${nice(t.p.ziel)} · ${nf(t.km)} km`;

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
        <h1 class="s-h1">Mein Bahnjahr<br><span class="g">in Zahlen.</span></h1>
        <div class="s-meta mono"><span>${trips.length} Fahrten · 2026</span><span>[ Bordbistro ]</span><span>Scrollen ↓</span></div>
      </div>
      <div class="s-hero-art" id="s-net-wrap"><svg id="s-net" aria-label="Mein Streckennetz, kippt mit der Maus"></svg><p class="mono s-art-cap">Mein Streckennetz · Maus bewegen</p></div>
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
      <p class="s-cap mono" id="cap-months">Fahre über einen Monat.</p>`)}

    ${sec(2, "Uhrzeit", "Wann", "ich unterwegs bin.", `
      <div class="two"><div class="chart" id="c-clock"></div><div><div class="chart" id="c-week"></div><p class="s-cap mono" id="cap-clock">Fahre über einen Bogen: jede Fahrt läuft von Abfahrt bis Ankunft.</p></div></div>`,
      `Früheste Abfahrt ${earliest.p.abfahrt} Uhr (${earliest.p.datum.slice(0, 6)}, ${nice(earliest.p.start)}).`)}

    ${sec(3, "Bahnhöfe", "Wo", "ich am meisten war.", `<div class="rows" id="c-stations"></div>`, "Besuche zählen Start, Ziel und Halte. Klick auf einen großen Bahnhof öffnet ihn auf der Karte.")}

    ${sec(4, "Strecken", "Welche Strecken", "ich immer wieder fahre.", `<div class="rows" id="c-routes"></div>`, "Hin und zurück zählen zusammen.")}

    ${sec(5, "Fahrten", "Weit, weiter,", `${nf(longest.km)} Kilometer.`, `<div class="rows" id="c-trips"></div>`, `Alle Fahrten nach Länge, Klick spielt sie auf der Karte ab. Die kürzeste: ${nice(shortest.p.start)} → ${nice(shortest.p.ziel)}, ${nf(shortest.km)} km.`)}

    ${sec(6, "Vergleich", "Einmal um die Erde,", "zum Mond und zu Fuß.", `
      <div class="cmp">
        <div class="cmp-box"><p class="mono">Erdumfang ${nf(EARTH_KM)} km</p><div class="ring" data-p="${totalKm / EARTH_KM}"></div><p class="cmp-v"><b>${nf((totalKm / EARTH_KM) * 100, 1)} %</b> einmal um die Erde</p></div>
        <div class="cmp-box"><p class="mono">Bis zum Mond ${nf(MOON_KM)} km</p><div class="ring" data-p="${totalKm / MOON_KM}"></div><p class="cmp-v"><b>${nf((totalKm / MOON_KM) * 100, 1)} %</b> des Wegs zum Mond</p></div>
        <div class="cmp-box"><p class="mono">Zu Fuß mit ${WALK_KMH} km/h</p>
          <div class="vs"><div class="vs-row"><span>Zug</span><i style="--w:${hours / walkH}"></i><b>${nf(hours)} h</b></div><div class="vs-row walk"><span>zu Fuß</span><i style="--w:1"></i><b>${nf(walkH)} h</b></div></div>
          <p class="cmp-v"><b>${nf(walkH / 24)} Tage</b> Tag und Nacht laufen statt ${nf(hours)} Stunden Zug</p></div>
      </div>`)}

    ${sec(7, "Züge", "Womit", "ich gefahren bin.", `<div class="rows" id="c-trains"></div>`, "Gezählt sind die Zugnummern aus den Fahrten (mit Umstiegen mehrere je Fahrt).")}

    ${sec(8, "Tempo", "Wie schnell", "jede Fahrt war.", `<div class="rows" id="c-speed"></div>`, "Strecke durch Fahrzeit laut Fahrplan, inklusive Halte.")}

    <section class="s-end"><h2 class="s-title">Lust auf die Strecke?<br><span class="g">Ab auf die Karte.</span></h2><button type="button" class="pill dark" id="s-to-map">Zur Karte →</button></section>`;

  const tip = document.getElementById("tip");
  const showTip = (e, html) => { tip.hidden = false; tip.innerHTML = html; tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`; };
  const hideTip = () => (tip.hidden = true);
  const svg = (w, h, cls = "") => { const s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", `0 0 ${w} ${h}`); s.setAttribute("class", "chart-svg " + cls); return s; };
  const node = (parent, tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    parent.appendChild(e);
    return e;
  };

  // (01) Monate: Säulen, die beim Hineinscrollen wachsen
  function months(unit) {
    const box = root.querySelector("#c-months");
    box.innerHTML = "";
    const vals = byMonth.map((l) => (unit === "km" ? l.reduce((a, t) => a + t.km, 0) : l.length));
    const max = Math.max(...vals), colW = 70, H = 260, s = svg(12 * colW, H, "bars");
    byMonth.forEach((list, m) => {
      const g = node(s, "g", { class: "col" });
      const h = vals[m] ? 14 + (H - 70) * (vals[m] / max) : 0, x = m * colW + 14, w = colW - 28;
      node(g, "rect", { x, y: H - 30 - (H - 70), width: w, height: H - 70, rx: 8, class: "track" });
      if (h) node(g, "rect", { x, y: H - 30 - h, width: w, height: h, rx: 8, class: "bar", style: `--d:${m * 50}ms` });
      node(g, "text", { x: m * colW + colW / 2, y: H - 8, class: "lbl", "text-anchor": "middle" }, MONTHS[m]);
      if (vals[m]) node(g, "text", { x: m * colW + colW / 2, y: H - 38 - h, class: "val", "text-anchor": "middle", style: `--d:${m * 50 + 400}ms` }, unit === "km" ? nf(vals[m]) : String(vals[m]));
      node(g, "rect", { x: m * colW, y: 0, width: colW, height: H, class: "hit" });
      g.addEventListener("pointerenter", () => {
        root.querySelector("#cap-months").innerHTML = list.length ? `<b>${MONTHS[m]}</b> · ${list.map(tripLine).join(" · ")}` : `<b>${MONTHS[m]}</b> · keine Fernverkehrsfahrt`;
        s.classList.add("focus"); g.classList.add("on");
      });
      g.addEventListener("pointerleave", () => { s.classList.remove("focus"); g.classList.remove("on"); });
    });
    box.appendChild(s);
    if (box.closest(".s-sec").classList.contains("in")) requestAnimationFrame(() => box.classList.add("in"));
  }
  root.querySelectorAll("[data-unit]").forEach((b) => b.addEventListener("click", () => {
    root.querySelectorAll("[data-unit]").forEach((x) => x.classList.toggle("on", x === b));
    root.querySelector("#c-months").classList.remove("in");
    months(b.dataset.unit);
  }));
  months("km");

  // (02) 24-Stunden-Uhr: jede Fahrt ein Bogen von Abfahrt bis Ankunft, dazu die Wochentage
  {
    const S = 420, c = S / 2, s = svg(S, S, "clock");
    const arc = (r, m0, m1) => {
      const a0 = (m0 / 1440) * Math.PI * 2 - Math.PI / 2, a1 = (m1 / 1440) * Math.PI * 2 - Math.PI / 2;
      return `M${c + Math.cos(a0) * r} ${c + Math.sin(a0) * r}A${r} ${r} 0 ${m1 - m0 > 720 ? 1 : 0} 1 ${c + Math.cos(a1) * r} ${c + Math.sin(a1) * r}`;
    };
    node(s, "circle", { cx: c, cy: c, r: 196, class: "dial" });
    for (let h = 0; h < 24; h++) {
      const a = (h / 24) * Math.PI * 2 - Math.PI / 2, r0 = h % 6 === 0 ? 184 : 190;
      node(s, "line", { x1: c + Math.cos(a) * r0, y1: c + Math.sin(a) * r0, x2: c + Math.cos(a) * 196, y2: c + Math.sin(a) * 196, class: "tick" });
      if (h % 3 === 0) node(s, "text", { x: c + Math.cos(a) * 168, y: c + Math.sin(a) * 168 + 4, class: "lbl", "text-anchor": "middle" }, String(h).padStart(2, "0"));
    }
    trips.forEach((t, i) => {
      const r = 52 + i * 7.2, a0 = toMin(t.p.abfahrt);
      const p = node(s, "path", { d: arc(r, a0, a0 + t.minutes), class: "arc", style: `--d:${300 + i * 60}ms`, pathLength: 1 });
      p.addEventListener("pointerenter", () => {
        root.querySelector("#cap-clock").innerHTML = `<b>${tripLine(t)}</b> · ${t.p.abfahrt}–${t.p.ankunft} · ${hm(t.minutes)}`;
        s.classList.add("focus"); p.classList.add("on");
      });
      p.addEventListener("pointerleave", () => { s.classList.remove("focus"); p.classList.remove("on"); });
      p.addEventListener("click", () => onTrip(t.no));
    });
    node(s, "text", { x: c, y: c, class: "big", "text-anchor": "middle" }, `${nf(hours)} h`);
    node(s, "text", { x: c, y: c + 20, class: "lbl", "text-anchor": "middle" }, "im Zug");
    root.querySelector("#c-clock").appendChild(s);
    const max = Math.max(...byDay.map((l) => l.length)), w = svg(320, 200, "bars");
    byDay.forEach((list, d) => {
      const g = node(w, "g", { class: "col" });
      const h = list.length ? 10 + 140 * (list.length / max) : 0, x = d * 45 + 8;
      node(g, "rect", { x, y: 20, width: 30, height: 150, rx: 8, class: "track" });
      if (h) node(g, "rect", { x, y: 170 - h, width: 30, height: h, rx: 8, class: "bar", style: `--d:${d * 60}ms` });
      node(g, "text", { x: x + 15, y: 192, class: "lbl", "text-anchor": "middle" }, WEEK[d]);
      if (list.length) node(g, "text", { x: x + 15, y: 162 - h, class: "val", "text-anchor": "middle", style: `--d:${d * 60 + 400}ms` }, String(list.length));
      node(g, "rect", { x: d * 45, y: 0, width: 45, height: 200, class: "hit" });
      g.addEventListener("pointerenter", () => {
        root.querySelector("#cap-clock").innerHTML = `<b>${WEEK[d]}</b> · ${list.length} Fahrten${list.length ? " · " + list.map(tripLine).join(" · ") : ""}`;
        w.classList.add("focus"); g.classList.add("on");
      });
      g.addEventListener("pointerleave", () => { w.classList.remove("focus"); g.classList.remove("on"); });
    });
    root.querySelector("#c-week").appendChild(w);
  }

  // Zeilen mit Balken (Bahnhöfe, Strecken, Fahrten, Züge, Tempo)
  function rows(sel, items) {
    const box = root.querySelector(sel), max = Math.max(...items.map((x) => x.v));
    items.forEach((it, i) => {
      const row = document.createElement(it.click ? "button" : "div");
      row.className = "row" + (it.click ? " link" : "");
      if (!it.click) row.tabIndex = 0;
      row.style.setProperty("--w", it.v / max);
      row.style.setProperty("--d", `${i * 45}ms`);
      row.innerHTML = `<span class="r-name">${it.name}</span><span class="r-bar"><i></i></span><span class="r-val mono">${it.label}</span>${it.click ? '<span class="r-go">▸</span>' : ""}`;
      if (it.tip) { row.addEventListener("pointermove", (e) => showTip(e, it.tip)); row.addEventListener("pointerleave", hideTip); }
      if (it.click) row.addEventListener("click", () => { hideTip(); it.click(); });
      box.appendChild(row);
    });
  }
  rows("#c-stations", topStations.map((s) => ({
    name: s.name, v: s.visits, label: `${s.visits}×`,
    tip: `<b>${s.name}</b><span>${trips.filter((t) => t.p.halte.includes(s.key)).length} Fahrten halten hier</span>`,
    click: s.terminal ? () => onStation(s.key) : null,
  })));
  rows("#c-routes", routes.slice(0, 7).map((rt) => ({
    name: `${short(rt.list[0].p.start)} ⇄ ${short(rt.list[0].p.ziel)}`, v: rt.list.length, label: `${rt.list.length}×`,
    tip: `<b>${rt.a} ⇄ ${rt.b}</b><span>${rt.list.map((t) => t.p.datum.slice(0, 6)).join(" · ")}</span>`,
    click: () => onTrip(rt.list[0].no),
  })));
  rows("#c-trips", trips.slice().sort((a, b) => b.km - a.km).map((t) => ({
    name: `${short(t.p.start)} → ${short(t.p.ziel)} <em>${t.p.datum.slice(0, 6)}</em>`, v: t.km, label: `${nf(t.km)} km`,
    tip: `<b>${tripLine(t)}</b><span>${t.p.abfahrt}–${t.p.ankunft} · ${t.p.zuege}</span>`, click: () => onTrip(t.no),
  })));
  rows("#c-trains", trains.map(([typ, n]) => ({ name: typ, v: n, label: `${n}×`, tip: `<b>${typ}</b><span>${n} Zugnummern in deinen Fahrten</span>` })));
  rows("#c-speed", trips.map((t) => ({ t, v: t.km / (t.minutes / 60) })).sort((a, b) => b.v - a.v).map(({ t, v }) => ({
    name: `${short(t.p.start)} → ${short(t.p.ziel)} <em>${t.p.datum.slice(0, 6)}</em>`, v, label: `${nf(v)} km/h`,
    tip: `<b>${tripLine(t)}</b><span>${hm(t.minutes)} · ${t.p.zuege}</span>`, click: () => onTrip(t.no),
  })));

  // (06) Ringe für Erde und Mond
  root.querySelectorAll(".ring").forEach((r) => {
    const p = Number(r.dataset.p), s = svg(200, 200, "ring-svg");
    node(s, "circle", { cx: 100, cy: 100, r: 84, class: "r-track" });
    node(s, "circle", { cx: 100, cy: 100, r: 84, class: "r-fill", pathLength: 1, style: `--p:${clamp(p, 0.004, 1)}`, transform: "rotate(-90 100 100)" });
    node(s, "text", { x: 100, y: 108, class: "big", "text-anchor": "middle" }, `${nf(p * 100, 1)} %`);
    r.appendChild(s);
  });

  // ---------------- beim Scrollen: Sektionen einblenden, Diagramme wachsen, Zahlen zählen hoch ----------------
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.querySelectorAll(".chart").forEach((c) => c.classList.add("in"));
    e.target.querySelectorAll("[data-count]").forEach((n) => countUp(n));
    io.unobserve(e.target);
  }), { threshold: 0.18 });
  root.querySelectorAll(".s-sec, .s-big, .s-end").forEach((x) => io.observe(x));
  function countUp(n) {
    const v = Number(n.dataset.count), t0 = performance.now(), dur = 1600;
    const step = (now) => {
      const k = clamp((now - t0) / dur, 0, 1);
      n.textContent = nf(v * (1 - (1 - k) ** 3));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  root.querySelectorAll(".s-circle").forEach((c) => {
    c.addEventListener("pointerenter", () => c.classList.add("on"));
    c.addEventListener("pointerleave", () => c.classList.remove("on"));
  });

  // ---------------- Kopf: Streckennetz zeichnet sich und kippt mit der Maus ----------------
  {
    const net = root.querySelector("#s-net"), wrap = root.querySelector("#s-net-wrap");
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of trips) { x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]); }
    const sc = 560 / Math.max(x1 - x0, y1 - y0), Wv = (x1 - x0) * sc + 40, Hv = (y1 - y0) * sc + 40;
    const P = ([x, y]) => `${((x - x0) * sc + 20).toFixed(1)},${((y1 - y) * sc + 20).toFixed(1)}`;
    net.setAttribute("viewBox", `0 0 ${Wv.toFixed(0)} ${Hv.toFixed(0)}`);
    trips.forEach((t, i) => {
      const pts = t.pts.filter((_, k) => k % 3 === 0 || k === t.pts.length - 1).map(P).join(" ");
      node(net, "polyline", { points: pts, class: "n-line", pathLength: 1, style: `--d:${200 + i * 120}ms` });
    });
    for (const s of stations.values()) {
      const [cx, cy] = P(s.w).split(",");
      node(net, "circle", { cx, cy, r: (2 + Math.sqrt(s.visits) * 1.8).toFixed(1), class: s.terminal ? "n-st big" : "n-st" });
      if (s.terminal && s.visits >= 4) node(net, "text", { x: Number(cx) + 9, y: Number(cy) + 4, class: "n-lbl" }, short(s.key));
    }
    wrap.addEventListener("pointermove", (e) => {
      const r = wrap.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width - 0.5, my = (e.clientY - r.top) / r.height - 0.5;
      net.style.transform = `perspective(900px) rotateX(${32 - my * 18}deg) rotateZ(${-8 + mx * 16}deg)`;
    });
    wrap.addEventListener("pointerleave", () => (net.style.transform = ""));
  }
  root.querySelector("#s-to-map").addEventListener("click", () => onStation(null));

  return { show() {} };
}
