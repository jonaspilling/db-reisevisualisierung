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
  // Ein langer Satz, Wort für Wort beim Scrollen: die Zahlen darin sind hervorgehoben
  const SEG = [
    ["Ich bin ", 0], [`${nf(totalKm)} km`, 1], [" gefahren, in ", 0], [`${N} Fahrten`, 1], [" mit ", 0], [`${trains.length} Zügen`, 1], [". Ich saß ", 0], [`${nf(H)} Stunden`, 1],
    [" im Zug, kam an ", 0], [`${stops} Halten`, 1], [" vorbei und bin ", 0], [`${changes}× umgestiegen`, 1], [". Dabei habe ich ", 0], [`${lands.size} Länder`, 1], [" und ", 0], [`${stations.size} Bahnhöfe`, 1],
    [" gesehen, im Schnitt mit ", 0], [`${nf(totalKm / H)} km/h`, 1], [". Die früheste Abfahrt war um ", 0], [`${earliest.p.abfahrt} Uhr`, 1], [", die späteste Ankunft um ", 0], [`${latest.p.ankunft} Uhr`, 1],
    [". Die längste Fahrt: ", 0], [`${nf(longest.km)} km`, 1], [" am Stück.", 0],
  ];
  // Zahlen-Wortgruppen bleiben zusammen in einer Marke; Satzzeichen kleben am Wort davor (kein Leerzeichen)
  const words = SEG.flatMap(([t, n]) => {
    if (n) return [{ h: `<span class="w n">${t}</span>` }];
    const out = [], punct = t.match(/^[.,:]+/);
    if (punct) { out.push({ h: `<span class="w">${punct[0]}</span>`, glue: true }); t = t.slice(punct[0].length); }
    for (const w of t.split(" ").filter(Boolean)) out.push({ h: `<span class="w">${w}</span>` });
    return out;
  });
  const wordsHtml = words.map((w, i) => (i && !w.glue ? " " : "") + w.h).join("");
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

  <section class="st-sec st-story" id="st-story">
    <div class="ss-stage">
      <div class="st-wrap">
        <p class="k mono">Alles zusammengezählt</p>
        <p class="ss-text" id="ss-text" aria-label="Zusammenfassung">${wordsHtml}</p>
      </div>
    </div>
  </section>

  <section class="st-sec st-sum">
    <div class="st-wrap">
      <p class="k mono">In Grafiken</p>
      <div class="charts">
        <figure class="chart wide"><figcaption><b>Kilometer übers Jahr</b><span class="mono" id="cap-cum">jede Stufe ist eine Fahrt</span></figcaption><div id="c-cum"></div></figure>
        <figure class="chart"><figcaption><b>Mein Tag auf der Uhr</b><span class="mono" id="cap-day">jeder Bogen ist eine Fahrt, von Abfahrt bis Ankunft</span></figcaption><div id="c-day"></div></figure>
        <figure class="chart" id="f-race"><figcaption><b>Wer war am schnellsten?</b><span class="mono" id="cap-sc">alle starten gleichzeitig, jede so schnell wie in echt</span></figcaption><div class="race" id="c-race"></div><button type="button" class="pill dark go" id="race-go">Nochmal ▸</button></figure>
        <figure class="chart wide"><figcaption><b>Meine Bahnhöfe</b><span class="mono" id="cap-st">Größe = wie oft dort (Start, Ziel und jeder Halt zählen)</span></figcaption><div id="c-stmap"></div></figure>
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
            <div class="cvmap"><canvas id="cv-map" aria-label="Karte: mein Kilometerstand als gerade Linie ab Frankfurt, mit Städten in echter Entfernung und Richtung"></canvas></div>
            <p class="mono sc-note">Das sind ${nf((totalKm / 40075) * 100)} % des Erdumfangs und ${nf((totalKm / 384400) * 100, 1)} % des Wegs zum Mond.</p>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="st-sec st-co2 dark" data-dark>
    <div class="st-wrap">
      <p class="k mono">CO₂</p>
      <h2 class="st-h2">Dieselben ${nf(totalKm)} km<br><span class="g">mit drei Verkehrsmitteln.</span></h2>
      <div class="co-rows" id="co-rows"></div>
      <p class="co-sum" id="co-sum"></p>
      <p class="mono co-src">Rechnung: gefahrene Kilometer mal CO₂ pro Personenkilometer. Durchschnittswerte Umweltbundesamt 2024 (TREMOD): Fernzug ${CO2.zug} g, Auto ${CO2.auto} g (1,4 Personen im Auto), Inlandsflug ${CO2.flug} g (inkl. Nicht-CO₂-Effekte).</p>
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
    stMapRender();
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
  function update(force) { updateYear(force); updateStory(force); updateConv(force); }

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
  // (c) Rennen: alle Fahrten starten gleichzeitig, jede mit ihrem echten Durchschnittstempo
  let raceStart = () => {};
  {
    const box = $("#c-race"), BASE = 2800, vMax = kmh(fastest);
    trips.slice().sort((a, b) => kmh(b) - kmh(a)).forEach((t, i) => {
      const v = kmh(t), row = document.createElement("button");
      row.type = "button"; row.className = "r-row" + (i === 0 ? " win1" : "");
      row.style.setProperty("--dur", `${(BASE * vMax) / v}ms`);
      row.innerHTML = `<span class="r-l mono">${t.p.datum.slice(0, 6)} ${short(t.p.start)} → ${short(t.p.ziel)}</span><span class="r-t"><i></i></span><b class="r-v mono">${nf(v)} <small>km/h</small></b>`;
      hoverTrip(row, t, ` · ${nf(v)} km/h`);
      box.appendChild(row);
    });
    raceStart = () => { box.classList.remove("go"); void box.offsetWidth; box.classList.add("go"); };
    $("#race-go").addEventListener("click", raceStart);
    $("#cap-sc").textContent = `am schnellsten: ${short(fastest.p.start)} → ${short(fastest.p.ziel)}, ${nf(vMax)} km/h`;
  }
  // (d) Bahnhöfe als Blasen auf der Karte: Größe = wie oft ich dort war
  let stMapRender = () => {};
  {
    const box = $("#c-stmap"), Wd = 780, mg = 40, bw = bx1 - bx0, bh = by1 - by0, sc2 = (Wd - 2 * mg) / bw, Hh = bh * sc2 + 2 * mg;
    const X = (p) => mg + (p[0] - bx0) * sc2, Y = (p) => mg + (by1 - p[1]) * sc2;
    stMapRender = () => {
      box.innerHTML = "";
      const s = svg(Wd, Hh, "stmap");
      let d = "";
      for (const g of borders) g.forEach((p, i) => (d += `${i ? "L" : "M"}${X(p).toFixed(1)},${Y(p).toFixed(1)}`));
      if (d) node(s, "path", { d, class: "bd" });
      const list = [...stations.values()].sort((a, b) => b.visits - a.visits);
      list.slice().reverse().forEach((st, i) => {
        const x = X(st.w), y = Y(st.w), r = 3.5 + Math.sqrt(st.visits) * 4;
        const g = node(s, "g", { class: "bub" + (st.terminal ? " big" : "") });
        node(g, "circle", { cx: x, cy: y, r, class: "b-c", style: `--d:${i * 25}ms` });
        node(g, "circle", { cx: x, cy: y, r: Math.max(r + 8, 16), class: "hit" });
        if (st.terminal) {
          const left = x > Wd * 0.8 || /Augsburg/.test(st.key);
          node(g, "text", { x: x + (left ? -r - 7 : r + 7), y: y + 4, class: "b-l", "text-anchor": left ? "end" : "start" }, `${short(st.key)} ${st.visits}×`);
        }
        g.addEventListener("pointermove", (e) => showTip(e, `<b>${st.name}</b><span>${st.visits}× dort${st.terminal ? ` · ${KLICK}: auf der Karte öffnen` : ""}</span>`));
        g.addEventListener("pointerleave", hideTip);
        if (st.terminal) g.addEventListener("click", () => { hideTip(); onStation(st.key); });
      });
      box.appendChild(s);
    };
    stMapRender();
    const topS = [...stations.values()].sort((a, b) => b.visits - a.visits).slice(0, 3);
    $("#cap-st").textContent = `${topS.map((x) => `${short(x.key)} ${x.visits}×`).join(", ")} · ${KLICK} auf einen großen Bahnhof: öffnen`;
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
  // Abstandstreue Azimutalprojektion um Frankfurt: Entfernung vom Mittelpunkt = echte Kilometer
  const D2R = Math.PI / 180, la0 = FRA[0] * D2R, lo0 = FRA[1] * D2R;
  const az = (la, lo) => {
    const p = la * D2R, l = lo * D2R - lo0, cc = Math.sin(la0) * Math.sin(p) + Math.cos(la0) * Math.cos(p) * Math.cos(l), c = Math.acos(clamp(cc, -1, 1)), k = c < 1e-9 ? 1 : c / Math.sin(c);
    return [6371 * k * Math.cos(p) * Math.sin(l), 6371 * k * (Math.cos(la0) * Math.sin(p) - Math.sin(la0) * Math.cos(p) * Math.cos(l))];
  };
  const cities = CITIES.map(([name, la, lo]) => { const [x, y] = az(la, lo); return { name, d: greatCircle(FRA, [la, lo]), x, y }; }).sort((a, b) => a.d - b.d);
  const ray = cities.find((c) => c.name === "New York") || cities[cities.length - 1];
  const RV = 9600; // so viele Kilometer reicht der Kartenrand
  const cvm = $("#cv-map"), cmx = cvm.getContext("2d");
  let cmW = 0, cmH = 0, cmD = 1, bAz = null, bAzFor = null, lastK = 0;
  function sizeConvMap() {
    const r = cvm.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    cmD = Math.min(devicePixelRatio || 1, 2); cmW = r.width; cmH = r.height;
    cvm.width = Math.round(cmW * cmD); cvm.height = Math.round(cmH * cmD);
    cvm.style.width = cmW + "px"; cvm.style.height = cmH + "px";
    drawConv(lastK);
  }
  function drawConv(k) {
    if (!cmW) return;
    const km = totalKm * k, cx0 = cmW / 2, cy0 = cmH / 2, sc3 = Math.min(cmW, cmH) / 2 / RV * 0.96;
    const Xc = (x) => cx0 + x * sc3, Yc = (y) => cy0 - y * sc3;
    cmx.setTransform(cmD, 0, 0, cmD, 0, 0);
    cmx.clearRect(0, 0, cmW, cmH);
    // Entfernungsringe
    cmx.lineWidth = 1; cmx.strokeStyle = "#ececec"; cmx.fillStyle = "#b0b0b0"; cmx.font = "10px 'IBM Plex Mono', monospace"; cmx.textAlign = "center";
    for (let rk = 2000; rk <= 8000; rk += 2000) {
      cmx.beginPath(); cmx.arc(cx0, cy0, rk * sc3, 0, 7); cmx.stroke();
      cmx.fillText(`${nf(rk)} km`, cx0, cy0 - rk * sc3 - 4);
    }
    // Umrisse (Europa) in dieser Projektion
    if (borders.length && bAzFor !== borders) { bAz = borders.map((g) => g.map((p) => { const [lo, la] = lonlat(p); return az(la, lo); })); bAzFor = borders; }
    if (bAz) {
      cmx.strokeStyle = "rgba(17,17,17,0.22)"; cmx.lineWidth = 0.8; cmx.beginPath();
      for (const g of bAz) g.forEach((p, i) => (i ? cmx.lineTo(Xc(p[0]), Yc(p[1])) : cmx.moveTo(Xc(p[0]), Yc(p[1]))));
      cmx.stroke();
    }
    // Kreis und gerade Linie meiner Kilometer
    cmx.beginPath(); cmx.arc(cx0, cy0, km * sc3, 0, 7); cmx.fillStyle = "rgba(17,17,17,0.05)"; cmx.fill();
    cmx.setLineDash([4, 5]); cmx.strokeStyle = "#111"; cmx.lineWidth = 1.2; cmx.stroke(); cmx.setLineDash([]);
    const ux = ray.x / ray.d, uy = ray.y / ray.d, ex = Xc(ux * km), ey = Yc(uy * km);
    cmx.beginPath(); cmx.moveTo(cx0, cy0); cmx.lineTo(ex, ey); cmx.lineWidth = 3; cmx.strokeStyle = "#111"; cmx.lineCap = "round"; cmx.stroke();
    // Städte
    cmx.font = "500 12px 'Hanken Grotesk', sans-serif";
    for (const c of cities) {
      const x = Xc(c.x), y = Yc(c.y), on = c.d <= km;
      cmx.beginPath(); cmx.arc(x, y, on ? 5 : 3.5, 0, 7); cmx.fillStyle = on ? "#111" : "#fff"; cmx.fill(); cmx.lineWidth = 1.5; cmx.strokeStyle = on ? "#111" : "#b0b0b0"; cmx.stroke();
      const lft = x > cmW - 90 || c.name === "Lissabon";
      cmx.fillStyle = on ? "#111" : "#a8a8a8"; cmx.textAlign = lft ? "right" : "left";
      cmx.fillText(c.name, x + (lft ? -9 : 9), y + 4);
    }
    // Frankfurt und Spitze
    cmx.beginPath(); cmx.arc(cx0, cy0, 6, 0, 7); cmx.fillStyle = "#111"; cmx.fill(); cmx.lineWidth = 3; cmx.strokeStyle = "#fff"; cmx.stroke();
    cmx.fillStyle = "#111"; cmx.textAlign = "right"; cmx.fillText("Frankfurt", cx0 - 10, cy0 - 9);
    if (k > 0.02) {
      cmx.beginPath(); cmx.arc(ex, ey, 7, 0, 7); cmx.fillStyle = "#111"; cmx.fill(); cmx.lineWidth = 3; cmx.strokeStyle = "#fff"; cmx.stroke();
    }
  }
  let lastConv = -1;
  function updateConv(force) {
    const r = conv.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    const p = clamp(-r.top / Math.max(1, r.height - root.clientHeight) * 1.25, 0, 1), k = ease(p);
    if (!force && Math.abs(k - lastConv) < 1e-4) return;
    lastConv = k; lastK = k;
    $("#cv-h").textContent = nf(H * k);
    $("#cv-km").textContent = nf(totalKm * k);
    for (const u of unitRows) {
      const v = u.n * k;
      u.num.textContent = nf(v, v < 10 ? 1 : 0);
      u.sq.forEach((q, i) => q.classList.toggle("on", i < Math.floor(v + 1e-6) || (q.classList.contains("part") && k >= 0.999)));
    }
    drawConv(k);
  }
  // Der lange Satz: Wort für Wort dunkel beim Scrollen
  const storySec = $("#st-story"), ssWords = [...root.querySelectorAll("#ss-text .w")];
  let lit = 0;
  function updateStory(force) {
    const r = storySec.getBoundingClientRect();
    if (!force && (r.bottom < -50 || r.top > root.clientHeight + 50)) return;
    const p = clamp(-r.top / Math.max(1, r.height - root.clientHeight), 0, 1), n = Math.ceil(clamp(p / 0.86, 0, 1) * ssWords.length);
    if (n === lit && !force) return;
    ssWords.forEach((w, i) => w.classList.toggle("on", i < n));
    lit = n;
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
    };
    requestAnimationFrame(step);
  }
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    e.target.querySelectorAll("[data-count]").forEach(countUp);
    if (e.target.id === "f-race") raceStart();
    io.unobserve(e.target);
  }), { root, threshold: 0.25 });
  root.querySelectorAll(".st-hero, .chart, .co-rows, .st-end").forEach((x) => io.observe(x));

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
      root.tabIndex = -1;
      root.focus({ preventScroll: true });
      sizeYear();
      sizeConvMap();
      update(true);
      headTone();
    },
    hide() { visible = false; document.body.classList.remove("dark-top"); hideTip(); },
  };
}
