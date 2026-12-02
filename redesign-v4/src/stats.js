// Tab "Stats": eine Statistik pro Bildschirm. Die Seite rastet Folie für Folie ein; jede Folie hat eine große
// Aussage und genau eine Grafik, die beim Ankommen startet und auf Zeiger und Klick reagiert.
import { nice, nf, hm, EARTH_KM, MOON_KM, WALK_KMH } from "./data.js";
import { scramble } from "./cursor.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const MONTHS_LONG = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const NS = "http://www.w3.org/2000/svg";
const short = (s) => nice(s).replace(/ (Hbf|Europe|Südkreuz)$/, "").replace(" (Main)", "");
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const TOUCH = matchMedia("(pointer: coarse)").matches;
const KLICK = TOUCH ? "Tippen" : "Klick";

export function createStats(data, root, { onStation, onTrip }) {
  const { trips, stations, totalKm, totalMin } = data;
  const hours = totalMin / 60, walkH = totalKm / WALK_KMH;
  const byKm = trips.slice().sort((a, b) => b.km - a.km);
  const longest = byKm[0], shortest = byKm[byKm.length - 1];
  const earliest = trips.reduce((a, t) => (toMin(t.p.abfahrt) < toMin(a.p.abfahrt) ? t : a), trips[0]);
  const monthKm = MONTHS.map((_, m) => trips.filter((t) => new Date(t.t0).getMonth() === m).reduce((a, t) => a + t.km, 0));
  const monthN = MONTHS.map((_, m) => trips.filter((t) => new Date(t.t0).getMonth() === m).length);
  const topM = monthKm.indexOf(Math.max(...monthKm)), emptyM = monthKm.filter((v) => !v).length;
  const top = [...stations.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)).slice(0, 6);
  // häufigste Strecke (hin und zurück zusammen)
  const pair = (t) => [t.p.start, t.p.ziel].sort().join("|");
  const pairs = new Map();
  trips.forEach((t) => pairs.set(pair(t), (pairs.get(pair(t)) || 0) + 1));
  const [topPair, topPairN] = [...pairs.entries()].sort((a, b) => b[1] - a[1])[0];
  const [pa, pb] = topPair.split("|");
  const pairTrips = trips.filter((t) => pair(t) === topPair);
  // Züge: jede Zugnummer einer Fahrt
  const trains = trips.flatMap((t) => t.p.zuege.split(/[,/]/).map((z) => z.trim()).filter(Boolean).map((z) => ({ z, typ: z.split(" ")[0], t })));
  const typN = new Map();
  trains.forEach((x) => typN.set(x.typ, (typN.get(x.typ) || 0) + 1));
  const typs = [...typN.entries()].sort((a, b) => b[1] - a[1]);
  const TYP_NAME = { RJ: "Railjet", TGV: "TGV", ICE: "ICE", IC: "Intercity", EC: "Eurocity" };
  const tripLine = (t) => `${t.p.datum.slice(0, 6)} ${short(t.p.start)} → ${short(t.p.ziel)} · ${nf(t.km)} km`;

  const slides = [
    { id: "start", nav: "Start" },
    { id: "erde", nav: "Erde", dark: true },
    { id: "pendeln", nav: "Pendeln" },
    { id: "bahnhof", nav: "Bahnhöfe", rev: true },
    { id: "weit", nav: "Weiteste" },
    { id: "frueh", nav: "Früh", rev: true },
    { id: "monate", nav: "Monate" },
    { id: "zeit", nav: "Zeit", dark: true },
    { id: "zuege", nav: "Züge", rev: true },
    { id: "ende", nav: "Karte" },
  ];
  const kick = (i, txt) => `<p class="k mono"><span>(${String(i + 1).padStart(2, "0")})</span>${txt}</p>`;

  root.innerHTML = `
  <nav class="s-nav" aria-label="Folien">${slides.map((s, i) => `<button type="button" data-go="${i}" aria-label="${s.nav}"><i></i><span class="mono">${s.nav}</span></button>`).join("")}</nav>

  <section class="sl hero" data-i="0">
    <div class="sl-in">
      <div class="t">
        ${kick(0, "Mein Bahnjahr 2026")}
        <h1 class="mega"><b data-count="${totalKm}">0</b><small>km</small></h1>
        <p class="h">${trips.length} Fahrten,<br><span class="g">${stations.size} Bahnhöfe.</span></p>
        <p class="hint mono">Scrollen <i>↓</i></p>
      </div>
      <div class="v" id="s-net-wrap"><svg id="s-net" aria-label="Mein Streckennetz, kippt mit der Maus"></svg></div>
    </div>
  </section>

  <section class="sl dark" data-i="1">
    <div class="sl-in">
      <div class="t">
        ${kick(1, "Vergleich")}
        <h2 class="h">Einmal um<br>die Erde?</h2>
        <p class="h2 g" id="erde-txt">Geschafft: ${nf((totalKm / EARTH_KM) * 100, 1)} %.</p>
        <div class="seg mono" role="group" aria-label="Vergleich"><button type="button" class="on" data-ring="erde">Erde</button><button type="button" data-ring="mond">Mond</button></div>
      </div>
      <div class="v"><div id="ring"></div></div>
    </div>
  </section>

  <section class="sl" data-i="2">
    <div class="sl-in">
      <div class="t">
        ${kick(2, "Strecken")}
        <p class="mega"><b>${topPairN}</b><small>von ${trips.length}</small></p>
        <h2 class="h">Fahrten:<br><span class="g">${short(pa)} ⇄ ${short(pb)}.</span></h2>
        <p class="n mono" id="cap-pend">Jede Säule ist eine Fahrt, so hoch wie lang. ${KLICK}: mitfahren.</p>
      </div>
      <div class="v"><div id="c-pend"></div></div>
    </div>
  </section>

  <section class="sl rev" data-i="3">
    <div class="sl-in">
      <div class="t">
        ${kick(3, "Bahnhöfe")}
        <p class="mega"><b>${top[0].visits}×</b></p>
        <h2 class="h">${short(top[0].key)}.<br><span class="g">Mein Bahnhof Nummer eins.</span></h2>
        <p class="n mono">Start, Ziel und jeder Halt zählen. ${TOUCH ? "Tipp" : "Klick"} auf einen großen Bahnhof öffnet ihn auf der Karte.</p>
      </div>
      <div class="v"><div class="rank" id="c-rank"></div></div>
    </div>
  </section>

  <section class="sl" data-i="4">
    <div class="sl-in">
      <div class="t">
        ${kick(4, "Weiteste Fahrt")}
        <p class="mega"><b data-count="${longest.km}" data-dec="1">0</b><small>km</small></p>
        <h2 class="h">am Stück:<br><span class="g">${short(longest.p.start)} → ${short(longest.p.ziel)}.</span></h2>
        <p class="n mono">${hm(longest.minutes)} · ${longest.p.zuege} · ${nf(longest.km / shortest.km, 1)}× so weit wie ${short(shortest.p.start)} → ${short(shortest.p.ziel)}</p>
        <button type="button" class="pill dark go" id="weit-go">Mitfahren ▸</button>
      </div>
      <div class="v"><svg id="c-weit" aria-label="Verlauf der weitesten Fahrt"></svg></div>
    </div>
  </section>

  <section class="sl rev" data-i="5">
    <div class="sl-in">
      <div class="t">
        ${kick(5, "Uhrzeit")}
        <p class="mega"><b>${earliest.p.abfahrt}</b><small>Uhr</small></p>
        <h2 class="h">früheste Abfahrt,<br><span class="g">${short(earliest.p.start)} → ${short(earliest.p.ziel)}.</span></h2>
        <p class="n mono" id="cap-clock">Jeder Bogen ist eine Fahrt, von Abfahrt bis Ankunft.</p>
      </div>
      <div class="v"><div id="c-clock"></div></div>
    </div>
  </section>

  <section class="sl" data-i="6">
    <div class="sl-in">
      <div class="t">
        ${kick(6, "Monate")}
        <h2 class="h">${MONTHS_LONG[topM]}<br><span class="g">war mein Bahnmonat.</span></h2>
        <p class="h2"><b data-count="${monthKm[topM]}">0</b> km in ${monthN[topM]} Fahrten.</p>
        <p class="n mono" id="cap-months">${emptyM} Monate ganz ohne Fernverkehr.</p>
      </div>
      <div class="v"><div id="c-months"></div></div>
    </div>
  </section>

  <section class="sl dark" data-i="7">
    <div class="sl-in">
      <div class="t">
        ${kick(7, "Zeit")}
        <p class="mega"><b data-count="${hours}">0</b><small>Stunden</small></p>
        <h2 class="h">im Zug.<br><span class="g">Zu Fuß: ${nf(walkH / 24)} Tage.</span></h2>
        <p class="n mono">Gleiche Strecke, ${nf(totalKm)} km. Ein Kästchen ist ein Tag, rund um die Uhr unterwegs. Zu Fuß mit ${WALK_KMH} km/h.</p>
        <button type="button" class="pill go" id="race-go">Nochmal ▸</button>
      </div>
      <div class="v">
        <div class="days" id="days">
          <div class="d-row"><span class="mono">Im Zug</span><b>${nf(hours / 24, 1)} Tage</b><div class="d-grid" id="d-train"></div></div>
          <div class="d-row walk"><span class="mono">Zu Fuß</span><b>${nf(walkH / 24)} Tage</b><div class="d-grid" id="d-walk"></div></div>
          <p class="d-key mono"><i></i> = 1 Tag (24 Stunden)</p>
        </div>
      </div>
    </div>
  </section>

  <section class="sl rev" data-i="8">
    <div class="sl-in">
      <div class="t">
        ${kick(8, "Züge")}
        <p class="mega"><b>${typs[0][1]}×</b><small>${typs[0][0]}</small></p>
        <h2 class="h">${trains.length} Züge,<br><span class="g">dazu ${typs.slice(1).map(([k, n]) => `${n}× ${TYP_NAME[k] || k}`).join(" und ")}.</span></h2>
        <p class="n mono" id="cap-trains">Jede Zugnummer aus meinen Fahrten. ${TOUCH ? "Tippen: mitfahren" : "Fahr drüber"}.</p>
      </div>
      <div class="v"><div class="chips" id="c-trains"></div></div>
    </div>
  </section>

  <section class="sl end" data-i="9">
    <div class="sl-in one">
      <div class="t">
        ${kick(9, "Und jetzt")}
        <h2 class="h">Genug Zahlen.<br><span class="g">Ab auf die Karte.</span></h2>
        <button type="button" class="pill dark go" id="s-to-map">Zur Karte →</button>
      </div>
    </div>
  </section>`;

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
  const $ = (s) => root.querySelector(s);
  const enterFns = new Map();
  const onEnter = (i, fn) => enterFns.set(i, fn);

  // (02) Ring: Anteil am Erdumfang bzw. am Weg zum Mond
  {
    const S = 600, c = S / 2, R = 250, s = svg(S, S, "ring");
    node(s, "circle", { cx: c, cy: c, r: R, class: "r-track" });
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2 - Math.PI / 2, r0 = k % 10 === 0 ? R + 14 : R + 7;
      node(s, "line", { x1: c + Math.cos(a) * (R + 3), y1: c + Math.sin(a) * (R + 3), x2: c + Math.cos(a) * r0, y2: c + Math.sin(a) * r0, class: "r-tick" });
    }
    const arc = node(s, "circle", { cx: c, cy: c, r: R, class: "r-arc", pathLength: 1, transform: `rotate(-90 ${c} ${c})` });
    const head = node(s, "circle", { cx: c, cy: c - R, r: 9, class: "r-head" });
    const big = node(s, "text", { x: c, y: c + 6, class: "r-big", "text-anchor": "middle" }, "");
    const sub = node(s, "text", { x: c, y: c + 44, class: "r-sub", "text-anchor": "middle" }, "");
    $("#ring").appendChild(s);
    let raf = 0;
    const show = (which) => {
      const full = which === "mond" ? MOON_KM : EARTH_KM, p = totalKm / full;
      $("#erde-txt").textContent = which === "mond" ? `Bis zum Mond: ${nf(p * 100, 1)} %.` : `Geschafft: ${nf(p * 100, 1)} %.`;
      sub.textContent = `${nf(totalKm)} von ${nf(full)} km`;
      cancelAnimationFrame(raf);
      const t0 = performance.now(), dur = reduced() ? 1 : 1500;
      const step = (now) => {
        const k = clamp((now - t0) / dur, 0, 1), e = 1 - (1 - k) ** 3, q = p * e;
        arc.style.strokeDasharray = `${Math.max(q, 0.0005)} 1`;
        const a = q * Math.PI * 2 - Math.PI / 2;
        head.setAttribute("cx", c + Math.cos(a) * R); head.setAttribute("cy", c + Math.sin(a) * R);
        big.textContent = `${nf(q * 100, 1)} %`;
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    root.querySelectorAll("[data-ring]").forEach((b) => b.addEventListener("click", () => {
      root.querySelectorAll("[data-ring]").forEach((x) => x.classList.toggle("on", x === b));
      show(b.dataset.ring);
    }));
    onEnter(1, () => show(root.querySelector("[data-ring].on").dataset.ring));
  }

  // (03) Pendeln: eine Säule pro Fahrt, die häufigste Strecke schwarz
  {
    const BW = 52, H = 440, s = svg(trips.length * BW, H + 40, "pend");
    trips.forEach((t, i) => {
      const g = node(s, "g", { class: "col" + (pair(t) === topPair ? " hi" : "") });
      const h = 24 + (H - 40) * (t.km / longest.km), x = i * BW + 8;
      node(g, "rect", { x, y: H - h, width: BW - 16, height: h, rx: 3, class: "bar", style: `--d:${i * 45}ms` });
      node(g, "text", { x: x + (BW - 16) / 2, y: H + 22, class: "lbl", "text-anchor": "middle" }, t.p.datum.slice(3, 5));
      node(g, "rect", { x: i * BW, y: 0, width: BW, height: H + 40, class: "hit" });
      g.addEventListener("pointermove", (e) => showTip(e, `<b>${tripLine(t)}</b><span>${t.p.abfahrt}–${t.p.ankunft} · ${KLICK}: mitfahren</span>`));
      g.addEventListener("pointerenter", () => { s.classList.add("focus"); g.classList.add("on"); });
      g.addEventListener("pointerleave", () => { hideTip(); s.classList.remove("focus"); g.classList.remove("on"); });
      g.addEventListener("click", () => { hideTip(); onTrip(t.no); });
    });
    node(s, "line", { x1: 0, y1: H + 0.5, x2: trips.length * BW, y2: H + 0.5, class: "base" });
    $("#c-pend").appendChild(s);
  }

  // (04) Bahnhöfe: Rangliste als Typografie, Schriftgröße nach Besuchen
  {
    const box = $("#c-rank"), max = top[0].visits;
    top.forEach((st, i) => {
      const b = document.createElement(st.terminal ? "button" : "div");
      b.className = "rk" + (st.terminal ? " link" : "");
      if (st.terminal) b.type = "button";
      b.style.setProperty("--s", Math.sqrt(st.visits / max));
      b.style.setProperty("--d", `${i * 80}ms`);
      b.innerHTML = `<span class="rk-n">${short(st.key)}</span><span class="rk-v mono">${st.visits}×</span>`;
      if (st.terminal) b.addEventListener("click", () => onStation(st.key));
      box.appendChild(b);
    });
  }

  // (05) Weiteste Fahrt: der Verlauf als Linie, Halte als Punkte
  {
    const s = $("#c-weit"), t = longest;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of t.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const Wv = 640, Hv = 520, sc = Math.min((Wv - 260) / (x1 - x0), (Hv - 80) / (y1 - y0));
    const ox = (Wv - (x1 - x0) * sc) / 2, oy = (Hv - (y1 - y0) * sc) / 2;
    const P = ([x, y]) => [(x - x0) * sc + ox, (y1 - y) * sc + oy];
    s.setAttribute("viewBox", `0 0 ${Wv} ${Hv}`);
    s.setAttribute("class", "chart-svg weit");
    node(s, "polyline", { points: t.pts.filter((_, k) => k % 2 === 0 || k === t.pts.length - 1).map((p) => P(p).map((v) => v.toFixed(1)).join(",")).join(" "), class: "w-line", pathLength: 1 });
    t.p.halte.forEach((k, i) => {
      const st = stations.get(k);
      if (!st) return;
      const [x, y] = P(st.w), end = st === t.from || st === t.to;
      const c = node(s, "circle", { cx: x, cy: y, r: end ? 8 : 4.5, class: end ? "w-end" : "w-stop", style: `--d:${300 + (i / t.p.halte.length) * 1500}ms` });
      // Namen nach außen: östlicher Endpunkt rechts vom Punkt, westlicher links davon (nicht in der Linie)
      if (end) node(s, "text", { x: x + (x > Wv / 2 ? 14 : -14), y: y + 5, class: "w-lbl", "text-anchor": x > Wv / 2 ? "start" : "end" }, short(k));
      c.addEventListener("pointermove", (e) => showTip(e, `<b>${st.name}</b><span>Halt ${i + 1} von ${t.p.halte.length}</span>`));
      c.addEventListener("pointerleave", hideTip);
    });
    $("#weit-go").addEventListener("click", () => onTrip(t.no));
  }

  // (06) 24-Stunden-Uhr: jede Fahrt ein Bogen von Abfahrt bis Ankunft
  {
    const S = 520, c = S / 2, s = svg(S, S, "clock");
    const arcD = (r, m0, m1) => {
      const a0 = (m0 / 1440) * Math.PI * 2 - Math.PI / 2, a1 = (m1 / 1440) * Math.PI * 2 - Math.PI / 2;
      return `M${c + Math.cos(a0) * r} ${c + Math.sin(a0) * r}A${r} ${r} 0 ${m1 - m0 > 720 ? 1 : 0} 1 ${c + Math.cos(a1) * r} ${c + Math.sin(a1) * r}`;
    };
    for (let h = 0; h < 24; h++) {
      const a = (h / 24) * Math.PI * 2 - Math.PI / 2, r0 = h % 6 === 0 ? 228 : 238;
      node(s, "line", { x1: c + Math.cos(a) * r0, y1: c + Math.sin(a) * r0, x2: c + Math.cos(a) * 248, y2: c + Math.sin(a) * 248, class: "tick" });
      if (h % 6 === 0) node(s, "text", { x: c + Math.cos(a) * 208, y: c + Math.sin(a) * 208 + 4, class: "lbl", "text-anchor": "middle" }, String(h).padStart(2, "0"));
    }
    const arcs = [], clockCap = $("#cap-clock").innerHTML;
    trips.forEach((t, i) => {
      const r = 70 + i * 8.4, a0 = toMin(t.p.abfahrt);
      const p = node(s, "path", { d: arcD(r, a0, a0 + t.minutes), class: "arc" + (t === earliest ? " hi" : ""), style: `--d:${200 + i * 60}ms`, pathLength: 1 });
      arcs.push(p);
    });
    // leicht zu treffen: es zählt nur der Abstand zur Mitte. Jeder Ring gehört einer Fahrt, egal wo auf dem Ring
    // man ist; der Bogen wird hervorgehoben, Klick/Tippen spielt die Fahrt ab
    let cur = -1;
    const ringAt = (e) => {
      const r = s.getBoundingClientRect(), k = S / r.width;
      const d = Math.hypot((e.clientX - r.left) * k - c, (e.clientY - r.top) * k - c), i = Math.round((d - 70) / 8.4);
      return i >= 0 && i < trips.length && d > 60 && d < 70 + trips.length * 8.4 + 6 ? i : -1;
    };
    const setRing = (i) => {
      if (i === cur) return;
      if (cur >= 0) arcs[cur].classList.remove("on");
      cur = i;
      s.classList.toggle("focus", i >= 0);
      if (i < 0) { $("#cap-clock").innerHTML = clockCap; return; }
      const t = trips[i];
      arcs[i].classList.add("on");
      $("#cap-clock").innerHTML = `<b>${tripLine(t)}</b> · ${t.p.abfahrt}–${t.p.ankunft} · ${KLICK}: mitfahren`;
    };
    s.addEventListener("pointermove", (e) => setRing(ringAt(e)));
    s.addEventListener("pointerleave", () => setRing(-1));
    s.addEventListener("click", (e) => { const i = ringAt(e); if (i >= 0) onTrip(trips[i].no); });
    s.style.cursor = "pointer";
    $("#c-clock").appendChild(s);
  }

  // (07) Monate: zwölf Säulen, der stärkste schwarz, leere Monate nur als Strich
  {
    const CW = 64, H = 400, max = monthKm[topM], s = svg(12 * CW, H + 40, "months");
    monthKm.forEach((v, m) => {
      const g = node(s, "g", { class: "col" + (m === topM ? " hi" : "") });
      const x = m * CW + 10, w = CW - 20, h = v ? 16 + (H - 60) * (v / max) : 0;
      if (h) {
        node(g, "rect", { x, y: H - h, width: w, height: h, rx: 3, class: "bar", style: `--d:${m * 50}ms` });
        node(g, "text", { x: x + w / 2, y: H - h - 10, class: "val", "text-anchor": "middle", style: `--d:${m * 50 + 500}ms` }, nf(v));
      } else node(g, "line", { x1: x + 8, y1: H - 6, x2: x + w - 8, y2: H - 6, class: "empty" });
      node(g, "text", { x: x + w / 2, y: H + 24, class: "lbl", "text-anchor": "middle" }, MONTHS[m]);
      node(g, "rect", { x: m * CW, y: 0, width: CW, height: H + 40, class: "hit" });
      const list = trips.filter((t) => new Date(t.t0).getMonth() === m);
      g.addEventListener("pointerenter", () => {
        $("#cap-months").innerHTML = list.length ? `<b>${MONTHS_LONG[m]}</b> · ${list.map((t) => `${short(t.p.start)} → ${short(t.p.ziel)}`).join(" · ")}` : `<b>${MONTHS_LONG[m]}</b> · keine Fernverkehrsfahrt`;
        s.classList.add("focus"); g.classList.add("on");
      });
      g.addEventListener("pointerleave", () => { s.classList.remove("focus"); g.classList.remove("on"); });
    });
    $("#c-months").appendChild(s);
  }

  // (08) Zeit: jedes Kästchen ein Tag. Zug ≈ 2,5 Kästchen, zu Fuß fast 60; das letzte Kästchen nur anteilig gefüllt
  {
    const fill = (box, days, d0, step, label) => {
      for (let i = 0; i < Math.ceil(days); i++) {
        const q = document.createElement("i");
        q.style.setProperty("--f", Math.min(1, days - i));
        q.style.setProperty("--d", `${d0 + i * step}ms`);
        q.addEventListener("pointermove", (e) => showTip(e, label(i)));
        q.addEventListener("pointerleave", hideTip);
        box.appendChild(q);
      }
    };
    const kmDayT = totalKm / (hours / 24), kmDayW = WALK_KMH * 24;
    fill($("#d-train"), hours / 24, 0, 120, (i) => `<b>Tag ${i + 1} im Zug</b><span>km ${nf(i * kmDayT)}–${nf(Math.min(totalKm, (i + 1) * kmDayT))}</span>`);
    fill($("#d-walk"), walkH / 24, 450, 22, (i) => `<b>Tag ${i + 1} zu Fuß</b><span>km ${nf(i * kmDayW)}–${nf(Math.min(totalKm, (i + 1) * kmDayW))}</span>`);
    const days = $("#days");
    const play = () => { days.classList.remove("go"); void days.offsetWidth; days.classList.add("go"); };
    $("#race-go").addEventListener("click", play);
    onEnter(7, play);
  }

  // (09) Züge: jede Zugnummer als Schild; drüberfahren zeigt die Fahrt
  {
    const box = $("#c-trains"), cap = $("#cap-trains"), base = cap.textContent;
    trains.forEach((x, i) => {
      const c = document.createElement("button");
      c.type = "button";
      c.className = "chip" + (x.typ === typs[0][0] ? "" : " other");
      c.style.setProperty("--d", `${i * 40}ms`);
      c.dataset.trip = x.t.no;
      c.textContent = x.z === x.typ ? `${x.typ} ·` : x.z;
      c.addEventListener("pointerenter", () => (cap.innerHTML = `<b>${x.z}</b> · ${tripLine(x.t)}`));
      c.addEventListener("pointerleave", () => (cap.textContent = base));
      c.addEventListener("click", () => onTrip(x.t.no));
      box.appendChild(c);
    });
    // nach dem gestaffelten Erscheinen: Verzögerung weg, damit jedes Schild sofort reagiert
    onEnter(8, () => setTimeout(() => box.closest(".sl").classList.add("settled"), trains.length * 40 + 600));
  }

  // (01) Kopf: Streckennetz zeichnet sich und kippt mit der Maus
  {
    const net = $("#s-net"), wrap = $("#s-net-wrap");
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const t of trips) { x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]); }
    const sc = 560 / Math.max(x1 - x0, y1 - y0), Wv = (x1 - x0) * sc + 40, Hv = (y1 - y0) * sc + 40;
    const P = ([x, y]) => `${((x - x0) * sc + 20).toFixed(1)},${((y1 - y) * sc + 20).toFixed(1)}`;
    net.setAttribute("viewBox", `0 0 ${Wv.toFixed(0)} ${Hv.toFixed(0)}`);
    trips.forEach((t, i) => node(net, "polyline", { points: t.pts.filter((_, k) => k % 3 === 0 || k === t.pts.length - 1).map(P).join(" "), class: "n-line", pathLength: 1, style: `--d:${200 + i * 110}ms` }));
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
  $("#s-to-map").addEventListener("click", () => onStation(null));

  // ---------------- Folien: Ankommen startet die Grafik, Navigation rechts ----------------
  const secs = [...root.querySelectorAll(".sl")], navB = [...root.querySelectorAll(".s-nav button")];
  let cur = -1;
  const setCur = (i) => {
    if (i === cur) return;
    cur = i;
    navB.forEach((b, k) => b.classList.toggle("on", k === i));
    document.body.classList.toggle("dark-top", !!slides[i].dark);
    root.classList.toggle("on-dark", !!slides[i].dark);
    const sec = secs[i];
    if (!sec.classList.contains("in")) {
      sec.classList.add("in");
      sec.querySelectorAll("[data-count]").forEach(countUp);
      enterFns.get(i)?.();
    }
    scramble(sec.querySelector(".k"), 520);
  };
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setCur(Number(e.target.dataset.i)); }), { root, threshold: 0.55 });
  secs.forEach((s) => io.observe(s));
  navB.forEach((b) => b.addEventListener("click", () => secs[Number(b.dataset.go)].scrollIntoView({ behavior: reduced() ? "auto" : "smooth" })));
  function countUp(n) {
    const v = Number(n.dataset.count), d = Number(n.dataset.dec || 0), t0 = performance.now(), dur = reduced() ? 1 : 1400;
    const step = (now) => {
      const k = clamp((now - t0) / dur, 0, 1);
      n.textContent = nf(v * (1 - (1 - k) ** 3), d);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  return {
    show() {
      root.tabIndex = -1;
      root.focus({ preventScroll: true });
      if (cur >= 0) document.body.classList.toggle("dark-top", !!slides[cur].dark);
    },
    hide() { document.body.classList.remove("dark-top"); hideTip(); },
  };
}
