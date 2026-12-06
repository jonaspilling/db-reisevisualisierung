// Tab "Stats": eine lange Seite zum Scrollen.
// 1. Start: die große Zahl
// 2. Das Jahr im Zeitraffer: die Karte bleibt stehen, Scrollen spielt alle Fahrten nacheinander ab (zurück = zurückspulen)
// 3. Alles zusammengezählt: Kennzahlen und vier Grafiken (Kilometer übers Jahr, Tagesband, Dauer/Strecke, Bahnhöfe)
// 4. Umgerechnet: Zeit im Zug in Folgen, Filmen, Nächten; Kilometer als gerade Linie ab Frankfurt (füllt sich beim Scrollen)
// 5. CO₂: dieselben Strecken mit Auto oder Flugzeug (Durchschnittswerte Umweltbundesamt)
import { nice, nf, hm, COS0, proj } from "./data.js";
import { storyFor, TAG_ORDER } from "./stories.js";
import { createBursts } from "./sparkle.js";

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
  // Anzeigetafel: jede Zeile klappt beim Scrollen wie bei einer Abfahrtstafel auf
  const hmin = (h) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, "0")} min`;
  const ROWS = [
    ["Kilometer gefahren", `${nf(totalKm)} km`],
    ["Fahrten", `${N}`],
    ["Zeit im Zug", hmin(H)],
    ["Bahnhöfe", `${stations.size}`],
    ["Halte unterwegs", `${stops}`],
    ["Umstiege", `${changes}`],
    ["Länder", `${lands.size}`],
    ["Tempo im Schnitt", `${nf(totalKm / H)} km/h`],
    ["Früheste Abfahrt", `${earliest.p.abfahrt}`],
    ["Längste Fahrt", `${nf(longest.km)} km`],
  ];
  const boardHtml = ROWS.map(([l, v]) => `<div class="bd-row"><span class="bd-l mono">${l}</span><span class="bd-v" aria-label="${v}">${[...v].map(() => "<i></i>").join("")}</span></div>`).join("");
  // Erzähltexte zwischen den Abschnitten (mit den echten Zahlen)
  const storied = trips.filter((t) => storyFor(t)), storyKm = storied.reduce((a, t) => a + t.km, 0);
  const inter = (txt) => `<section class="st-sec st-inter"><p class="in-text">${txt}</p></section>`;
  root.innerHTML = `
  <section class="st-sec st-hero">
    <p class="k mono">Langstrecken-Zugfahrten 2026</p>
    <h1 class="st-mega"><b data-count="${totalKm}">0</b><small>km</small></h1>
    <p class="st-h">${N} Fahrten, ${stations.size} Bahnhöfe,<br><span class="g">${nf(H)} Stunden im Zug.</span></p>
    <p class="st-lead">Alle meine Fernzugfahrten im Jahr 2026, aus meiner DB-Reisehistorie: zum Karneval nach Köln, zum 1. Mai nach Berlin, zwischen Uni und Zuhause und zu meiner Freundin nach Lille. Scrolle runter, hier ist die Geschichte dazu.</p>
    <p class="st-hint mono">Scrollen: das Jahr abspielen <i>↓</i></p>
  </section>

  ${inter(`Fangen wir vorn an: am ${dateLong(trips[0])}, mit der ersten von ${N} Fahrten. Danach geht es Fahrt für Fahrt durchs Jahr.`)}

  <section class="st-sec st-year dark" id="st-year" data-dark>
    <div class="sy-stage">
      <div class="sy-text">
        <p class="k mono">Das Jahr im Zeitraffer</p>
        <p class="sy-date" id="sy-date">${dateLong(trips[0])}</p>
        <p class="sy-route" id="sy-route">&nbsp;</p>
        <p class="sy-sub mono" id="sy-sub">&nbsp;</p>
        <p class="sy-story" id="sy-story"></p>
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

  ${inter(`Fast jede Fahrt hat einen Grund. <span class="g">${storied.length} von ${N} gehören zu vier Anlässen, das sind ${nf((storyKm / totalKm) * 100)} % aller meiner Kilometer.</span>`)}

  <section class="st-sec st-why">
    <div class="st-wrap">
      <p class="k mono">Warum ich unterwegs war</p>
      <h2 class="st-h">Vier Anlässe,<br><span class="g">ein Jahr auf Schienen.</span></h2>
      <div class="why" id="why"></div>
    </div>
  </section>

  ${inter(`Wie viel ist das jetzt alles? <span class="g">Zählen wir zusammen.</span>`)}

  <section class="st-sec st-board dark" id="st-story" data-dark>
    <div class="bd-stage">
      <div class="st-wrap">
        <p class="k mono">Alles zusammengezählt</p>
        <div class="bd-list" id="bd-list">${boardHtml}</div>
      </div>
    </div>
  </section>

  <section class="st-sec st-sum">
    <div class="st-wrap">
      <p class="k mono">Und im Detail</p>
      <div class="charts">
        <figure class="chart wide"><figcaption><b>Kilometer übers Jahr</b><span class="mono" id="cap-cum">jede Stufe ist eine Fahrt</span></figcaption><div id="c-cum"></div></figure>
        <figure class="chart"><figcaption><b>Mein Tag auf der Uhr</b><span class="mono" id="cap-day">jeder Bogen ist eine Fahrt, von Abfahrt bis Ankunft</span></figcaption><div id="c-day"></div></figure>
        <figure class="chart" id="f-race"><figcaption><b>Wie schnell war jede Fahrt?</b><span class="mono" id="cap-sc">Durchschnittstempo</span></figcaption><div class="race" id="c-race"></div><button type="button" class="pill dark go" id="race-go">Nochmal ▸</button></figure>
        <figure class="chart wide"><figcaption><b>Meine Bahnhöfe</b><span class="mono" id="cap-st">Größe = wie oft dort (Start, Ziel und jeder Halt zählen)</span></figcaption><div id="c-stmap"></div></figure>
      </div>
    </div>
  </section>

  ${inter(`${nf(totalKm)} Kilometer kann sich keiner vorstellen. <span class="g">Rechnen wir sie um.</span>`)}

  <section class="st-sec st-conv" id="st-conv">
    <div class="sc-stage">
      <div class="st-wrap">
        <p class="k mono">Umgerechnet</p>
        <div class="sc-cols">
          <div>
            <h2 class="st-h2"><b id="cv-h">0</b> Stunden<br><span class="g">im Zug sind …</span></h2>
            <div class="units" id="cv-units"></div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="st-sec st-globe dark" id="st-globe" data-dark>
    <div class="gl-stage">
      <canvas id="cv-map" aria-label="Globus: meine Kilometer als gerade Linie von Frankfurt in Richtung New York"></canvas>
      <aside class="gl-card" id="gl-card" aria-live="polite"></aside>
      <div class="gl-text">
        <p class="k mono">Eine gerade Linie</p>
        <h2 class="st-h2"><b id="cv-km">0</b> km<br><span class="g">von Frankfurt Richtung New York.</span></h2>
        <p class="mono sc-note" id="gl-note">Das sind ${nf((totalKm / 40075) * 100)} % des Erdumfangs und ${nf((totalKm / 384400) * 100, 1)} % des Wegs zum Mond.</p>
      </div>
    </div>
  </section>

  ${inter(`Bleibt die Frage nach dem Klima. <span class="g">Wie viel hätten dieselben Strecken mit Auto oder Flugzeug verbraucht?</span>`)}

  <section class="st-sec st-co2 dark" data-dark>
    <div class="st-wrap">
      <p class="k mono">Und das Klima?</p>
      <h2 class="st-h2">Dieselben ${nf(totalKm)} km<br><span class="g">mit drei Verkehrsmitteln.</span></h2>
      <div class="co-rows" id="co-rows"></div>
      <p class="co-sum" id="co-sum"></p>
      <p class="mono co-src">Rechnung: gefahrene Kilometer mal CO₂ pro Personenkilometer. Durchschnittswerte Umweltbundesamt 2024 (TREMOD): Fernzug ${CO2.zug} g, Auto ${CO2.auto} g (1,4 Personen im Auto), Inlandsflug ${CO2.flug} g (inkl. Nicht-CO₂-Effekte).</p>
    </div>
  </section>

  <section class="st-sec st-end">
    <h2 class="st-h">${N} Fahrten, vier Gründe.<br><span class="g">Fahr sie selbst nach: auf der Karte.</span></h2>
    <button type="button" class="pill dark go" id="s-to-map">Zur Karte →</button>
  </section>`;

  const $ = (s) => root.querySelector(s);
  // Funken im Halbton-Look: leuchten an bestimmten Stellen kurz auf (neben Zahlen, Überschriften, Tafelzeilen)
  const bursts = createBursts();
  // Wiederkehrende Funken: alle ein bis zwei Sekunden leuchtet irgendwo neben sichtbarem Text oder einer Zahl einer auf;
  // dazu einer, wenn der Zeiger über eine Überschrift oder Zahl fährt
  const SPARK_SEL = ".st-mega b, .st-h, .st-h2, .why-h, .in-text, .sy-route, .sy-date, .sy-clock, .sy-nums b, .bd-v, .u-l, .co-v, .st-lead, .gl-text h2, .why-n b, .why-p, .chart figcaption b, .co-sum";
  let sparkOn = false, sparkTimer = 0;
  function ambient() {
    const els = [...root.querySelectorAll(SPARK_SEL)].filter((e) => { const rr = e.getBoundingClientRect(); return rr.width > 24 && rr.height > 10 && rr.bottom > 100 && rr.top < innerHeight - 50; });
    if (els.length) {
      const e = els[(Math.random() * els.length) | 0], rr = e.getBoundingClientRect(), q = Math.random();
      let x, y;
      if (q < 0.45) { x = rr.right + 10 + Math.random() * 34; y = rr.top + Math.random() * rr.height; }
      else if (q < 0.8) { x = rr.left + Math.random() * Math.min(rr.width, 700); y = rr.top - 8 - Math.random() * 16; }
      else { x = rr.left - 12 - Math.random() * 28; y = rr.top + Math.random() * rr.height; }
      x = clamp(x, 24, innerWidth - 40); y = clamp(y, 100, innerHeight - 40);
      bursts.burst(x, y, { size: 0.7 + Math.random() * 0.8, sats: Math.random() < 0.5 ? 1 : 2, ink: e.closest(".dark") ? "255,255,255" : "17,17,17" });
    }
    sparkTimer = sparkOn ? setTimeout(ambient, 700 + Math.random() * 1300) : 0;
  }
  const coolUntil = new WeakMap();
  root.addEventListener("pointerover", (ev) => {
    if (ev.pointerType !== "mouse") return;
    const el = ev.target.closest && ev.target.closest(SPARK_SEL);
    if (!el || (coolUntil.get(el) || 0) > performance.now()) return;
    coolUntil.set(el, performance.now() + 1800);
    bursts.burst(ev.clientX + 16, ev.clientY - 10, { size: 0.8, sats: 1, ink: el.closest(".dark") ? "255,255,255" : "17,17,17" });
  });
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
    stMapRender();
    renderWhy();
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
    doneCv = document.createElement("canvas");
    doneCv.width = cv.width; doneCv.height = cv.height; doneKey = -1;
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
  function partial(t, k, c = cx) {
    const L = t.len * k;
    c.moveTo(X(t.pts[0]), Y(t.pts[0]));
    let i = 1;
    for (; i < t.pts.length && t.cum[i] <= L; i++) c.lineTo(X(t.pts[i]), Y(t.pts[i]));
    if (i >= t.pts.length) return t.pts[t.pts.length - 1];
    const f = (L - t.cum[i - 1]) / (t.cum[i] - t.cum[i - 1] || 1), a = t.pts[i - 1], b = t.pts[i];
    const p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    c.lineTo(X(p), Y(p));
    return p;
  }
  // Ebene mit den schon fertig gefahrenen Strecken: nur neu gezeichnet, wenn eine Fahrt dazukommt oder wegfällt
  // (sonst müssten bei jedem Scroll-Bild alle bisherigen Strecken mit tausenden Punkten neu gezogen werden)
  let doneCv = null, doneKey = -1;
  const MONO = getComputedStyle(root).getPropertyValue("--mono").trim() || "monospace";
  const lblW = new Map();
  function drawYear(u) {
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, cw, ch);
    if (bg) { cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(bg, 0, 0); cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    cx.lineJoin = cx.lineCap = "round";
    // gefahrene Strecken: halbdurchsichtig, oft gefahrene Abschnitte werden heller
    const cur = Math.min(N - 1, Math.floor(u));
    const kCur = clamp((u - cur) / DRIVE, 0, 1), doneN = cur + (kCur >= 1 ? 1 : 0);
    if (doneCv) {
      if (doneKey !== doneN) {
        doneKey = doneN;
        const dc = doneCv.getContext("2d");
        dc.setTransform(dpr, 0, 0, dpr, 0, 0);
        dc.clearRect(0, 0, cw, ch);
        dc.lineJoin = dc.lineCap = "round";
        dc.strokeStyle = "rgba(255,255,255,0.32)"; dc.lineWidth = 2;
        for (let i = 0; i < doneN; i++) { dc.beginPath(); partial(trips[i], 1, dc); dc.stroke(); }
      }
      cx.setTransform(1, 0, 0, 1, 0, 0); cx.drawImage(doneCv, 0, 0); cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // Bahnhöfe, sobald erreicht
    let nSt = 0;
    cx.font = `500 11px ${MONO}`;
    cx.textBaseline = "middle";
    for (const [s, at] of stFirst) {
      if (at > u + 1e-6) continue;
      nSt++;
      const x = X(s.w), y = Y(s.w), r = s.terminal ? 3.4 : 1.8;
      cx.fillStyle = "#fff"; cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fill();
      if (s.terminal) {
        const txt = short(s.key).toUpperCase();
        if (!lblW.has(txt)) lblW.set(txt, cx.measureText(txt).width);
        const right = x + 8 + lblW.get(txt) < cw - 4;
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
  const el = { date: $("#sy-date"), route: $("#sy-route"), sub: $("#sy-sub"), story: $("#sy-story"), clock: $("#sy-clock"), km: $("#sy-km"), h: $("#sy-h"), st: $("#sy-st") };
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
      const st = done ? null : storyFor(trips[cur]);
      el.story.innerHTML = st ? `<b class="mono">${st.tag}</b> ${st.line}` : "";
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
  function update(force) { updateYear(force); updateStory(force); updateConv(force); updateGlobe(force); }

const whyEl = $("#why");
  // =====================================================================================
  // 2b. Warum ich unterwegs war: ein Kapitel pro Anlass (die Texte kommen aus stories.js und den Fahrtdaten)
  // =====================================================================================
  const fmtRange = (a, b) => {
    const da = dateOf(a), db = dateOf(b);
    return da.getMonth() === db.getMonth() ? `${da.getDate()}.–${db.getDate()}. ${MONTHS_LONG[da.getMonth()]}` : `${dateLong(a)} bis ${dateLong(b)}`;
  };
  const dow = (t) => DAYS[dateOf(t).getDay()];
  const d6 = (t) => t.p.datum.slice(0, 6);
  const WHY = {
    Karneval: { title: "Köln", text: (L) => `Zum Karneval nach Köln: am ${dow(L[0])} hin, am ${dow(L[L.length - 1])} um ${L[L.length - 1].p.abfahrt} Uhr schon wieder zurück${L[L.length - 1] === earliest ? ", die früheste Abfahrt meines Jahres" : ""}.` },
    "1. Mai": { title: "Berlin", text: (L) => `Zum 1. Mai nach Berlin: hin am ${d6(L[0])}, zurück am ${d6(L[L.length - 1])} Zweimal ${nf(L[0].km)} km für ein langes Wochenende.` },
    Pendeln: { title: "München ⇄ Frankfurt", text: (L) => `Zwischen Uni und Zuhause: ${L.length}× dieselbe Strecke, jedes Mal rund ${hm(L.reduce((a, t) => a + t.minutes, 0) / L.length)}. Das sind ${nf((L.reduce((a, t) => a + t.km, 0) / totalKm) * 100)} % aller meiner Kilometer.` },
    Lille: { title: "Lille", text: (L) => `Zu meiner Freundin ins Auslandssemester nach Lille: hin am ${d6(L[0])}, zurück am ${d6(L[L.length - 1])} Mit ${nf(L[0].km)} km und ${hm(L[0].minutes)} meine längste Fahrt, und das gleich zweimal.` },
  };
  const whyGroups = TAG_ORDER.map((tag) => ({ tag, list: trips.filter((t) => storyFor(t)?.tag === tag).sort((a, b) => a.t0 - b.t0) })).filter((g) => g.list.length);
  function whyRoute(box, list) {
    const pts = list.flatMap((t) => t.pts);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const W2 = 640, H2 = 480, w = Math.max(x1 - x0, 90) * 1.3, h = Math.max(y1 - y0, 90) * 1.3, sc = Math.min(W2 / w, H2 / h), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const X = (p) => (W2 / 2 + (p[0] - cx) * sc).toFixed(1), Y = (p) => (H2 / 2 - (p[1] - cy) * sc).toFixed(1);
    const s = svg(W2, H2, "wr");
    s.style.overflow = "hidden";
    let d = "";
    for (const g of borders) g.forEach((p, i) => (d += `${i ? "L" : "M"}${X(p)},${Y(p)}`));
    if (d) node(s, "path", { d, class: "bd" });
    list.forEach((t, i) => {
      let dd = "";
      t.pts.forEach((p, j) => { if (j % 2 === 0 || j === t.pts.length - 1) dd += `${dd ? "L" : "M"}${X(p)},${Y(p)}`; });
      node(s, "path", { d: dd, class: "rt", pathLength: 1, style: `--d:${i * 160}ms` });
    });
    for (const st of new Set(list.flatMap((t) => [t.from, t.to]))) {
      node(s, "circle", { cx: X(st.w), cy: Y(st.w), r: 6, class: "dt" });
      const right = Number(X(st.w)) < W2 * 0.7;
      node(s, "text", { x: Number(X(st.w)) + (right ? 12 : -12), y: Number(Y(st.w)) + 4, class: "nm", "text-anchor": right ? "start" : "end" }, short(st.key));
    }
    box.innerHTML = "";
    box.appendChild(s);
  }
  function renderWhy() {
    if (!whyEl.children.length) {
      whyGroups.forEach((g, i) => {
        const L = g.list, km = L.reduce((a, t) => a + t.km, 0), min = L.reduce((a, t) => a + t.minutes, 0), cfg = WHY[g.tag];
        const art = document.createElement("article");
        art.className = "why-it";
        art.innerHTML = `<div class="why-t">
            <p class="k mono"><span>(0${i + 1})</span>${g.tag} · ${fmtRange(L[0], L[L.length - 1])}</p>
            <h3 class="why-h">${cfg.title}</h3>
            <p class="why-p">${cfg.text(L)}</p>
            <div class="why-n"><div><b>${L.length}</b><span class="mono">Fahrten</span></div><div><b>${nf(km)}</b><span class="mono">km</span></div><div><b>${nf(min / 60)}</b><span class="mono">Stunden</span></div></div>
            <button type="button" class="pill dark go">Mitfahren ▸</button>
          </div><div class="why-v"></div>`;
        art.querySelector("button").addEventListener("click", () => onTrip(L[0].no));
        whyEl.appendChild(art);
        io.observe(art);
      });
    }
    whyEl.querySelectorAll(".why-it").forEach((art, i) => whyRoute(art.querySelector(".why-v"), whyGroups[i].list));
  }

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
  // (b) Mein Tag auf der Uhr: jede Fahrt ein Bogen auf einem 24-Stunden-Ring (außen = spätere Fahrt)
  {
    const S = 540, C = S / 2, R0 = 74, Rm = C - 42, step = (Rm - R0) / (N - 1);
    const s = svg(S, S, "clock"), ang = (min) => (min / 1440) * Math.PI * 2 - Math.PI / 2, pt = (r, a) => [C + r * Math.cos(a), C + r * Math.sin(a)];
    // Nacht (22 bis 6 Uhr) leicht getönt
    const sector = (r1, r2, a0, a1) => { const [x1, y1] = pt(r2, a0), [x2, y2] = pt(r2, a1), [x3, y3] = pt(r1, a1), [x4, y4] = pt(r1, a0); return `M${x1},${y1} A${r2},${r2} 0 0 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 0 0 ${x4},${y4} Z`; };
    node(s, "path", { d: sector(R0 - 14, Rm + 14, ang(0), ang(360)), class: "night" });
    node(s, "path", { d: sector(R0 - 14, Rm + 14, ang(1320), ang(1440 + 360)), class: "night2" });
    for (let h = 0; h < 24; h += 3) {
      const a = ang(h * 60), [x1, y1] = pt(R0 - 14, a), [x2, y2] = pt(Rm + 14, a), [tx, ty] = pt(Rm + 28, a);
      node(s, "line", { x1, y1, x2, y2, class: "grid" });
      node(s, "text", { x: tx, y: ty + 4, class: "lbl", "text-anchor": "middle" }, `${h}`);
    }
    node(s, "text", { x: C, y: C - 6, class: "c-big", "text-anchor": "middle" }, "24 h");
    node(s, "text", { x: C, y: C + 16, class: "lbl", "text-anchor": "middle" }, "Uhrzeit");
    trips.forEach((t, i) => {
      const r = R0 + i * step, a0 = toMin(t.p.abfahrt), a1 = a0 + t.minutes;
      const [x0, y0] = pt(r, ang(a0)), [x1, y1] = pt(r, ang(a1)), d = `M${x0},${y0} A${r},${r} 0 ${t.minutes > 720 ? 1 : 0} 1 ${x1},${y1}`;
      const g = node(s, "g", { class: "arc-g" + (t === earliest || t === latest ? " hi" : "") });
      node(g, "circle", { cx: C, cy: C, r, class: "ring" });
      node(g, "path", { d, class: "arc", pathLength: 1, style: `--d:${i * 70}ms` });
      node(g, "path", { d, class: "hit" });
      hoverTrip(g, t);
    });
    $("#c-day").appendChild(s);
    $("#cap-day").textContent = `früheste Abfahrt ${earliest.p.abfahrt} Uhr, späteste Ankunft ${latest.p.ankunft} Uhr`;
  }
  // (c) Tempo: ein Balken pro Fahrt, so lang wie das Durchschnittstempo (der schnellste ganz voll, wie ein Tacho)
  let raceStart = () => {};
  {
    const box = $("#c-race"), vMax = kmh(fastest), DUR = 1700;
    box.innerHTML = `<div class="r-head mono"><span>Fahrt</span><span>Durchschnittstempo, Abfahrt bis Ankunft</span><span>Ø km/h</span></div>`;
    const rows = [];
    trips.slice().sort((a, b) => kmh(b) - kmh(a)).forEach((t, i) => {
      const v = kmh(t), row = document.createElement("button");
      row.type = "button"; row.className = "r-row" + (i === 0 ? " win1" : "");
      row.style.setProperty("--w", (v / vMax).toFixed(4));
      row.style.setProperty("--d", `${i * 40}ms`);
      row.innerHTML = `<span class="r-l mono">${t.p.datum.slice(0, 6)} ${short(t.p.start)} → ${short(t.p.ziel)}</span><span class="r-t"><i></i></span><b class="r-v mono"><span>0</span> <small>km/h</small></b>`;
      hoverTrip(row, t, ` · Ø ${nf(v)} km/h`);
      box.appendChild(row);
      rows.push([v, row.querySelector(".r-v span")]);
    });
    raceStart = () => {
      box.classList.remove("go"); void box.offsetWidth; box.classList.add("go");
      const t0 = performance.now();
      const step = (now) => {
        const k = reduced() ? 1 : clamp((now - t0) / DUR, 0, 1);
        for (const [v, s] of rows) s.textContent = nf(v * ease(k));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    $("#race-go").addEventListener("click", raceStart);
    $("#cap-sc").textContent = `Ø km/h je Fahrt, Halte eingerechnet · am schnellsten: ${short(fastest.p.start)} → ${short(fastest.p.ziel)}, ${nf(vMax)} km/h`;
  }
  // (d) Bahnhofs-Skyline: ein Haus pro Bahnhof, ein Quadrat pro Besuch (links die meistbesuchten)
  let stMapRender = () => {};
  {
    const box = $("#c-stmap"), list = [...stations.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
    const Wd = 1000, mx = 16, n = list.length, colW = (Wd - 2 * mx) / n, cell = Math.min(colW - 4, 20), gap = 2, maxV = list[0].visits;
    const top = 26, base = top + maxV * (cell + gap), Hh = base + 120;
    const s = svg(Wd, Hh, "sky");
    node(s, "line", { x1: 0, x2: Wd, y1: base + 1, y2: base + 1, class: "ground" });
    list.forEach((st, c) => {
      const x = mx + c * colW + (colW - cell) / 2, g = node(s, "g", { class: "bld" + (st.terminal ? " big" : "") });
      for (let i = 0; i < st.visits; i++) node(g, "rect", { x, y: base - (i + 1) * (cell + gap), width: cell, height: cell, class: "wd", style: `--d:${c * 22 + i * 40}ms` });
      node(g, "text", { x: x + cell / 2, y: base - st.visits * (cell + gap) - 6, class: "nn", "text-anchor": "middle" }, `${st.visits}`);
      const lx = x + cell / 2 + 3, ly = base + 12;
      node(g, "text", { x: lx, y: ly, class: "ln", "text-anchor": "end", transform: `rotate(-55 ${lx} ${ly})` }, short(st.key));
      node(g, "rect", { x: mx + c * colW, y: top - 20, width: colW, height: base - top + 130, class: "hit" });
      g.addEventListener("pointermove", (e) => showTip(e, `<b>${st.name}</b><span>${st.visits} ${st.visits === 1 ? "Besuch" : "Besuche"}${st.terminal ? ` · ${KLICK}: auf der Karte öffnen` : ""}</span>`));
      g.addEventListener("pointerleave", hideTip);
      if (st.terminal) g.addEventListener("click", () => { hideTip(); onStation(st.key); });
    });
    box.appendChild(s);
    const topS = list.slice(0, 3);
    $("#cap-st").textContent = `${n} Bahnhöfe, ein Quadrat pro Besuch · ${topS.map((x) => `${short(x.key)} ${x.visits}×`).join(", ")} · schwarz: dort gestartet oder angekommen`;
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
  // Globus (Orthografie): die Strecke wächst als echter Großkreis ab Frankfurt Richtung New York, der Globus dreht mit
  const D2R = Math.PI / 180;
  const cities = CITIES.map(([name, la, lo]) => ({ name, la, lo, d: greatCircle(FRA, [la, lo]) })).sort((a, b) => a.d - b.d);
  const ray = cities.find((c) => c.name === "New York") || cities[cities.length - 1];
  const brg = (() => { const p1 = FRA[0] * D2R, p2 = ray.la * D2R, dl = (ray.lo - FRA[1]) * D2R; return Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)); })();
  const dest = (km) => {
    const dl = km / 6371, p1 = FRA[0] * D2R, l1 = FRA[1] * D2R, p2 = Math.asin(Math.sin(p1) * Math.cos(dl) + Math.cos(p1) * Math.sin(dl) * Math.cos(brg));
    return [p2 / D2R, (l1 + Math.atan2(Math.sin(brg) * Math.sin(dl) * Math.cos(p1), Math.cos(dl) - Math.sin(p1) * Math.sin(p2))) / D2R];
  };
  // Küsten der Erde (Natural Earth, TopoJSON, liegt lokal in data/land.json)
  let coast = [];
  fetch("data/land.json").then((r) => r.json()).then((t) => {
    const [sx, sy] = t.transform.scale, [tx, ty] = t.transform.translate;
    const arcs = t.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
    const ring = (idx) => { const out = []; for (const i of idx) { const p = i >= 0 ? arcs[i] : arcs[~i].slice().reverse(); out.push(...(out.length ? p.slice(1) : p)); } return out; };
    for (const g of t.objects.land.geometries || [t.objects.land]) for (const poly of g.type === "Polygon" ? [g.arcs] : g.arcs) coast.push(ring(poly[0]));
    drawConv(gCur);
  }).catch(() => {});
  // Ziel der Linie: wo meine Kilometer in der Luftlinie enden (liegt in North Carolina, nahe dem Weiler Quaker Gap)
  const LAND = dest(totalKm), QG = [36.3557, -80.2878];
  const landTxt = `${nf(LAND[0], 3)}° N, ${nf(-LAND[1], 3)}° W`, qgKm = greatCircle(LAND, QG);
  $("#gl-card").innerHTML = `<p class="k mono">Hier komme ich an</p>
    <h3>Quaker Gap, North Carolina</h3>
    <p class="gl-c1">${nf(LAND[0], 3)}° N, ${nf(-LAND[1], 3)}° W: so weit käme ich mit meinen ${nf(totalKm)} Kilometern in gerader Linie, ${nf(qgKm, 1)} km südöstlich vom Ort.</p>
    <ul class="mono"><li>Stokes County, USA</li><li>kein eigener Stadtstatus, nur ein Weiler</li><li>ca. 8 km südwestlich von Danbury</li><li>nahe dem Hanging Rock State Park</li><li>332 m über dem Meer</li></ul>
    <p class="gl-src mono">Quelle: Wikipedia, OpenStreetMap</p>`;
  const cvm = $("#cv-map"), cmx = cvm.getContext("2d");
  let cmW = 0, cmH = 0, cmD = 1, gCur = 0, gTarget = 0;
  function sizeConvMap() {
    const r = cvm.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    cmD = Math.min(devicePixelRatio || 1, 2); cmW = r.width; cmH = r.height;
    cvm.width = Math.round(cmW * cmD); cvm.height = Math.round(cmH * cmD);
    cvm.style.width = cmW + "px"; cvm.style.height = cmH + "px";
    drawConv(gCur);
  }
  // Ablauf (p = Scrollposition 0..1): 0-0.10 an die Erde heranzoomen, 0.10-0.52 die Linie wächst, 0.52-0.60 Pause,
  // 0.58-0.95 hinein bis auf wenige Kilometer am Ziel, danach steht die Karte des Ortes
  const lerp = (a, b, t) => a + (b - a) * t;
  function drawConv(p) {
    if (!cmW) return;
    const k = ease(clamp((p - 0.1) / 0.42, 0, 1)), km = totalKm * k, zA = ease(clamp(p / 0.1, 0, 1));
    const cx0 = cmW * (cmW > 800 ? 0.6 : 0.5), cy0 = cmH * 0.54;
    const theta = Math.max(km / 6371, 0.03), Rwhole = Math.min(cmW, cmH) * 0.42;
    const fit = clamp((cmW > 800 ? 0.52 : 0.8) * cmW / (2 * Math.sin(Math.min(theta, 2.4) / 2)), Rwhole, cmH * 2.4);
    let R = Rwhole + (fit - Rwhole) * zA, [la0, lo0] = dest(km * 0.5);
    // Schlussanflug: Mittelpunkt wandert zum Ziel, Radius wächst auf (fast) Straßenmaßstab
    // Das Ziel bleibt im Blick: der Radius wächst gleichmäßig (im Logarithmus), der Bildmittelpunkt wandert so zum Ziel,
    // dass dessen Position auf dem Bildschirm gleichmäßig zur Bildmitte gleitet (kein Pendeln, keine Kurve)
    const zB = clamp((p - 0.58) / 0.37, 0, 1);
    if (zB > 0) {
      const Rend = (cmW / 9) * 6371, t = zB * zB * (3 - 2 * zB), Ls = Math.log(Rend / R), f = Math.exp(-Ls * t) * (1 - t);
      R *= Math.exp(Ls * t);
      la0 = LAND[0] + (la0 - LAND[0]) * f; lo0 = LAND[1] + (lo0 - LAND[1]) * f;
    }
    const s0 = Math.sin(la0 * D2R), c0 = Math.cos(la0 * D2R), pxKm = R / 6371;
    const P = (la, lo) => {
      const pp = la * D2R, l = (lo - lo0) * D2R, cp = Math.cos(pp), cl = Math.cos(l), zz = s0 * Math.sin(pp) + c0 * cp * cl;
      return [cx0 + R * cp * Math.sin(l), cy0 - R * (c0 * Math.sin(pp) - s0 * cp * cl), zz];
    };
    cmx.setTransform(cmD, 0, 0, cmD, 0, 0);
    cmx.clearRect(0, 0, cmW, cmH);
    cmx.lineJoin = cmx.lineCap = "round";
    // Kugel (dunkel), Land etwas heller; sehr nah dran ist alles Land
    if (R < 150000) {
      cmx.beginPath(); cmx.arc(cx0, cy0, R, 0, 7); cmx.fillStyle = "#1b1b1b"; cmx.fill();
      cmx.fillStyle = "#303030";
      for (const g of coast) {
        cmx.beginPath();
        let any = false;
        for (let i = 0; i < g.length; i++) {
          let [x, y, zz] = P(g[i][1], g[i][0]);
          if (zz >= 0) any = true;
          else { const dx = x - cx0, dy = y - cy0, l = Math.hypot(dx, dy) || 1; x = cx0 + (dx / l) * R; y = cy0 + (dy / l) * R; }
          i ? cmx.lineTo(x, y) : cmx.moveTo(x, y);
        }
        if (any) { cmx.closePath(); cmx.fill(); }
      }
    } else { cmx.fillStyle = "#303030"; cmx.fillRect(0, 0, cmW, cmH); }
    // Gradnetz: der Abstand passt sich dem Maßstab an (30° bis 0,01°), gezeichnet wird nur das Sichtfenster
    const degPx = R * D2R, STEPS = [30, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01];
    let gs = STEPS[0];
    for (const s of STEPS) if (s * degPx >= 110) gs = s;
    const span = Math.min(180, (Math.max(cmW, cmH) / degPx) * 0.9 + gs), spanLon = Math.min(180, span / Math.max(0.2, c0));
    const latLo = Math.max(-90, la0 - span), latHi = Math.min(90, la0 + span), lonLo = lo0 - spanLon, lonHi = lo0 + spanLon;
    cmx.strokeStyle = "rgba(255,255,255,0.09)"; cmx.lineWidth = 0.8; cmx.beginPath();
    const line = (pts) => { let pen = false; for (const [la, lo] of pts) { const [x, y, zz] = P(la, lo); if (zz < 0) { pen = false; continue; } pen ? cmx.lineTo(x, y) : cmx.moveTo(x, y); pen = true; } };
    const nS = 56;
    for (let lo = Math.floor(lonLo / gs) * gs; lo <= lonHi; lo += gs) { const pts = []; for (let i = 0; i <= nS; i++) pts.push([latLo + ((latHi - latLo) * i) / nS, lo]); line(pts); }
    for (let la = Math.max(-90, Math.floor(latLo / gs) * gs); la <= latHi; la += gs) { const pts = []; for (let i = 0; i <= nS; i++) pts.push([la, lonLo + ((lonHi - lonLo) * i) / nS]); line(pts); }
    cmx.stroke();
    // Strecke als Großkreis, mit Leuchten, alle 1.000 km eine Marke
    if (km > 1) {
      const pts = [];
      for (let s = Math.max(0, km - 9000); s <= km; s += Math.max(15, km / 220)) pts.push(dest(s));
      pts.push(dest(km));
      if (km < 9000) pts.unshift(dest(0));
      const draw = () => { cmx.beginPath(); let pen = false; for (const [la, lo] of pts) { const [x, y, zz] = P(la, lo); if (zz < 0) { pen = false; continue; } pen ? cmx.lineTo(x, y) : cmx.moveTo(x, y); pen = true; } cmx.stroke(); };
      cmx.strokeStyle = "rgba(255,255,255,0.18)"; cmx.lineWidth = 12; draw();
      cmx.strokeStyle = "#fff"; cmx.lineWidth = 3.5; draw();
      if (pxKm < 5) {
        cmx.font = "500 11px 'IBM Plex Mono', monospace"; cmx.textAlign = "center";
        for (let s = 1000; s <= km; s += 1000) {
          const [la, lo] = dest(s), [x, y, zz] = P(la, lo);
          if (zz < 0.05) continue;
          cmx.beginPath(); cmx.arc(x, y, 4, 0, 7); cmx.fillStyle = "#1b1b1b"; cmx.fill(); cmx.lineWidth = 2; cmx.strokeStyle = "#fff"; cmx.stroke();
          cmx.fillStyle = "rgba(255,255,255,0.8)"; cmx.fillText(`${nf(s)} km`, x, y - 12);
        }
      }
    }
    // Frankfurt, New York und die Spitze
    const mark = (la, lo, label, on) => {
      const [x, y, zz] = P(la, lo);
      if (zz < 0.02 || (x < 520 && y < 360) || x < -50 || x > cmW + 50 || y < -50 || y > cmH + 50) return;
      cmx.beginPath(); cmx.arc(x, y, 9, 0, 7); cmx.fillStyle = on ? "#fff" : "#1b1b1b"; cmx.fill(); cmx.lineWidth = 3; cmx.strokeStyle = on ? "#1b1b1b" : "#fff"; cmx.stroke();
      cmx.font = "500 18px 'Hanken Grotesk', sans-serif"; cmx.textAlign = "left";
      cmx.fillStyle = on ? "#fff" : "rgba(255,255,255,0.55)"; cmx.fillText(label, x + 16, y + (label.startsWith("New") ? 32 : 6));
    };
    mark(FRA[0], FRA[1], "Frankfurt", true);
    mark(ray.la, ray.lo, `New York · ${nf(Math.round(ray.d / 10) * 10)} km`, km >= ray.d);
    const [hx, hy, hz] = P(...dest(km));
    if (k > 0.02 && hz > 0 && pxKm < 8) { cmx.beginPath(); cmx.arc(hx, hy, 7, 0, 7); cmx.fillStyle = "#fff"; cmx.fill(); cmx.lineWidth = 3; cmx.strokeStyle = "#1b1b1b"; cmx.stroke(); }
    // Ziel: Zielscheibe, Ort, Maßstab
    if (pxKm > 0.6 && k >= 0.999) {
      const a = clamp((pxKm - 0.6) / 2, 0, 1), [lx, ly] = P(LAND[0], LAND[1]), [qx, qy] = P(QG[0], QG[1]);
      cmx.globalAlpha = a;
      cmx.strokeStyle = "#fff"; cmx.fillStyle = "#fff";
      cmx.lineWidth = 2; cmx.beginPath(); cmx.arc(lx, ly, 26, 0, 7); cmx.stroke();
      cmx.lineWidth = 1; cmx.beginPath(); cmx.arc(lx, ly, 46, 0, 7); cmx.stroke();
      cmx.beginPath(); cmx.arc(lx, ly, 8, 0, 7); cmx.fill();
      cmx.font = "500 20px 'Hanken Grotesk', sans-serif"; cmx.textAlign = "left";
      cmx.fillText("Hier komme ich an", lx + 56, ly - 4);
      cmx.font = "500 11px 'IBM Plex Mono', monospace"; cmx.fillStyle = "rgba(255,255,255,0.7)"; cmx.fillText(landTxt, lx + 56, ly + 16);
      if (Math.hypot(qx - lx, qy - ly) > 70) {
        cmx.setLineDash([3, 5]); cmx.strokeStyle = "rgba(255,255,255,0.5)"; cmx.lineWidth = 1; cmx.beginPath(); cmx.moveTo(lx, ly); cmx.lineTo(qx, qy); cmx.stroke(); cmx.setLineDash([]);
        cmx.beginPath(); cmx.arc(qx, qy, 5, 0, 7); cmx.fillStyle = "#1b1b1b"; cmx.fill(); cmx.strokeStyle = "#fff"; cmx.lineWidth = 2; cmx.stroke();
        cmx.fillStyle = "#fff"; cmx.font = "500 16px 'Hanken Grotesk', sans-serif"; cmx.fillText("Quaker Gap", qx + 12, qy + 5);
        cmx.fillStyle = "rgba(255,255,255,0.7)"; cmx.font = "500 11px 'IBM Plex Mono', monospace"; cmx.fillText(`${nf(qgKm, 1)} km entfernt`, qx + 12, qy + 22);
      }
      // Maßstabsbalken
      let len = 1, px = 0;
      for (const L of [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50]) { len = L; px = L * pxKm; if (px >= 90) break; }
      cmx.fillStyle = "#fff"; cmx.fillRect(40, cmH - 40, px, 3); cmx.fillRect(40, cmH - 46, 2, 9); cmx.fillRect(40 + px - 2, cmH - 46, 2, 9);
      cmx.font = "500 11px 'IBM Plex Mono', monospace"; cmx.textAlign = "left"; cmx.fillText(`${nf(len, len < 1 ? 1 : 0)} km`, 40, cmH - 54);
      cmx.globalAlpha = 1;
    }
  }
  let lastConv = -1;
  function updateConv(force) {
    const r = conv.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    const p = clamp(-r.top / Math.max(1, r.height - root.clientHeight) * 1.25, 0, 1), k = ease(p);
    if (!force && Math.abs(k - lastConv) < 1e-4) return;
    lastConv = k;
    $("#cv-h").textContent = nf(H * k);
    for (const u of unitRows) {
      const v = u.n * k;
      u.num.textContent = nf(v, v < 10 ? 1 : 0);
      u.sq.forEach((q, i) => q.classList.toggle("on", i < Math.floor(v + 1e-6) || (q.classList.contains("part") && k >= 0.999)));
    }
  }
  const globeSec = $("#st-globe"), glCard = $("#gl-card");
  let gRaf = 0, glOn = false;
  // Die gezeigte Position folgt der Scrollposition mit Trägheit: gleitet statt zu ruckeln
  function glide() {
    gRaf = 0;
    const dlt = gTarget - gCur;
    gCur = Math.abs(dlt) < 2e-4 || reduced() ? gTarget : gCur + dlt * 0.1;
    drawConv(gCur);
    const on = gCur > 0.9;
    if (on && !glOn) bursts.at(glCard, { corner: "tl", size: 1.2, ink: "255,255,255" });
    glOn = on;
    glCard.classList.toggle("on", on);
    if (gCur !== gTarget) gRaf = requestAnimationFrame(glide);
  }
  function updateGlobe(force) {
    const r = globeSec.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    gTarget = clamp(-r.top / Math.max(1, r.height - root.clientHeight), 0, 1);
    const k = ease(clamp((gTarget - 0.1) / 0.42, 0, 1));
    $("#cv-km").textContent = nf(totalKm * k);
    if (force) gCur = gTarget;
    if (force || !gRaf) { if (force) { drawConv(gCur); glCard.classList.toggle("on", gCur > 0.9); } else gRaf = requestAnimationFrame(glide); }
  }

  // Die Anzeigetafel: beim Scrollen klappen die Zeilen nacheinander auf (zurückscrollen leert sie wieder)
  const storySec = $("#st-story");
  const bdRows = [...root.querySelectorAll(".bd-row")].map((row, i) => ({ cells: [...row.querySelectorAll(".bd-v i")], val: [...ROWS[i][1]], on: false, tm: 0 }));
  const GL = "ABCDEFGHJKLMNPRSTUVWXYZ";
  function flipRow(r, show) {
    cancelAnimationFrame(r.tm);
    r.on = show;
    if (!show) { r.cells.forEach((c) => { c.textContent = ""; c.classList.remove("on"); }); return; }
    const t0 = performance.now();
    const step = (now) => {
      let busy = false;
      r.cells.forEach((c, i) => {
        const ch = r.val[i], k = (now - t0 - i * 70) / 380;
        if (k < 0) { busy = true; return; }
        c.classList.add("on");
        if (k >= 1 || reduced() || !/[0-9A-Za-zäöüÄÖÜ]/.test(ch)) c.textContent = ch === " " ? "" : ch;
        else { busy = true; c.textContent = /[0-9]/.test(ch) ? String(Math.floor(Math.random() * 10)) : GL[(Math.random() * GL.length) | 0]; }
      });
      if (busy) r.tm = requestAnimationFrame(step);
      else bursts.at(r.cells[0].parentElement, { corner: "l", size: 0.65, sats: 1, ink: "255,255,255" });
    };
    r.tm = requestAnimationFrame(step);
  }
  function updateStory(force) {
    const r = storySec.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    const p = clamp(-r.top / Math.max(1, r.height - root.clientHeight), 0, 1), n = Math.min(bdRows.length, Math.floor(clamp(p / 0.78, 0, 1) * bdRows.length + 0.999));
    bdRows.forEach((row, i) => { if ((i < n) !== row.on) flipRow(row, i < n); });
  }

  // =====================================================================================
  // 5. CO₂: drei Balken, alles in Kilogramm
  // =====================================================================================
  {
    const kg = (m) => (totalKm * CO2[m]) / 1000, box = $("#co-rows"), max = kg("flug"), z = kg("zug");
    const LABEL = { zug: "Mit dem Zug", auto: "Mit dem Auto", flug: "Mit dem Flugzeug" };
    for (const mm of ["zug", "auto", "flug"]) {
      const row = document.createElement("div");
      row.className = "co-row " + mm;
      row.style.setProperty("--w", (kg(mm) / max).toFixed(4));
      row.innerHTML = `<span class="co-l">${LABEL[mm]}${mm === "zug" ? ` <em class="mono">so bin ich gefahren</em>` : ""}</span>
        <span class="co-b"><i></i></span>
        <b class="co-v"><span data-count="${kg(mm)}">0</span> <small>kg CO₂</small></b>
        <span class="co-x mono">${mm === "zug" ? "Mein Wert" : `${nf(kg(mm) / z, 1)}× so viel · +${nf(kg(mm) - z)} kg`}</span>`;
      box.appendChild(row);
    }
    $("#co-sum").innerHTML = `Mit dem Flugzeug hätte dieselbe Strecke <b>${nf(kg("flug") / z, 1)}× so viel</b> CO₂ verursacht, mit dem Auto <b>${nf(kg("auto") / z, 1)}× so viel</b>.`;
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
      else if (n.closest(".st-hero")) bursts.at(n, { corner: "r", dx: 70, dy: -n.offsetHeight * 0.28, size: 1.7 });
      else bursts.at(n, { corner: "r", size: 0.9, ink: n.closest(".dark") ? "255,255,255" : "17,17,17" });
    };
    requestAnimationFrame(step);
  }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.querySelectorAll("[data-count]").forEach(countUp);
    if (e.target.id === "f-race") raceStart();
    // Funken beim Erscheinen: neben der Überschrift eines Anlasses, am Ende eines Erzähltexts, am Schluss
    if (e.target.classList.contains("why-it")) setTimeout(() => bursts.at(e.target.querySelector(".why-h"), { corner: "r", size: 1.3 }), 650);
    if (e.target.classList.contains("in-text")) setTimeout(() => {
      const rg = document.createRange();
      rg.selectNodeContents(e.target);
      const rs = rg.getClientRects(), l = rs[rs.length - 1];
      if (l && l.top > 0 && l.top < innerHeight) bursts.burst(l.right + 24, l.top + l.height * 0.3, { size: 1.3 });
    }, 1000);
    if (e.target.classList.contains("st-end")) setTimeout(() => bursts.at(e.target.querySelector(".st-h"), { corner: "r", size: 1.5, dy: -20 }), 700);
    io.unobserve(e.target);
  }), { root, threshold: 0.25 });
  root.querySelectorAll(".st-hero, .chart, .co-rows, .st-end, .in-text").forEach((x) => io.observe(x));

  renderWhy();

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
  new ResizeObserver(() => { if (visible) sizeConvMap(); }).observe(cvm.parentElement);

  return {
    show() {
      visible = true;
      sparkOn = true; if (!sparkTimer) sparkTimer = setTimeout(ambient, 900);
      root.tabIndex = -1;
      root.focus({ preventScroll: true });
      sizeYear();
      sizeConvMap();
      update(true);
      headTone();
    },
    hide() { visible = false; sparkOn = false; clearTimeout(sparkTimer); sparkTimer = 0; document.body.classList.remove("dark-top"); hideTip(); },
  };
}
