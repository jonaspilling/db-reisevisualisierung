// Tab "Stats": eine Statistik pro Bildschirm. Die Seite rastet Folie für Folie ein; jede Folie hat eine große
// Aussage und genau eine Grafik, die beim Ankommen startet und auf Zeiger und Klick reagiert.
import { nice, nf, hm, COS0 } from "./data.js";
import { scramble } from "./cursor.js";
import { createNet3D } from "./net3d.js";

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
  const hours = totalMin / 60;
  // Tempo: km/h je Fahrt (Abfahrt bis Ankunft, Umstiege eingerechnet)
  const kmh = (t) => t.km / (t.minutes / 60);
  const bySpeed = trips.slice().sort((a, b) => kmh(b) - kmh(a));
  const fastest = bySpeed[0], vMax = kmh(fastest), vAvg = totalKm / hours;
  // Fenster: Bahnhöfe, an denen ich nur gehalten habe, nie aus- oder umgestiegen bin
  const outAt = new Set(trips.flatMap((t) => [t.p.start, t.p.ziel, ...(t.p.umstiege || "").split(",").map((x) => x.trim())]).filter((k) => stations.has(k)));
  const allSt = [...stations.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
  const onlySeen = allSt.filter((x) => !outAt.has(x.key));
  // Wochentage (Montag zuerst)
  const DAY = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  const dateOf = (t) => { const [d, m, y] = t.p.datum.split(".").map(Number); return new Date(y, m - 1, d); };
  const wd = (t) => (dateOf(t).getDay() + 6) % 7;
  const dayTrips = DAY.map((_, i) => trips.filter((t) => wd(t) === i));
  const dayMax = Math.max(...dayTrips.map((l) => l.length));
  const topDays = DAY.filter((_, i) => dayTrips[i].length === dayMax);
  const topDaysN = topDays.length * dayMax;
  const weekend = dayTrips[5].length + dayTrips[6].length;
  // Pausen zwischen zwei Fahrten (Tage)
  const byDate = trips.slice().sort((a, b) => dateOf(a) - dateOf(b));
  const gaps = byDate.slice(1).map((t, i) => ({ a: byDate[i], b: t, d: Math.round((dateOf(t) - dateOf(byDate[i])) / 864e5) }));
  const gapMax = gaps.reduce((a, g) => (g.d > a.d ? g : a), gaps[0]);
  const gapAvg = gaps.reduce((a, g) => a + g.d, 0) / gaps.length;
  // Länder: jeder Streckenpunkt grob einem Land zugeordnet (Grenzen bei Aachen, Lille und Kufstein)
  const R = 6371, lonlat = ([x, y]) => [((x / COS0) / R) * (180 / Math.PI), (y / R) * (180 / Math.PI)];
  const land = ([lon, lat]) => (lat < 47.6 && lon > 10.5 ? "Österreich" : lat > 50.25 && lon < 3.2 ? "Frankreich" : lat > 50.25 && lon < 6.02 ? "Belgien" : "Deutschland");
  const landKm = new Map(), landTrips = new Map();
  for (const t of trips) {
    const scale = t.km / t.cum[t.cum.length - 1];
    for (let i = 1; i < t.pts.length; i++) {
      const L = land(lonlat(t.pts[i]));
      landKm.set(L, (landKm.get(L) || 0) + (t.cum[i] - t.cum[i - 1]) * scale);
      if (!landTrips.has(L)) landTrips.set(L, new Set());
      landTrips.get(L).add(t);
    }
  }
  const lands = [...landKm.entries()].sort((a, b) => b[1] - a[1]);
  const abroad = totalKm - (landKm.get("Deutschland") || 0);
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
    { id: "tempo", nav: "Tempo", dark: true },
    { id: "pendeln", nav: "Pendeln" },
    { id: "bahnhof", nav: "Bahnhöfe", rev: true },
    { id: "weit", nav: "Weiteste" },
    { id: "frueh", nav: "Früh", rev: true },
    { id: "monate", nav: "Monate" },
    { id: "fenster", nav: "Fenster", dark: true },
    { id: "zuege", nav: "Züge", rev: true },
    { id: "woche", nav: "Woche" },
    { id: "pause", nav: "Pause", dark: true, rev: true },
    { id: "laender", nav: "Länder" },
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
      <div class="v net-v"><div id="s-net-wrap"></div><p class="net-key mono"><i></i>Höhe = wie oft ich dort gefahren bin</p></div>
    </div>
  </section>

  <section class="sl dark" data-i="1">
    <div class="sl-in">
      <div class="t">
        ${kick(1, "Tempo")}
        <p class="mega"><b data-count="${vMax}">0</b><small>km/h</small></p>
        <h2 class="h">${short(fastest.p.start)} → ${short(fastest.p.ziel)},<br><span class="g">in ${hm(fastest.minutes)}.</span></h2>
        <p class="n mono">Meine schnellste Fahrt, von Abfahrt bis Ankunft. Im Schnitt ${nf(vAvg)} km/h über ${nf(hours)} Stunden. Alle ${trips.length} Fahrten starten gleichzeitig, jede so schnell wie in echt.</p>
        <button type="button" class="pill go" id="race-go">Nochmal ▸</button>
      </div>
      <div class="v"><div class="race" id="race"></div></div>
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
        ${kick(7, "Fenster")}
        <p class="mega"><b>${onlySeen.length}</b><small>von ${stations.size}</small></p>
        <h2 class="h">Bahnhöfen<br><span class="g">nur durchs Fenster gesehen.</span></h2>
        <p class="n mono">Aus- oder umgestiegen bin ich nur an ${outAt.size}. Hell: dort war ich draußen. Grau: nur gehalten, Türen auf, Türen zu.</p>
      </div>
      <div class="v"><div class="win" id="c-win"></div></div>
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

  <section class="sl" data-i="9">
    <div class="sl-in">
      <div class="t">
        ${kick(9, "Wochentage")}
        <p class="mega"><b>${topDaysN}</b><small>von ${trips.length}</small></p>
        <h2 class="h">Fahrten an<br><span class="g">${topDays.map((d) => d + "en").join(" und ")}.</span></h2>
        <p class="n mono" id="cap-week">Ein Kästchen ist eine Fahrt. Am Wochenende nur ${weekend}. ${KLICK}: mitfahren.</p>
      </div>
      <div class="v"><div class="wk" id="c-week"></div></div>
    </div>
  </section>

  <section class="sl dark rev" data-i="10">
    <div class="sl-in">
      <div class="t">
        ${kick(10, "Pause")}
        <p class="mega"><b data-count="${gapMax.d}">0</b><small>Tage</small></p>
        <h2 class="h">ohne Fernzug.<br><span class="g">${gapMax.a.p.datum.slice(0, 6)} bis ${gapMax.b.p.datum.slice(0, 6)}</span></h2>
        <p class="n mono" id="cap-pause">Jeder Bogen ist die Zeit zwischen zwei Fahrten, so hoch wie lang. Im Schnitt ${nf(gapAvg)} Tage, am kürzesten ${Math.min(...gaps.map((g) => g.d))}.</p>
      </div>
      <div class="v"><div id="c-pause"></div></div>
    </div>
  </section>

  <section class="sl" data-i="11">
    <div class="sl-in">
      <div class="t">
        ${kick(11, "Länder")}
        <p class="mega"><b>${lands.length}</b><small>Länder</small></p>
        <h2 class="h">${lands.slice(0, 2).map((l) => l[0]).join(", ")},<br><span class="g">${lands.slice(2).map((l) => l[0]).join(", ")}.</span></h2>
        <p class="n mono" id="cap-land">${nf(abroad)} km im Ausland, das sind ${nf((abroad / totalKm) * 100)} %. Der Rest: Deutschland.</p>
      </div>
      <div class="v"><div class="ld" id="c-land"></div></div>
    </div>
  </section>

  <section class="sl end" data-i="12">
    <div class="sl-in one">
      <div class="t">
        ${kick(12, "Und jetzt")}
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

  // (02) Tempo: alle Fahrten starten gleichzeitig, jede mit ihrer echten Durchschnittsgeschwindigkeit
  {
    const box = $("#race"), BASE = 2600;
    bySpeed.forEach((t, i) => {
      const v = kmh(t), row = document.createElement("button");
      row.type = "button"; row.className = "r-row" + (i === 0 ? " win1" : "");
      row.style.setProperty("--dur", `${(BASE * vMax) / v}ms`);
      row.innerHTML = `<span class="r-l mono">${t.p.datum.slice(0, 6)} ${short(t.p.start)} → ${short(t.p.ziel)}</span><span class="r-t"><i></i></span><b class="r-v mono">${nf(v)}</b>`;
      row.addEventListener("pointermove", (e) => showTip(e, `<b>${tripLine(t)}</b><span>${hm(t.minutes)} · ${nf(v)} km/h · ${KLICK}: mitfahren</span>`));
      row.addEventListener("pointerleave", hideTip);
      row.addEventListener("click", () => { hideTip(); onTrip(t.no); });
      box.appendChild(row);
    });
    const play = () => { box.classList.remove("go"); void box.offsetWidth; box.classList.add("go"); };
    $("#race-go").addEventListener("click", play);
    onEnter(1, play);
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

  // (10) Wochentage: je Tag ein Stapel, ein Kästchen pro Fahrt
  {
    const box = $("#c-week"), cap = $("#cap-week"), base = cap.textContent;
    DAY.forEach((d, i) => {
      const col = document.createElement("div");
      col.className = "wk-col" + (dayTrips[i].length === dayMax ? " hi" : "");
      const stack = document.createElement("div"); stack.className = "wk-stack";
      dayTrips[i].forEach((t, k) => {
        const q = document.createElement("button");
        q.type = "button"; q.className = "wk-q"; q.style.setProperty("--d", `${i * 90 + k * 110}ms`);
        q.setAttribute("aria-label", tripLine(t));
        q.addEventListener("pointerenter", () => (cap.innerHTML = `<b>${d}, ${tripLine(t)}</b>`));
        q.addEventListener("pointerleave", () => (cap.textContent = base));
        q.addEventListener("click", () => onTrip(t.no));
        stack.appendChild(q);
      });
      col.append(stack);
      col.insertAdjacentHTML("beforeend", `<b class="wk-n">${dayTrips[i].length || "–"}</b><span class="wk-l mono">${d.slice(0, 2)}</span>`);
      box.appendChild(col);
    });
  }

  // (11) Pause: Zeitleiste übers Jahr, Bögen zwischen den Fahrten, der längste hell
  {
    const Wd = 760, H = 380, base = H - 40, y0 = new Date(2026, 0, 1), X = (dt) => 20 + ((dt - y0) / 864e5 / 365) * (Wd - 40);
    const sv = svg(Wd, H + 10, "pause"), cap = $("#cap-pause"), capBase = cap.textContent;
    node(sv, "line", { x1: 20, y1: base, x2: Wd - 20, y2: base, class: "axis" });
    MONTHS.forEach((m, i) => node(sv, "text", { x: X(new Date(2026, i, 15)), y: base + 26, class: "lbl", "text-anchor": "middle" }, m));
    const hMax = base - 30;
    gaps.forEach((g, i) => {
      const xa = X(dateOf(g.a)), xb = X(dateOf(g.b)), h = Math.max(6, (g.d / gapMax.d) * hMax);
      const path = node(sv, "path", { d: `M${xa},${base} C${xa},${base - h * 1.33} ${xb},${base - h * 1.33} ${xb},${base}`, class: "arc" + (g === gapMax ? " max" : ""), pathLength: 1, style: `--d:${i * 90}ms` });
      if (g === gapMax) node(sv, "text", { x: (xa + xb) / 2, y: base - h - 12, class: "big", "text-anchor": "middle" }, `${g.d} Tage`);
      const hit = node(sv, "path", { d: path.getAttribute("d"), class: "hit" });
      hit.addEventListener("pointerenter", () => { path.classList.add("on"); cap.innerHTML = `<b>${g.d} ${g.d === 1 ? "Tag" : "Tage"}</b> · ${g.a.p.datum.slice(0, 6)} ${short(g.a.p.ziel)} … ${g.b.p.datum.slice(0, 6)} ${short(g.b.p.start)}`; });
      hit.addEventListener("pointerleave", () => { path.classList.remove("on"); cap.textContent = capBase; });
    });
    byDate.forEach((t) => node(sv, "circle", { cx: X(dateOf(t)), cy: base, r: 4, class: "dot" }));
    $("#c-pause").appendChild(sv);
  }

  // (12) Länder: Kilometer je Land als Balken, Ausland winzig
  {
    const box = $("#c-land"), cap = $("#cap-land"), base = cap.textContent, max = lands[0][1];
    lands.forEach(([L, km], i) => {
      const row = document.createElement("div");
      row.className = "ld-row" + (i === 0 ? " home" : "");
      row.style.setProperty("--w", Math.max(0.006, km / max).toFixed(4));
      row.style.setProperty("--d", `${i * 160}ms`);
      row.innerHTML = `<span class="ld-name">${L}</span><span class="ld-bar"><i></i></span><b class="ld-km mono">${nf(km)} km</b>`;
      const list = [...landTrips.get(L)];
      row.addEventListener("pointerenter", () => (cap.innerHTML = `<b>${L}</b> · ${list.length} von ${trips.length} Fahrten · ${nf((km / totalKm) * 100, km / totalKm < 0.01 ? 1 : 0)} %`));
      row.addEventListener("pointerleave", () => (cap.textContent = base));
      box.appendChild(row);
    });
  }

  // (08) Fenster: alle Bahnhöfe als Namen, hell = ausgestiegen, grau = nur gehalten
  {
    const box = $("#c-win");
    allSt.forEach((st, i) => {
      const out = outAt.has(st.key), w = document.createElement(out && st.terminal ? "button" : "span");
      if (w.tagName === "BUTTON") { w.type = "button"; w.addEventListener("click", () => { hideTip(); onStation(st.key); }); }
      w.className = "w-st" + (out ? " out" : "");
      w.style.setProperty("--d", `${i * 35}ms`);
      w.style.setProperty("--s", (0.78 + Math.sqrt(st.visits) * 0.22).toFixed(2));
      w.textContent = short(st.key);
      w.addEventListener("pointermove", (e) => showTip(e, `<b>${st.name}</b><span>${out ? "hier war ich draußen" : `${st.visits}× gehalten, nie ausgestiegen`}${w.tagName === "BUTTON" ? ` · ${KLICK}: auf der Karte` : ""}</span>`));
      w.addEventListener("pointerleave", hideTip);
      box.appendChild(w);
    });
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

  // (01) Kopf: Streckennetz als 3D-Relief, je öfter gefahren, desto höher
  {
    const net = createNet3D($("#s-net-wrap"), { trips, stations, short, showTip, hideTip, onTrip, touch: TOUCH, klick: KLICK });
    onEnter(0, () => net.start());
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
