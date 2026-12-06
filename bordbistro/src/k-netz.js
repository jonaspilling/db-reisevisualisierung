// Konzept B "Das Netz": Bahnhöfe als Knoten, Verbindungen als Fäden. Ziehbar, drei Anordnungen, Zeitregler.
import { init, nf, hm, short, dateLabel } from "./k-common.js";

const data = await init(-1);
const { trips, stations } = data;
const app = document.getElementById("app");
app.innerHTML = `<section class="nz-stage" id="stage"><canvas id="cv"></canvas>
  <div class="nz-tools"><div class="seg" id="lay"><button data-l="geo" class="on">Karte</button><button data-l="ring">Ringe</button><button data-l="free">Gewirr</button></div></div>
  <div class="nz-time"><button class="pill" id="play">▶ Jahr abspielen</button><input id="rng" type="range" min="0" max="${trips.length}" step="1" value="${trips.length}"><div class="cap" id="cap"></div></div></section>
  <aside class="nz-side" id="side"></aside>`;
const cv = document.getElementById("cv"), ctx = cv.getContext("2d"), side = document.getElementById("side");

// ---- Knoten und Kanten ----
const nodes = [...stations.values()].map((s) => ({ s, key: s.key, x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, r: 4 + Math.sqrt(s.visits) * 3.2, gx: s.w[0], gy: -s.w[1] }));
const nodeBy = new Map(nodes.map((n) => [n.key, n]));
const edges = new Map(); // "a|b" -> { a, b, trips: [indices] }
trips.forEach((t, ti) => {
  const h = t.p.halte;
  for (let i = 1; i < h.length; i++) {
    const k = [h[i - 1], h[i]].sort().join("|");
    if (!edges.has(k)) edges.set(k, { a: nodeBy.get(h[i - 1]), b: nodeBy.get(h[i]), trips: [] });
    edges.get(k).trips.push(ti);
  }
});
const E = [...edges.values()];

let W = 0, H = 0, dpr = 1, layout = "geo", cut = trips.length, sel = null, hover = null, drag = null, playing = 0;
const visits = (n) => trips.slice(0, cut).filter((t) => t.p.halte.includes(n.key)).length;

function targets() {
  const pad = 70;
  if (layout === "geo") {
    const xs = nodes.map((n) => n.gx), ys = nodes.map((n) => n.gy), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2 - 90) / (y1 - y0));
    const ox = (W - (x1 - x0) * sc) / 2, oy = (H - 90 - (y1 - y0) * sc) / 2 + 40;
    nodes.forEach((n) => { n.tx = ox + (n.gx - x0) * sc; n.ty = oy + (n.gy - y0) * sc; });
  } else if (layout === "ring") {
    // Mitte Frankfurt, je häufiger besucht desto näher; Richtung wie auf der Karte
    const c = nodeBy.get("Frankfurt(Main)Hbf"), R = Math.min(W, H - 90) / 2 - 50;
    nodes.forEach((n) => {
      if (n === c) { n.tx = W / 2; n.ty = (H - 90) / 2 + 40; return; }
      const a = Math.atan2(n.gy - c.gy, n.gx - c.gx), v = n.s.visits, rr = R * (v >= 11 ? 0.3 : v >= 5 ? 0.5 : v >= 3 ? 0.66 : v >= 2 ? 0.82 : 1);
      n.tx = W / 2 + Math.cos(a) * rr; n.ty = (H - 90) / 2 + 40 + Math.sin(a) * rr;
    });
  }
}
function resize() {
  const r = cv.parentElement.getBoundingClientRect();
  dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height;
  cv.width = W * dpr; cv.height = H * dpr;
  const first = nodes[0].x === 0;
  targets();
  if (first) nodes.forEach((n) => { n.x = n.tx; n.y = n.ty; });
}
addEventListener("resize", resize);
resize();

// ---- Physik ----
function step() {
  const free = layout === "free";
  for (const n of nodes) { n.fx = 0; n.fy = 0; }
  if (free) {
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 40; const f = 5200 / d2, d = Math.sqrt(d2);
      dx /= d; dy /= d; a.fx += dx * f; a.fy += dy * f; b.fx -= dx * f; b.fy -= dy * f;
    }
    for (const e of E) { const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1, f = (d - 62) * 0.03; e.a.fx += (dx / d) * f; e.a.fy += (dy / d) * f; e.b.fx -= (dx / d) * f; e.b.fy -= (dy / d) * f; }
    for (const n of nodes) { n.fx += (W / 2 - n.x) * 0.004; n.fy += ((H - 90) / 2 + 40 - n.y) * 0.004; }
  } else for (const n of nodes) { n.fx = (n.tx - n.x) * 0.06; n.fy = (n.ty - n.y) * 0.06; }
  for (const n of nodes) {
    if (n === drag) continue;
    n.vx = (n.vx + n.fx) * 0.82; n.vy = (n.vy + n.fy) * 0.82; n.x += n.vx; n.y += n.vy;
  }
}

// ---- Zeichnen ----
function draw(now) {
  step();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "rgba(17,17,17,.1)";
  for (let y = 12; y < H; y += 20) for (let x = 12; x < W; x += 20) ctx.fillRect(x, y, 1.6, 1.6); // Punktraster
  const focus = hover || sel, near = new Set();
  if (focus) { near.add(focus); E.forEach((e) => { if (e.a === focus) near.add(e.b); if (e.b === focus) near.add(e.a); }); }
  const lastIdx = cut - 1;
  for (const e of E) {
    const live = e.trips.filter((i) => i < cut);
    if (!live.length) continue;
    const isNew = live.includes(lastIdx), on = !focus || e.a === focus || e.b === focus;
    ctx.lineWidth = 1 + live.length * 1.1 + (isNew ? 1.5 : 0);
    ctx.strokeStyle = on ? (isNew ? "#111" : `rgba(17,17,17,${0.28 + Math.min(live.length, 6) * 0.07})`) : "rgba(17,17,17,.08)";
    ctx.lineCap = "round";
    if (isNew) { ctx.setLineDash([2, 7]); ctx.lineDashOffset = -(now / 40); } else ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.textBaseline = "middle"; ctx.font = '500 12px "IBM Plex Mono", monospace';
  for (const n of nodes) {
    const v = visits(n), seen = v > 0, dim = focus && !near.has(n);
    const r = seen ? 4 + Math.sqrt(v) * 3.2 : 3;
    ctx.globalAlpha = seen ? (dim ? 0.22 : 1) : 0.18;
    ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, 6.283); ctx.fillStyle = "#111"; ctx.fill();
    if (n === sel || n === hover) { ctx.lineWidth = 2; ctx.strokeStyle = "#111"; ctx.beginPath(); ctx.arc(n.x, n.y, r + 6, 0, 6.283); ctx.setLineDash([3, 4]); ctx.stroke(); ctx.setLineDash([]); }
    else { ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke(); }
    n.dr = r;
    if (seen && (v >= 5 || n === sel || n === hover || (focus && near.has(n)))) {
      ctx.fillStyle = "#111"; ctx.textAlign = "left";
      const label = short(n.s.name);
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.strokeText(label, n.x + r + 7, n.y);
      ctx.fillText(label, n.x + r + 7, n.y);
    }
  }
  ctx.globalAlpha = 1;
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// ---- Eingaben ----
const pick = (x, y) => { let best = null, bd = 1e9; for (const n of nodes) { const d = Math.hypot(n.x - x, n.y - y); if (d < Math.max(14, n.dr || n.r) + 6 && d < bd) { bd = d; best = n; } } return best; };
const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener("pointerdown", (e) => {
  const [x, y] = pos(e), n = pick(x, y);
  if (n) { drag = n; drag.moved = false; cv.setPointerCapture(e.pointerId); cv.classList.add("drag"); }
  else { sel = null; panel(); }
});
cv.addEventListener("pointermove", (e) => {
  const [x, y] = pos(e);
  if (drag) { drag.x = x; drag.y = y; drag.vx = drag.vy = 0; drag.moved = true; return; }
  hover = pick(x, y); cv.style.cursor = hover ? "grab" : "default";
});
cv.addEventListener("pointerup", () => { if (drag) { if (!drag.moved || true) { sel = drag; panel(); } drag = null; cv.classList.remove("drag"); } });
cv.addEventListener("pointerleave", () => (hover = null));

document.getElementById("lay").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  layout = b.dataset.l;
  document.querySelectorAll("#lay button").forEach((x) => x.classList.toggle("on", x === b));
  targets();
  if (layout === "free") nodes.forEach((n) => { n.vx += (Math.random() - 0.5) * 6; n.vy += (Math.random() - 0.5) * 6; });
});
const rng = document.getElementById("rng"), cap = document.getElementById("cap"), playB = document.getElementById("play");
function setCut(c) {
  cut = c; rng.value = c;
  if (c === 0) cap.innerHTML = "<b>Januar 2026.</b> Noch keine Fahrt, alle Bahnhöfe warten.";
  else {
    const t = trips[c - 1], km = trips.slice(0, c).reduce((a, x) => a + x.km, 0);
    cap.innerHTML = `<b>${dateLabel(t)}:</b> ${t.label}${t.story ? ` · <i>${t.story.line}</i>` : ""} <span class="mono" style="color:#6b6b6b">· ${nf(km)} km bisher</span>`;
  }
  panel();
}
rng.addEventListener("input", () => { stop(); setCut(+rng.value); });
function stop() { clearInterval(playing); playing = 0; playB.textContent = "▶ Jahr abspielen"; }
playB.addEventListener("click", () => {
  if (playing) return stop();
  if (cut >= trips.length) setCut(0);
  playB.textContent = "❚❚ Pause";
  playing = setInterval(() => { if (cut >= trips.length) return stop(); setCut(cut + 1); }, 900);
});

// ---- Seitenleiste ----
function panel() {
  const vis = trips.slice(0, cut), km = vis.reduce((a, t) => a + t.km, 0), seen = nodes.filter((n) => visits(n) > 0).length;
  if (!sel) {
    side.innerHTML = `<p class="kicker">${cut === trips.length ? "Das ganze Jahr" : "Bis zur Fahrt " + cut}</p><h3>${nf(km)} km</h3>
    <div class="nz-nums"><div><b>${vis.length}</b><span>Fahrten</span></div><div><b>${seen}</b><span>Bahnhöfe berührt</span></div><div><b>${E.filter((e) => e.trips.some((i) => i < cut)).length}</b><span>Teilstrecken</span></div><div><b>${hm(vis.reduce((a, t) => a + t.minutes, 0)).replace(" min", "m")}</b><span>im Zug</span></div></div>
    <p class="nz-hint"><b>Ausprobieren:</b> Zieh einen Bahnhof, er schnappt zurück. Wechsel oben auf <i>Ringe</i> (häufig besuchte Bahnhöfe liegen um Frankfurt in der Mitte) oder <i>Gewirr</i> (nur die Verbindungen ordnen alles). Der Regler unten lässt das Netz Fahrt für Fahrt wachsen.</p>`;
    return;
  }
  const own = vis.filter((t) => t.p.halte.includes(sel.key)), v = own.length;
  side.innerHTML = `<p class="kicker">Bahnhof</p><h3>${short(sel.s.name)}</h3>
  <div class="nz-nums"><div><b>${v}×</b><span>besucht${cut < trips.length ? " (bis hier)" : ""}</span></div><div><b>${sel.s.visits}×</b><span>im ganzen Jahr</span></div></div>
  <ul class="nz-list">${own.map((t) => `<li data-i="${t.no}"><span class="m">${dateLabel(t)} · ${nf(t.km)} km</span><span>${t.label}</span>${t.story ? `<span class="st">${t.story.line}</span>` : ""}</li>`).join("") || "<li><span class='m'>Noch nicht angefahren.</span></li>"}</ul>`;
  side.querySelectorAll("li[data-i]").forEach((li) => (li.onclick = () => { stop(); setCut(+li.dataset.i + 1); }));
}
setCut(trips.length);
