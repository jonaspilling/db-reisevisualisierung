// Tab "Stats": eine lange Seite zum Scrollen.
// 1. Start: die große Zahl
// 2. Das Jahr im Zeitraffer: die Karte bleibt stehen, Scrollen spielt alle Fahrten nacheinander ab (zurück = zurückspulen)
// 3. Alles zusammengezählt: Kennzahlen und vier Grafiken (Kilometer übers Jahr, Tagesband, Dauer/Strecke, Bahnhöfe)
// 4. Umgerechnet: Zeit im Zug in Folgen, Filmen, Nächten; Kilometer als gerade Linie ab Frankfurt (füllt sich beim Scrollen)
// 5. CO₂: dieselben Strecken mit Auto oder Flugzeug (Durchschnittswerte Umweltbundesamt)
import { nice, nf, hm, COS0, proj } from "./data.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const MONTHS_LONG = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const DAYS = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const NS = "http://www.w3.org/2000/svg";
const short = (s) => nice(s).replace(/ (Hbf|Europe|Südkreuz)$/, "").replace(" (Main)", "");
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const TOUCH = matchMedia("(pointer: coarse)").matches;
const KLICK = TOUCH ? "Tippen" : "Klick";
const ease = (t) => 1 - (1 - t) ** 3;

// CO₂-Äquivalente in g pro Personenkilometer, Umweltbundesamt, Bezugsjahr 2024 (TREMOD 6.71B, 10/2025)
const CO2 = { zug: 26, auto: 164, flug: 290 };
const CO2_NAME = { zug: "Fernzug", auto: "Auto", flug: "Flugzeug" };

// Städte für "gerade Linie ab Frankfurt" (Entfernung wird per Großkreis berechnet)
const FRA = [50.1109, 8.6821];
const CITIES = [
  ["Rom", 41.9028, 12.4964], ["Lissabon", 38.7223, -9.1393], ["Kairo", 30.0444, 31.2357],
  ["Dubai", 25.2048, 55.2708], ["New York", 40.7128, -74.006], ["Peking", 39.9042, 116.4074], ["Kapstadt", -33.9249, 18.4241],
];
const greatCircle = ([la1, lo1], [la2, lo2]) => {
  const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
};

export function createStats(data, root, { onStation, onTrip }) {
  const { trips, stations, totalKm, totalMin } = data;
  const N = trips.length, H = totalMin / 60;

  // ---------------- Zahlen ----------------
  const kmh = (t) => t.km / (t.minutes / 60);
  const byKm = trips.slice().sort((a, b) => b.km - a.km);
  const longest = byKm[0];
  const fastest = trips.reduce((a, t) => (kmh(t) > kmh(a) ? t : a));
  const earliest = trips.reduce((a, t) => (toMin(t.p.abfahrt) < toMin(a.p.abfahrt) ? t : a));
  const latest = trips.reduce((a, t) => (toMin(t.p.ankunft) > toMin(a.p.ankunft) ? t : a));
  const stops = trips.reduce((a, t) => a + Math.max(0, t.p.halte.length - 2), 0);
  const changes = trips.reduce((a, t) => a + (t.p.umstiege || "").split(",").filter((x) => x.trim()).length, 0);
  const trains = trips.flatMap((t) => t.p.zuege.split(/[,/]/).map((z) => z.trim()).filter(Boolean));
  // Länder: jeder Streckenpunkt grob einem Land zugeordnet (Grenzen bei Aachen, Lille und Kufstein)
  const R = 6371, lonlat = ([x, y]) => [((x / COS0) / R) * (180 / Math.PI), (y / R) * (180 / Math.PI)];
  const land = ([lon, lat]) => (lat < 47.6 && lon > 10.5 ? "Österreich" : lat > 50.25 && lon < 3.2 ? "Frankreich" : lat > 50.25 && lon < 6.02 ? "Belgien" : "Deutschland");
  const lands = new Set();
  for (const t of trips) for (let i = 0; i < t.pts.length; i += 8) lands.add(land(lonlat(t.pts[i])));
  const tripLine = (t) => `${t.p.datum.slice(0, 6)} ${short(t.p.start)} → ${short(t.p.ziel)} · ${nf(t.km)} km`;
  const dateOf = (t) => { const [d, m, y] = t.p.datum.split(".").map(Number); return new Date(y, m - 1, d); };
  const doy = (t) => (dateOf(t) - new Date(dateOf(t).getFullYear(), 0, 1)) / 864e5;
  const dateLong = (t) => { const d = dateOf(t); return `${d.getDate()}. ${MONTHS_LONG[d.getMonth()]}`; };

  // ---------------- Gerüst ----------------
  const tiles = [
    [nf(totalKm), "Kilometer", totalKm],
    [nf(H), "Stunden im Zug", H],
    [N, "Fahrten", N],
    [stations.size, "Bahnhöfe", stations.size],
    [stops, "Halte unterwegs", stops],
    [trains.length, "Züge", trains.length],
    [changes, "Umstiege", changes],
    [lands.size, "Länder", lands.size],
    [nf(totalKm / H), "km/h im Schnitt", totalKm / H],
    [nf(longest.km), "km längste Fahrt", longest.km],
    [earliest.p.abfahrt, "früheste Abfahrt", null],
    [latest.p.ankunft, "späteste Ankunft", null],
  ];
  root.innerHTML = `
  <section class="st-sec st-hero">
    <p class="k mono">Mein Bahnjahr 2026</p>
    <h1 class="st-mega"><b data-count="${totalKm}">0</b><small>km</small></h1>
    <p class="st-h">${N} Fahrten, ${stations.size} Bahnhöfe,<br><span class="g">${nf(H)} Stunden im Zug.</span></p>
    <p class="st-hint mono">Scrollen: das Jahr abspielen <i>↓</i></p>
  </section>

  <section class="st-sec st-year dark" id="st-year" data-dark>
    <div class="sy-stage">
      <div class="sy-text">
        <p class="k mono">Das Jahr im Zeitraffer</p>
        <p class="sy-date" id="sy-date">${dateLong(trips[0])}</p>
        <p class="sy-route" id="sy-route">&nbsp;</p>
        <p class="sy-sub mono" id="sy-sub">&nbsp;</p>
        <p class="sy-clock mono" id="sy-clock">--:--</p>
        <div class="sy-nums">
          <div><b id="sy-km">0</b><span class="mono">km</span></div>
          <div><b id="sy-h">0</b><span class="mono">Stunden</span></div>
          <div><b id="sy-st">0</b><span class="mono">Bahnhöfe</span></div>
        </div>
      </div>
      <div class="sy-map"><canvas id="sy-cv" aria-label="Karte: alle Fahrten des Jahres zeichnen sich beim Scrollen nacheinander"></canvas></div>
      <div class="sy-bar" aria-label="Jahresleiste: ${KLICK} auf eine Fahrt springt dorthin">
        <div class="sy-track" id="sy-track"><i class="sy-fill" id="sy-fill"></i></div>
        <div class="sy-months mono">${MONTHS.map((m) => `<span>${m}</span>`).join("")}</div>
      </div>
    </div>
  </section>

  <section class="st-sec st-sum">
    <div class="st-wrap">
      <p class="k mono">Alles zusammengezählt</p>
      <h2 class="st-h2">Ein Jahr Bahn<br><span class="g">in zwölf Zahlen.</span></h2>
      <div class="tiles">${tiles.map(([v, l, c]) => `<div class="tile"><b ${c != null ? `data-count="${c}"` : ""}>${c != null ? 0 : v}</b><span class="mono">${l}</span></div>`).join("")}</div>
      <div class="charts">
        <figure class="chart wide"><figcaption><b>Kilometer übers Jahr</b><span class="mono" id="cap-cum">jede Stufe ist eine Fahrt</span></figcaption><div id="c-cum"></div></figure>
        <figure class="chart"><figcaption><b>Wann am Tag?</b><span class="mono" id="cap-day">jeder Balken: Abfahrt bis Ankunft</span></figcaption><div id="c-day"></div></figure>
        <figure class="chart"><figcaption><b>Dauer gegen Strecke</b><span class="mono" id="cap-sc">je steiler, desto langsamer</span></figcaption><div id="c-sc"></div></figure>
        <figure class="chart wide"><figcaption><b>Meine Bahnhöfe</b><span class="mono">Start, Ziel und jeder Halt zählen · ${KLICK} auf einen großen: auf der Karte öffnen</span></figcaption><div class="rank" id="c-rank"></div></figure>
      </div>
    </div>
  </section>

  <section class="st-sec st-conv" id="st-conv">
    <div class="sc-stage">
      <div class="st-wrap">
        <p class="k mono">Umgerechnet</p>
        <div class="sc-cols">
          <div>
            <h2 class="st-h2"><b id="cv-h">0</b> Stunden<br><span class="g">im Zug sind …</span></h2>
            <div class="units" id="cv-units"></div>
          </div>
          <div>
            <h2 class="st-h2"><b id="cv-km">0</b> km<br><span class="g">in gerader Linie ab Frankfurt:</span></h2>
            <div class="line" id="cv-line"></div>
            <p class="mono sc-note">Das sind ${nf((totalKm / 40075) * 100)} % des Erdumfangs und ${nf((totalKm / 384400) * 100, 1)} % des Wegs zum Mond.</p>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="st-sec st-co2 dark" data-dark>
    <div class="st-wrap">
      <p class="k mono">CO₂</p>
      <div class="co-head">
        <div>
          <h2 class="st-h2"><b data-count="${(totalKm * CO2.zug) / 1000}">0</b> kg CO₂<br><span class="g">mit dem Zug.</span></h2>
          <p class="co-cmp" id="co-cmp"></p>
        </div>
        <div class="co-sw" role="group" aria-label="Vergleichen mit">
          <span class="mono">Dieselben ${nf(totalKm)} km mit</span>
          <button type="button" class="on" data-m="auto">dem Auto</button>
          <button type="button" data-m="flug">dem Flugzeug</button>
        </div>
      </div>
      <div class="co-grid" id="co-grid" aria-hidden="true"></div>
      <p class="co-key mono"><i class="a"></i>Zug <i class="b"></i><span id="co-key-b">Auto</span> · ein Punkt = 10 kg</p>
      <p class="mono co-src">Durchschnittswerte pro Personenkilometer, Umweltbundesamt 2024 (TREMOD): Fernzug ${CO2.zug} g, Auto ${CO2.auto} g (1,4 Personen pro Auto), Inlandsflug ${CO2.flug} g (inkl. Nicht-CO₂-Effekte). Rechnerisch für dieselbe Strecke.</p>
    </div>
  </section>

  <section class="st-sec st-end">
    <h2 class="st-h">Genug Zahlen.<br><span class="g">Ab auf die Karte.</span></h2>
    <button type="button" class="pill dark go" id="s-to-map">Zur Karte →</button>
  </section>`;

  const $ = (s) => root.querySelector(s);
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
  const hoverTrip = (el, t, extra = "") => {
    el.addEventListener("pointermove", (e) => showTip(e, `<b>${tripLine(t)}</b><span>${t.p.abfahrt}–${t.p.ankunft} · ${hm(t.minutes)}${extra} · ${KLICK}: mitfahren</span>`));
    el.addEventListener("pointerleave", hideTip);
    el.addEventListener("click", () => { hideTip(); onTrip(t.no); });
  };

  // =====================================================================================
  // 2. Das Jahr im Zeitraffer (Canvas, vom Scrollen gesteuert)
  // =====================================================================================
  const year = $("#st-year"), cv = $("#sy-cv"), cx = cv.getContext("2d");
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const t of trips) { bx0 = Math.min(bx0, t.bbox[0]); by0 = Math.min(by0, t.bbox[1]); bx1 = Math.max(bx1, t.bbox[2]); by1 = Math.max(by1, t.bbox[3]); }
  // Bahnhöfe: wann (Position auf der Zeitachse) sie das erste Mal erreicht werden
  const DRIVE = 0.8; // Anteil jeder Fahrt an ihrem Scroll-Abschnitt (Rest: kurze Pause)
  const stFirst = new Map();
  trips.forEach((t, i) => t.p.halte.forEach((k, j) => {
    const s = stations.get(k);
    if (!s) return;
    let frac = j === 0 ? 0 : j === t.p.halte.length - 1 ? 1 : 0;
    if (frac === 0 && j > 0) {
      let bi = 0, bd = Infinity;
      for (let q = 0; q < t.pts.length; q++) { const d = (t.pts[q][0] - s.w[0]) ** 2 + (t.pts[q][1] - s.w[1]) ** 2; if (d < bd) { bd = d; bi = q; } }
      frac = t.cum[bi] / t.len;
    }
    const u = i + frac * DRIVE;
    if (!stFirst.has(s) || stFirst.get(s) > u) stFirst.set(s, u);
  }));
  let borders = [];
  fetch("data/borders.json").then((r) => (r.ok ? r.json() : [])).then((arr) => {
    borders = arr.map((a) => { const out = []; for (let i = 0; i < a.length; i += 2) out.push(proj([a[i], a[i + 1]])); return out; });
    sizeYear();
  }).catch(() => {});

  let cw = 0, ch = 0, dpr = 1, sc = 1, ox = 0, oy = 0, bg = null, lastU = -1;
  const X = (p) => ox + (p[0] - bx0) * sc, Y = (p) => oy + (by1 - p[1]) * sc;
  function sizeYear() {
    const r = cv.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(devicePixelRatio || 1, 2);
    cw = r.width; ch = r.height;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    cv.style.width = cw + "px"; cv.style.height = ch + "px";
    const m = 28;
    sc = Math.min((cw - 2 * m) / (bx1 - bx0), (ch - 2 * m) / (by1 - by0));
    ox = (cw - (bx1 - bx0) * sc) / 2; oy = (ch - (by1 - by0) * sc) / 2;
    // Hintergrund (Grenzen, alle Strecken ganz blass) einmal vorzeichnen
    bg = document.createElement("canvas");
    bg.width = cv.width; bg.height = cv.height;
    const b = bg.getContext("2d");
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    b.lineJoin = b.lineCap = "round";
    b.strokeStyle = "rgba(255,255,255,0.13)"; b.lineWidth = 0.8; b.beginPath();
    for (const g of borders) g.forEach((p, i) => (i ? b.lineTo(X(p), Y(p)) : b.moveTo(X(p), Y(p))));
    b.stroke();
    b.strokeStyle = "rgba(255,255,255,0.07)"; b.lineWidth = 1.2; b.beginPath();
    for (const t of trips) t.pts.forEach((p, i) => (i ? b.lineTo(X(p), Y(p)) : b.moveTo(X(p), Y(p))));
    b.stroke();
    lastU = -1;
    update(true);
  }
  // Teilstück einer Fahrt in den Pfad; gibt die Spitze zurück
  function partial(t, k) {
    const L = t.len * k;
    cx.moveTo(X(t.pts[0]), Y(t.pts[0]));
    let i = 1;
    for (; i < t.pts.length && t.cum[i] <= L; i++) cx.lineTo(X(t.pts[i]), Y(t.pts[i]));
    if (i >= t.pts.length) return t.pts[t.pts.length - 1];
    const f = (L - t.cum[i - 1]) / (t.cum[i] - t.cum[i - 1] || 1), a = t.pts[i - 1], b = t.pts[i];
    const p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    cx.lineTo(X(p), Y(p));
    return p;
  }
  function drawYear(u) {
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, cw, ch);
    if (bg) { cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(bg, 0, 0); cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    cx.lineJoin = cx.lineCap = "round";
    // gefahrene Strecken: halbdurchsichtig, oft gefahrene Abschnitte werden heller
    const cur = Math.min(N - 1, Math.floor(u));
    cx.strokeStyle = "rgba(255,255,255,0.32)"; cx.lineWidth = 2;
    for (let i = 0; i < N; i++) {
      const k = clamp((u - i) / DRIVE, 0, 1);
      if (k <= 0 || (i === cur && k < 1)) continue;
      cx.beginPath(); partial(trips[i], k); cx.stroke();
    }
    // Bahnhöfe, sobald erreicht
    let nSt = 0;
    cx.font = `500 11px ${getComputedStyle(root).getPropertyValue("--mono") || "monospace"}`;
    cx.textBaseline = "middle";
    for (const [s, at] of stFirst) {
      if (at > u + 1e-6) continue;
      nSt++;
      const x = X(s.w), y = Y(s.w), r = s.terminal ? 3.4 : 1.8;
      cx.fillStyle = "#fff"; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
      if (s.terminal) {
        const txt = short(s.key).toUpperCase(), right = x + 8 + cx.measureText(txt).width < cw - 4;
        cx.fillStyle = "rgba(255,255,255,0.75)"; cx.textAlign = right ? "left" : "right"; cx.fillText(txt, right ? x + 8 : x - 8, y);
      }
    }
    // laufende Fahrt: hell und dick, mit Kopf
    const k = clamp((u - cur) / DRIVE, 0, 1);
    if (u < N && k > 0 && k < 1) {
      cx.strokeStyle = "#fff"; cx.lineWidth = 3.2;
      cx.beginPath(); const h = partial(trips[cur], k); cx.stroke();
      cx.fillStyle = "rgba(255,255,255,0.18)"; cx.beginPath(); cx.arc(X(h), Y(h), 14, 0, 7); cx.fill();
      cx.fillStyle = "#fff"; cx.beginPath(); cx.arc(X(h), Y(h), 5, 0, 7); cx.fill();
    }
    return nSt;
  }
  // Jahresleiste mit einer Marke pro Fahrt
  const track = $("#sy-track"), fill = $("#sy-fill");
  const marks = trips.map((t, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "sy-mark";
    b.style.left = `${(doy(t) / 365) * 100}%`;
    b.setAttribute("aria-label", tripLine(t));
    b.addEventListener("pointermove", (e) => showTip(e, `<b>${tripLine(t)}</b><span>${KLICK}: hierhin springen</span>`));
    b.addEventListener("pointerleave", hideTip);
    b.addEventListener("click", () => { hideTip(); jumpTo(i + DRIVE * 0.98); });
    track.appendChild(b);
    return b;
  });
  const P0 = 0.03, P1 = 0.97; // kurzer Vorlauf und Nachlauf
  const uOf = (p) => clamp((p - P0) / (P1 - P0), 0, 1) * N;
  function jumpTo(u) {
    const p = P0 + (u / N) * (P1 - P0);
    root.scrollTo({ top: year.offsetTop + p * (year.offsetHeight - root.clientHeight), behavior: reduced() ? "auto" : "smooth" });
  }
  const el = { date: $("#sy-date"), route: $("#sy-route"), sub: $("#sy-sub"), clock: $("#sy-clock"), km: $("#sy-km"), h: $("#sy-h"), st: $("#sy-st") };
  let shownCur = -2;
  function updateYear(force) {
    const r = year.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    const p = clamp(-r.top / (r.height - root.clientHeight), 0, 1), u = uOf(p);
    if (!force && Math.abs(u - lastU) < 1e-4) return;
    lastU = u;
    const nSt = drawYear(u);
    let km = 0, min = 0;
    trips.forEach((t, i) => { const k = clamp((u - i) / DRIVE, 0, 1); km += t.km * k; min += t.minutes * k; });
    el.km.textContent = nf(km); el.h.textContent = nf(min / 60); el.st.textContent = nSt;
    const done = u >= N - 1e-6, cur = Math.min(N - 1, Math.floor(u)), t = trips[cur], k = clamp((u - cur) / DRIVE, 0, 1);
    const key = done ? -1 : cur;
    if (key !== shownCur) {
      shownCur = key;
      if (done) {
        el.date.textContent = "Ein ganzes Jahr";
        el.route.innerHTML = `${N} Fahrten, <span class="g">eine nach der anderen.</span>`;
        el.sub.textContent = `${MONTHS_LONG[dateOf(trips[0]).getMonth()]} bis ${MONTHS_LONG[dateOf(trips[N - 1]).getMonth()]} · ${nf(totalKm)} km`;
      } else {
        el.date.textContent = `${DAYS[dateOf(t).getDay()]}, ${dateLong(t)}`;
        el.route.innerHTML = `${short(t.p.start)} <span class="g">→ ${short(t.p.ziel)}</span>`;
        el.sub.textContent = `Fahrt ${cur + 1} von ${N} · ${t.p.zuege} · ${nf(t.km)} km`;
      }
      marks.forEach((m, i) => { m.classList.toggle("done", i < cur || done); m.classList.toggle("cur", i === cur && !done); });
    }
    if (done) el.clock.textContent = "Angekommen";
    else {
      const d = new Date(t.t0 + (t.t1 - t.t0) * k);
      el.clock.textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} Uhr`;
    }
    // Füllung der Jahresleiste: bis zum Datum der laufenden Fahrt
    const pos = done ? doy(trips[N - 1]) / 365 : (doy(t) + (k > 0 ? 0.5 : 0)) / 365;
    fill.style.transform = `scaleX(${u <= 0 ? 0 : pos})`;
  }
  function update(force) { updateYear(force); updateConv(force); }

  // =====================================================================================
  // 3. Alles zusammengezählt: Grafiken
  // =====================================================================================
  // (a) Kilometer übers Jahr als Treppe, Monate darunter
  {
    const Wd = 900, Hh = 300, L = 46, Rr = 16, T = 16, B = 34;
    const s = svg(Wd, Hh, "cum"), x = (d) => L + (d / 365) * (Wd - L - Rr), y = (km) => T + (1 - km / totalKm) * (Hh - T - B);
    for (let k = 0; k <= totalKm; k += 2000) {
      node(s, "line", { x1: L, x2: Wd - Rr, y1: y(k), y2: y(k), class: "grid" });
      node(s, "text", { x: L - 8, y: y(k) + 4, class: "lbl", "text-anchor": "end" }, nf(k));
    }
    MONTHS.forEach((m, i) => node(s, "text", { x: x(i * 30.4 + 15), y: Hh - 10, class: "lbl", "text-anchor": "middle" }, m));
    let d = `M${x(0)},${y(0)}`, acc = 0;
    for (const t of trips) { d += ` H${x(doy(t))}`; acc += t.km; d += ` V${y(acc)}`; }
    d += ` H${x(365)}`;
    node(s, "path", { d: d + ` V${y(0)} H${x(0)} Z`, class: "area" });
    node(s, "path", { d, class: "stairs draw", pathLength: 1 });
    acc = 0;
    trips.forEach((t) => {
      acc += t.km;
      const g = node(s, "g", { class: "pt" });
      node(g, "circle", { cx: x(doy(t)), cy: y(acc), r: 4.5, class: "dot" });
      node(g, "circle", { cx: x(doy(t)), cy: y(acc), r: 14, class: "hit" });
      hoverTrip(g, t, ` · danach ${nf(acc)} km`);
    });
    $("#c-cum").appendChild(s);
  }
  // (b) Tagesband: jede Fahrt als Balken von Abfahrt bis Ankunft auf einer 24-Stunden-Achse
  {
    const Wd = 520, row = 15, T = 8, B = 30, L = 8, Rr = 8, Hh = T + N * row + B;
    const s = svg(Wd, Hh, "day"), x = (min) => L + (min / 1440) * (Wd - L - Rr);
    for (let h = 0; h <= 24; h += 6) {
      node(s, "line", { x1: x(h * 60), x2: x(h * 60), y1: T - 4, y2: Hh - B + 4, class: "grid" });
      node(s, "text", { x: x(h * 60), y: Hh - 10, class: "lbl", "text-anchor": "middle" }, `${String(h).padStart(2, "0")}:00`);
    }
    trips.forEach((t, i) => {
      const a = toMin(t.p.abfahrt), e = Math.max(a + 10, toMin(t.p.ankunft) < a ? 1440 : toMin(t.p.ankunft));
      const g = node(s, "g", { class: "bar-g" + (t === earliest || t === latest ? " hi" : "") });
      node(g, "rect", { x: x(a), y: T + i * row + 3, width: x(e) - x(a), height: row - 6, rx: 2, class: "bar grow", style: `--d:${i * 40}ms` });
      node(g, "rect", { x: 0, y: T + i * row, width: Wd, height: row, class: "hit" });
      hoverTrip(g, t);
    });
    $("#c-day").appendChild(s);
    $("#cap-day").textContent = `früheste Abfahrt ${earliest.p.abfahrt}, späteste Ankunft ${latest.p.ankunft}`;
  }
  // (c) Dauer gegen Strecke: ein Punkt pro Fahrt, Hilfslinien für 100, 150 und 200 km/h
  {
    const Wd = 520, Hh = 300 + 15, L = 40, Rr = 14, T = 12, B = 34;
    const kmMax = Math.ceil(longest.km / 200) * 200, minMax = Math.ceil(Math.max(...trips.map((t) => t.minutes)) / 120) * 120;
    const s = svg(Wd, Hh, "sc"), x = (km) => L + (km / kmMax) * (Wd - L - Rr), y = (m) => T + (1 - m / minMax) * (Hh - T - B);
    for (let k = 0; k <= kmMax; k += 200) node(s, "text", { x: x(k), y: Hh - 12, class: "lbl", "text-anchor": "middle" }, k ? `${k} km` : "0");
    for (let m = 120; m <= minMax; m += 120) node(s, "text", { x: L - 6, y: y(m) + 4, class: "lbl", "text-anchor": "end" }, `${m / 60} h`);
    for (const v of [100, 150, 200]) {
      const mEnd = Math.min(minMax, (kmMax / v) * 60), kEnd = (mEnd / 60) * v;
      node(s, "line", { x1: x(0), y1: y(0), x2: x(kEnd), y2: y(mEnd), class: "ref" });
      node(s, "text", { x: x(kEnd) - 4, y: y(mEnd) - 6, class: "lbl ref-l", "text-anchor": "end" }, `${v} km/h`);
    }
    trips.forEach((t, i) => {
      const g = node(s, "g", { class: "pt" + (t === fastest ? " hi" : "") });
      node(g, "circle", { cx: x(t.km), cy: y(t.minutes), r: t === fastest ? 6.5 : 5, class: "dot pop", style: `--d:${i * 35}ms` });
      node(g, "circle", { cx: x(t.km), cy: y(t.minutes), r: 14, class: "hit" });
      hoverTrip(g, t, ` · ${nf(kmh(t))} km/h`);
    });
    $("#c-sc").appendChild(s);
    $("#cap-sc").textContent = `am schnellsten: ${short(fastest.p.start)} → ${short(fastest.p.ziel)}, ${nf(kmh(fastest))} km/h`;
  }
  // (d) Bahnhöfe: Rangliste, große Bahnhöfe öffnen sich auf der Karte
  {
    const box = $("#c-rank"), list = [...stations.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)).slice(0, 10), max = list[0].visits;
    list.forEach((s, i) => {
      const r = document.createElement(s.terminal ? "button" : "div");
      if (s.terminal) r.type = "button";
      r.className = "rk" + (s.terminal ? " big" : "");
      r.style.setProperty("--w", (s.visits / max).toFixed(3));
      r.style.setProperty("--d", `${i * 60}ms`);
      r.innerHTML = `<span class="rk-n">${short(s.key)}</span><span class="rk-b"><i></i></span><b class="mono">${s.visits}×</b>`;
      if (s.terminal) r.addEventListener("click", () => onStation(s.key));
      box.appendChild(r);
    });
  }

  // =====================================================================================
  // 4. Umgerechnet (füllt sich beim Scrollen)
  // =====================================================================================
  const conv = $("#st-conv");
  const UNITS = [
    ["Serienfolgen", "à 45 Minuten", (H * 60) / 45],
    ["Spielfilme", "à 2 Stunden", H / 2],
    ["Nächte", "à 8 Stunden Schlaf", H / 8],
  ];
  const unitRows = UNITS.map(([name, sub, n]) => {
    const row = document.createElement("div");
    row.className = "u-row";
    const full = Math.floor(n), part = n - full;
    row.innerHTML = `<p class="u-l"><b class="mono">0</b> ${name} <span class="g mono">${sub}</span></p><div class="u-sq">${'<i></i>'.repeat(full)}${part > 0.05 ? `<i class="part" style="--f:${part.toFixed(2)}"></i>` : ""}</div>`;
    $("#cv-units").appendChild(row);
    return { n, num: row.querySelector("b"), sq: [...row.querySelectorAll("i")] };
  });
  const cities = CITIES.map(([name, la, lo]) => [name, greatCircle(FRA, [la, lo])]).sort((a, b) => a[1] - b[1]);
  const lineMax = cities[cities.length - 1][1];
  const lineBox = $("#cv-line");
  lineBox.innerHTML = `<div class="ln-axis"><i class="ln-fill" id="ln-fill"></i><span class="ln-me mono" id="ln-me">Frankfurt</span></div>
    <ol class="ln-cities">${cities.map(([n, d]) => `<li style="--y:${(d / lineMax).toFixed(4)}"><span>${n}</span><span class="mono">${nf(Math.round(d / 10) * 10)} km</span></li>`).join("")}</ol>`;
  const lnFill = $("#ln-fill"), lnMe = $("#ln-me"), cityEls = [...lineBox.querySelectorAll("li")];
  let lastConv = -1;
  function updateConv(force) {
    const r = conv.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    const p = clamp(-r.top / Math.max(1, r.height - root.clientHeight) * 1.25, 0, 1), k = ease(p);
    if (!force && Math.abs(k - lastConv) < 1e-4) return;
    lastConv = k;
    $("#cv-h").textContent = nf(H * k);
    $("#cv-km").textContent = nf(totalKm * k);
    for (const u of unitRows) {
      const v = u.n * k;
      u.num.textContent = nf(v, v < 10 ? 1 : 0);
      u.sq.forEach((q, i) => q.classList.toggle("on", i < Math.floor(v + 1e-6) || (q.classList.contains("part") && k >= 0.999)));
    }
    const km = totalKm * k, f = km / lineMax;
    lnFill.style.transform = `scaleY(${f})`;
    lnMe.style.top = `${f * 100}%`;
    lnMe.textContent = k < 0.02 ? "Frankfurt" : `ich · ${nf(km)} km`;
    cityEls.forEach((li, i) => li.classList.toggle("on", cities[i][1] <= km));
  }

  // =====================================================================================
  // 5. CO₂: Punktraster, ein Punkt = 10 kg
  // =====================================================================================
  {
    const kg = (m) => (totalKm * CO2[m]) / 1000, grid = $("#co-grid"), cmp = $("#co-cmp"), keyB = $("#co-key-b");
    const total = Math.ceil(kg("flug") / 10), nZug = Math.round(kg("zug") / 10);
    grid.innerHTML = Array.from({ length: total }, (_, i) => `<i class="${i < nZug ? "a" : ""}" style="--d:${Math.max(0, i - nZug) * 4}ms"></i>`).join("");
    const dots = [...grid.children];
    const set = (m) => {
      const n = Math.round(kg(m) / 10);
      dots.forEach((d, i) => d.classList.toggle("b", i >= nZug && i < n));
      root.querySelectorAll(".co-sw button").forEach((b) => b.classList.toggle("on", b.dataset.m === m));
      keyB.textContent = CO2_NAME[m];
      cmp.innerHTML = `Mit ${m === "auto" ? "dem Auto" : "dem Flugzeug"}: <b>${nf(kg(m))} kg</b>, ${nf(kg(m) / kg("zug"), 1)}× so viel.<br><span class="g">${nf(kg(m) - kg("zug"))} kg gespart.</span>`;
    };
    root.querySelectorAll(".co-sw button").forEach((b) => b.addEventListener("click", () => set(b.dataset.m)));
    set("auto");
  }

  $("#s-to-map").addEventListener("click", () => onStation(null));

  // =====================================================================================
  // Scrollen, Einblenden, Hochzählen
  // =====================================================================================
  function countUp(n) {
    const v = Number(n.dataset.count), d = v < 100 && v % 1 ? 1 : 0, t0 = performance.now(), dur = reduced() ? 1 : 1400;
    const step = (now) => {
      const k = clamp((now - t0) / dur, 0, 1);
      n.textContent = nf(v * ease(k), d);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.querySelectorAll("[data-count]").forEach(countUp);
    io.unobserve(e.target);
  }), { root, threshold: 0.25 });
  root.querySelectorAll(".st-hero, .tiles, .chart, .co-head, .co-grid, .st-end").forEach((x) => io.observe(x));

  // Kopfzeile hell/dunkel je nach Abschnitt darunter
  const darkSecs = [...root.querySelectorAll("[data-dark]")];
  let visible = false;
  function headTone() {
    if (!visible) return;
    const dark = darkSecs.some((s) => { const r = s.getBoundingClientRect(); return r.top < 60 && r.bottom > 60; });
    document.body.classList.toggle("dark-top", dark);
  }
  let raf = 0;
  root.addEventListener("scroll", () => {
    hideTip();
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(false); headTone(); });
  }, { passive: true });
  new ResizeObserver(() => { if (visible) sizeYear(); }).observe(cv.parentElement);

  return {
    show() {
      visible = true;
      root.tabIndex = -1;
      root.focus({ preventScroll: true });
      sizeYear();
      update(true);
      headTone();
    },
    hide() { visible = false; document.body.classList.remove("dark-top"); hideTip(); },
  };
}
