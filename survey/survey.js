"use strict";
const $ = (i) => document.getElementById(i);
const el = (t, p = {}, ...k) => { const n = Object.assign(document.createElement(t), p); n.append(...k); return n; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const KEY = "stecsurvey.v1";
let toastT;
function toast(t) { $("toast").textContent = t; $("toast").hidden = false; clearTimeout(toastT); toastT = setTimeout(() => ($("toast").hidden = true), 3200); }

/* ---------- البيانات ---------- */
const validProject = (p) => p && typeof p.name === "string" && [37, 38, 39].includes(p.zone) && Array.isArray(p.points) &&
  p.points.every((q) => q && typeof q.name === "string" && [q.e, q.n, q.h].every(Number.isFinite));
let db = { cur: "", list: [] };
try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.list)) db = { cur: d.cur, list: d.list.filter(validProject) }; } catch {}
if (!db.list.length) db.list.push({ id: uid(), name: "مشروع 1", zone: 38, points: [] });
const P = () => db.list.find((p) => p.id === db.cur) || (db.cur = db.list[0].id, db.list[0]);
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); return true; } catch { toast("تعذّر الحفظ. صدّر نقاطك الآن حتى لا تضيع."); return false; } }
function nextName() { let i = P().points.length + 1; const s = new Set(P().points.map((p) => p.name)); while (s.has("P" + i)) i++; return "P" + i; }
function addPoint(p) {
  if (P().points.some((q) => q.name === p.name)) { toast(`الاسم ${p.name} موجود. اختر اسماً آخر.`); return false; }
  P().points.push({ id: uid(), date: new Date().toISOString(), ...p });
  const ok = save(); render(); return ok;
}

/* ---------- النوافذ ---------- */
function dialog(title, fields, check) {
  return new Promise((done) => {
    $("dTitle").textContent = title; $("dErr").textContent = "";
    const ins = {};
    $("dBody").replaceChildren(...fields.map((f) => {
      const i = f.options ? el("select", {}, ...f.options.map(([v, t]) => el("option", { value: v, textContent: t }))) : el("input", { dir: f.ltr ? "ltr" : "", maxLength: 60 });
      i.value = f.value ?? ""; ins[f.key] = i; return el("label", { textContent: f.label }, i);
    }));
    const d = $("dlg");
    d.querySelector("form").onsubmit = (e) => {
      if (e.submitter && e.submitter.value === "no") { done(null); return; }
      const v = Object.fromEntries(Object.entries(ins).map(([k, i]) => [k, i.value.trim()])), err = check(v);
      if (err) { e.preventDefault(); $("dErr").textContent = err; } else done(v);
    };
    d.oncancel = () => done(null);
    d.showModal();
  });
}
const zones = [["37", "37 (غرب العراق)"], ["38", "38 (وسط العراق)"], ["39", "39 (شرق العراق)"]];
async function editProject(p) {
  const v = await dialog(p ? "تعديل المشروع" : "مشروع جديد", [{ key: "name", label: "الاسم", value: p ? p.name : "مشروع " + (db.list.length + 1) },
    { key: "zone", label: "نطاق UTM", value: p ? p.zone : (fix ? Geo.zoneOf(fix.lon) : 38), options: zones }], (v) => v.name ? (p && p.points.length && +v.zone !== p.zone ? "لا يمكن تغيير النطاق والمشروع فيه نقاط." : "") : "اكتب الاسم.");
  if (!v) return;
  if (p) Object.assign(p, { name: v.name, zone: +v.zone || 38 });
  else { const n = { id: uid(), name: v.name, zone: +v.zone || 38, points: [] }; db.list.push(n); db.cur = n.id; picked = []; }
  save(); render();
}
async function editPoint(p) {
  const v = await dialog("تعديل النقطة", [{ key: "name", label: "الاسم", value: p.name }, { key: "code", label: "الرمز", value: p.code }, { key: "e", label: "E", value: Geo.f3(p.e), ltr: 1 },
    { key: "n", label: "N", value: Geo.f3(p.n), ltr: 1 }, { key: "h", label: "H", value: Geo.f3(p.h), ltr: 1 }],
    (v) => !v.name ? "اكتب الاسم." : P().points.some((q) => q !== p && q.name === v.name) ? "الاسم موجود." : [v.e, v.n, v.h].some((x) => isNaN(Geo.num(x))) ? "الإحداثيات غير صحيحة." : "");
  if (v) { Object.assign(p, { name: v.name, code: v.code, e: Geo.num(v.e), n: Geo.num(v.n), h: Geo.num(v.h) }); save(); render(); }
}

/* ---------- العرض ---------- */
let picked = [];
function render() {
  const p = P();
  $("title").textContent = p.name; $("sub").textContent = `UTM ${p.zone} · ${p.points.length} نقطة`;
  $("projects").replaceChildren(...db.list.map((q) => el("option", { value: q.id, textContent: `${q.name} (${q.points.length})` }))); $("projects").value = p.id;
  $("count").textContent = p.points.length; $("pName").placeholder = $("gName").placeholder = nextName();
  list();
  document.querySelectorAll("select.pts").forEach((s) => { const v = s.value; s.replaceChildren(el("option", { value: "", textContent: "اختر نقطة" }), ...p.points.map((q) => el("option", { value: q.id, textContent: q.name }))); s.value = p.points.some((q) => q.id === v) ? v : ""; });
  picked = picked.filter((id) => p.points.some((q) => q.id === id));
  $("aPts").replaceChildren(...p.points.map((q) => { const i = picked.indexOf(q.id), b = el("button", { type: "button", textContent: i < 0 ? q.name : `${i + 1}. ${q.name}` }); b.setAttribute("aria-pressed", i >= 0);
    b.onclick = () => { i < 0 ? picked.push(q.id) : picked.splice(i, 1); render(); }; return b; }));
  inverse(); area(); stake(); draw();
}
function list() {
  const s = $("search").value.trim().toLowerCase(), all = P().points.filter((q) => !s || (q.name + " " + q.code).toLowerCase().includes(s)).reverse(), show = all.slice(0, 200);
  $("points").replaceChildren(...show.map((q) => {
    const ed = el("button", { type: "button", textContent: "تعديل" }), del = el("button", { type: "button", className: "red", textContent: "حذف" });
    ed.onclick = () => editPoint(q);
    del.onclick = () => { if (confirm(`حذف النقطة ${q.name}؟`)) { P().points.splice(P().points.indexOf(q), 1); save(); render(); } };
    return el("div", { className: "pt" }, el("div", {}, el("b", { textContent: q.name }), el("span", { textContent: q.code }), el("bdi", { dir: "ltr", textContent: `${Geo.f3(q.e)}  ${Geo.f3(q.n)}  ${Geo.f3(q.h)}` }), ...(q.acc ? [el("small", { textContent: `GPS الهاتف ±${q.acc.toFixed(1)} م` })] : [])), el("div", { className: "acts" }, ed, del));
  }), ...(all.length > 200 ? [el("p", { textContent: `تظهر آخر 200 من ${all.length}. استخدم البحث.` })] : []), ...(all.length ? [] : [el("p", { textContent: s ? "لا توجد نتائج." : "لا توجد نقاط بعد." })]));
}
const out = (id, rows) => $(id).replaceChildren(...rows.flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, el("bdi", { dir: "ltr", textContent: v }))]));
const pt = (id) => P().points.find((q) => q.id === $(id).value);
function inverse() {
  const a = pt("iA"), b = pt("iB"); if (!a || !b || a === b) return out("iOut", []);
  const dE = b.e - a.e, dN = b.n - a.n, d = Math.hypot(dE, dN), dH = b.h - a.h;
  out("iOut", [["المسافة الأفقية (م)", Geo.f3(d)], ["الاتجاه", Geo.dms(Geo.azimuth(dE, dN))], ["فرق الارتفاع (م)", Geo.f3(dH)], ["المسافة المائلة (م)", Geo.f3(Math.hypot(d, dH))], ["الميل", d > 0 ? (dH / d * 100).toFixed(2) + "%" : "—"], ["ΔE / ΔN", `${Geo.f3(dE)} / ${Geo.f3(dN)}`]]);
}
function area() {
  const q = picked.map((id) => P().points.find((p) => p.id === id)); if (q.length < 3) return out("aOut", []);
  const m = Geo.area(q); out("aOut", [["المساحة (م²)", Geo.f3(m)], ["دونم عراقي (2500 م²)", (m / 2500).toFixed(4)], ["هكتار", (m / 10000).toFixed(4)], ["المحيط (م)", Geo.f3(Geo.perimeter(q))]]);
}

/* ---------- GPS ---------- */
let watch = null, fix = null, heading = null, samples = null;
function gpsOn() {
  if (watch !== null) return true;
  if (!navigator.geolocation) { toast("هذا المتصفح لا يدعم GPS."); return false; }
  $("gps").hidden = false; $("gpsPos").textContent = "جارٍ البحث عن الموقع…"; $("gpsAcc").textContent = ""; $("gpsBtn").textContent = "إيقاف GPS";
  watch = navigator.geolocation.watchPosition((r) => {
    const c = r.coords; fix = { lat: c.latitude, lon: c.longitude, h: c.altitude, acc: c.accuracy };
    if (samples) samples.push(fix);
    const u = Geo.toUTM(fix.lat, fix.lon, P().zone);
    $("gpsPos").textContent = `E ${u.e.toFixed(1)}   N ${u.n.toFixed(1)}`; $("gpsAcc").textContent = `±${fix.acc.toFixed(1)} م`;
    if (Geo.zoneOf(fix.lon) !== P().zone) $("gpsAcc").textContent += ` (أنت في نطاق ${Geo.zoneOf(fix.lon)})`;
    stake(); draw();
  }, (e) => { if (e.code === 1) { gpsOff(); toast("اسمح بالموقع من إعدادات Safari ثم حاول من جديد."); } else $("gpsPos").textContent = "الإشارة ضعيفة. اخرج إلى مكان مكشوف."; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  return true;
}
function gpsOff() { navigator.geolocation.clearWatch(watch); watch = fix = null; $("gps").hidden = true; $("gpsBtn").textContent = "تشغيل GPS"; stake(); draw(); }
$("gpsBtn").onclick = () => (watch === null ? gpsOn() : gpsOff());
$("gpsForm").onsubmit = async (e) => {
  e.preventDefault(); if (samples || !gpsOn()) return;
  const name = $("gName").value.trim() || nextName(), code = $("gCode").value.trim(), pid = P().id, sec = +$("gSec").value;
  if (P().points.some((q) => q.name === name)) return toast(`الاسم ${name} موجود. اختر اسماً آخر.`);
  $("gGo").disabled = true; samples = [];
  for (let i = sec; i > 0 && watch !== null; i--) { $("gState").textContent = `ثبّت الهاتف… ${i} (${samples.length} قراءة)`; await new Promise((r) => setTimeout(r, 1000)); }
  const s = samples.filter((x) => x.acc <= 100); samples = null; $("gGo").disabled = false;
  if (!s.length) return void ($("gState").textContent = "لم تصل قراءة صالحة. حاول في مكان مكشوف.");
  if (P().id !== pid) return void ($("gState").textContent = "تغيّر المشروع أثناء القياس. أعد القياس.");
  let w = 0, E = 0, N = 0, wh = 0, H = 0, acc = Infinity;
  for (const x of s) { const u = Geo.toUTM(x.lat, x.lon, P().zone), k = 1 / Math.max(x.acc, 1) ** 2; w += k; E += u.e * k; N += u.n * k; acc = Math.min(acc, x.acc); if (x.h !== null) { wh += k; H += x.h * k; } }
  if (addPoint({ name, code, e: E / w, n: N / w, h: wh ? H / wh : 0, acc })) { $("gState").textContent = `حُفظت ${name} من ${s.length} قراءة، الدقة ±${acc.toFixed(1)} م`; $("gName").value = ""; }
};
$("compass").onclick = async () => {
  try { if (window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission && (await DeviceOrientationEvent.requestPermission()) !== "granted") return toast("لم يُسمح بالبوصلة."); } catch { return toast("البوصلة غير متاحة."); }
  const h = (e) => { const v = typeof e.webkitCompassHeading === "number" ? e.webkitCompassHeading : e.absolute && e.alpha !== null ? 360 - e.alpha : null; if (v !== null) { heading = v; stake(); } };
  addEventListener("deviceorientation", h); addEventListener("deviceorientationabsolute", h);
  setTimeout(() => heading === null && toast("هذا الجهاز لا يعطي قراءة بوصلة."), 1500);
};
function stake() {
  const c = $("arrow").getContext("2d"), t = pt("target"); c.clearRect(0, 0, 360, 360);
  c.strokeStyle = "#9fb0bf"; c.lineWidth = 4; c.beginPath(); c.arc(180, 180, 165, 0, 7); c.stroke();
  if (!t || !fix) { $("stDist").textContent = "—"; $("stDir").textContent = !t ? "اختر النقطة الهدف." : "شغّل GPS."; return; }
  const u = Geo.toUTM(fix.lat, fix.lon, P().zone), dE = t.e - u.e, dN = t.n - u.n, d = Math.hypot(dE, dN), az = Geo.azimuth(dE, dN);
  c.save(); c.translate(180, 180); c.rotate((az - (heading ?? 0)) * Math.PI / 180); c.fillStyle = d <= fix.acc ? "#1f8a4c" : "#e07a1f";
  c.beginPath(); c.moveTo(0, -130); c.lineTo(75, 90); c.lineTo(0, 45); c.lineTo(-75, 90); c.fill(); c.restore();
  $("stDist").textContent = d.toFixed(1) + " م";
  $("stDir").textContent = (d <= fix.acc ? "أنت ضمن دقة GPS من الهدف. " : "") + `${Math.abs(dN).toFixed(1)} م ${dN >= 0 ? "شمالاً" : "جنوباً"}، ${Math.abs(dE).toFixed(1)} م ${dE >= 0 ? "شرقاً" : "غرباً"}` + (heading === null ? ". السهم باعتبار أعلى الشاشة شمالاً." : "");
}

/* ---------- المخطط ---------- */
let view = null;
const cv = $("plot");
function fitView() {
  const q = [...P().points]; if (fix) q.push(Geo.toUTM(fix.lat, fix.lon, P().zone));
  if (!q.length) return (view = null);
  const lo = (k) => q.reduce((m, p) => Math.min(m, p[k]), Infinity), hi = (k) => q.reduce((m, p) => Math.max(m, p[k]), -Infinity);
  const w = hi("e") - lo("e"), h = hi("n") - lo("n");
  view = { e: (hi("e") + lo("e")) / 2, n: (hi("n") + lo("n")) / 2, s: Math.min((cv.clientWidth - 90) / Math.max(w, 10), (cv.clientHeight - 90) / Math.max(h, 10)) };
}
function draw() {
  if ($("map").hidden) return;
  const r = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; cv.width = W * r; cv.height = H * r;
  const c = cv.getContext("2d"); c.scale(r, r); const css = getComputedStyle(document.body), ink = css.color;
  if (!view) fitView();
  c.font = "13px system-ui"; c.fillStyle = ink; c.direction = "ltr";
  if (!view) { c.textAlign = "center"; c.fillText("لا توجد نقاط لعرضها", W / 2, H / 2); return; }
  const X = (e) => W / 2 + (e - view.e) * view.s, Y = (n) => H / 2 - (n - view.n) * view.s;
  const raw = 90 / view.s, b = 10 ** Math.floor(Math.log10(raw)), g = [1, 2, 5, 10].map((k) => k * b).find((k) => k >= raw);
  c.strokeStyle = "rgba(128,145,160,.28)"; c.lineWidth = 1; c.beginPath();
  for (let e = Math.floor((view.e - W / 2 / view.s) / g) * g; X(e) < W; e += g) { c.moveTo(X(e), 0); c.lineTo(X(e), H); }
  for (let n = Math.floor((view.n - H / 2 / view.s) / g) * g; Y(n) > 0; n += g) { c.moveTo(0, Y(n)); c.lineTo(W, Y(n)); }
  c.stroke();
  const pk = picked.map((id) => P().points.find((p) => p.id === id));
  if (pk.length > 2) { c.beginPath(); pk.forEach((p) => c.lineTo(X(p.e), Y(p.n))); c.closePath(); c.fillStyle = "rgba(224,122,31,.18)"; c.fill(); c.strokeStyle = "#e07a1f"; c.lineWidth = 2; c.stroke(); }
  c.textAlign = "left"; const labels = P().points.length < 400;
  for (const p of P().points) { const x = X(p.e), y = Y(p.n); if (x < -50 || y < -20 || x > W + 20 || y > H + 20) continue; c.fillStyle = "#d1495b"; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); if (labels) { c.fillStyle = ink; c.fillText(p.name, x + 7, y - 6); } }
  if (fix) { const u = Geo.toUTM(fix.lat, fix.lon, P().zone); c.fillStyle = "rgba(30,120,220,.18)"; c.beginPath(); c.arc(X(u.e), Y(u.n), Math.max(fix.acc * view.s, 6), 0, 7); c.fill(); c.fillStyle = "#1e78dc"; c.beginPath(); c.arc(X(u.e), Y(u.n), 6, 0, 7); c.fill(); }
  c.strokeStyle = c.fillStyle = ink; c.lineWidth = 3; c.beginPath(); c.moveTo(14, H - 14); c.lineTo(14 + g * view.s, H - 14); c.stroke(); c.fillText(g >= 1000 ? g / 1000 + " km" : g + " m", 14, H - 22);
  c.textAlign = "center"; c.fillText("N", W - 20, 20); c.beginPath(); c.moveTo(W - 20, 26); c.lineTo(W - 13, 46); c.lineTo(W - 20, 41); c.lineTo(W - 27, 46); c.fill();
}
const zoom = (k) => { if (view) { view.s = Math.min(5000, Math.max(1e-4, view.s * k)); draw(); } };
$("zIn").onclick = () => zoom(1.5); $("zOut").onclick = () => zoom(1 / 1.5); $("fit").onclick = () => { fitView(); draw(); };
const ptr = new Map();
cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); };
cv.onpointermove = (e) => {
  if (!ptr.has(e.pointerId) || !view) return;
  const o = ptr.get(e.pointerId), now = [e.clientX, e.clientY];
  if (ptr.size === 1) { view.e -= (now[0] - o[0]) / view.s; view.n += (now[1] - o[1]) / view.s; }
  else { const q = [...ptr].find(([i]) => i !== e.pointerId)[1], d = (a) => Math.hypot(a[0] - q[0], a[1] - q[1]); if (d(o) > 5) view.s = Math.min(5000, Math.max(1e-4, view.s * d(now) / d(o))); }
  ptr.set(e.pointerId, now); draw();
};
cv.onpointerup = cv.onpointercancel = (e) => ptr.delete(e.pointerId);
cv.onwheel = (e) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); };
addEventListener("resize", draw);

/* ---------- الملفات ---------- */
async function give(name, text, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const u = URL.createObjectURL(file), a = el("a", { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
}
const fname = (s) => s.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "project";
document.querySelectorAll("[data-x]").forEach((b) => (b.onclick = () => {
  if (!P().points.length) return toast("لا توجد نقاط للتصدير.");
  const x = b.dataset.x; give(`${fname(P().name)}.${x}`, Geo[x](P()), { csv: "text/csv", dxf: "application/octet-stream", kml: "application/vnd.google-earth.kml+xml" }[x]);
}));
$("imp").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const { pts, bad } = Geo.parse(await f.text()); if (!pts.length) return toast("لا توجد نقاط صالحة. الترتيب: الاسم، E، N، H، الرمز");
  if (Math.abs(pts[0].e) <= 180 && Math.abs(pts[0].n) <= 90) return toast("الملف يحتوي على خطوط عرض وطول، وليس إحداثيات UTM.");
  const have = new Set(P().points.map((p) => p.name)); let add = 0, dup = 0;
  for (const p of pts) { if (have.has(p.name)) { dup++; continue; } have.add(p.name); P().points.push({ id: uid(), date: new Date().toISOString(), ...p }); add++; }
  view = null; save(); render(); toast(`أُضيفت ${add} نقطة` + (dup ? `، تُركت ${dup} مكررة` : "") + (bad ? `، و${bad} سطر غير صالح` : ""));
};
$("backup").onclick = () => give("STEC-Survey-backup.json", JSON.stringify({ app: "stecsurvey", list: db.list }), "application/json");
$("restore").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  let l; try { l = JSON.parse(await f.text()).list; } catch {}
  if (!Array.isArray(l) || !l.length || !l.every(validProject)) return toast("الملف ليس نسخة احتياطية صالحة.");
  for (const p of l) db.list.push({ id: uid(), name: p.name, zone: p.zone, points: p.points.map((q) => ({ id: uid(), name: q.name, code: String(q.code || ""), e: q.e, n: q.n, h: q.h, date: q.date, ...(Number.isFinite(q.acc) ? { acc: q.acc } : {}) })) });
  db.cur = db.list[db.list.length - 1].id; view = null; save(); render(); toast(`أُضيف ${l.length} مشروع من النسخة.`);
};

/* ---------- الأزرار ---------- */
$("projects").onchange = (e) => { db.cur = e.target.value; view = null; picked = []; save(); render(); };
$("newP").onclick = () => editProject(); $("renameP").onclick = () => editProject(P());
$("delP").onclick = () => { const p = P(); if (!confirm(`حذف «${p.name}» وكل نقاطه (${p.points.length})؟ لا يمكن التراجع.`)) return; db.list = db.list.filter((q) => q !== p); if (!db.list.length) db.list.push({ id: uid(), name: "مشروع 1", zone: 38, points: [] }); db.cur = db.list[0].id; view = null; picked = []; save(); render(); };
$("addForm").onsubmit = (e) => {
  e.preventDefault(); const E = Geo.num($("pE").value), N = Geo.num($("pN").value), H = $("pH").value.trim() ? Geo.num($("pH").value) : 0;
  if ([E, N, H].some(isNaN)) return toast("اكتب E و N بأرقام صحيحة.");
  if (addPoint({ name: $("pName").value.trim() || nextName(), code: $("pCode").value.trim(), e: E, n: N, h: H })) { const c = $("pCode").value; $("addForm").reset(); $("pCode").value = c; toast("أُضيفت النقطة ✓"); }
};
$("search").oninput = list; $("iA").onchange = $("iB").onchange = inverse; $("target").onchange = stake; $("aClear").onclick = () => { picked = []; render(); };
$("cGeo").onsubmit = (e) => { e.preventDefault(); const a = Geo.angle($("cLat").value), o = Geo.angle($("cLon").value); if (!(a >= 0 && a <= 84) || !(o >= -180 && o < 180)) return toast("خط العرض أو الطول غير صحيح."); const z = Geo.zoneOf(o), u = Geo.toUTM(a, o, z); out("cGeoOut", [["النطاق", z + "N"], ["E", Geo.f3(u.e)], ["N", Geo.f3(u.n)]]); };
$("cUtm").onsubmit = (e) => { e.preventDefault(); const E = Geo.num($("cE").value), N = Geo.num($("cN").value); if (!(E > 100000 && E < 900000) || !(N >= 0 && N < 9400000)) return toast("قيم E أو N خارج حدود UTM."); const g = Geo.toLL(E, N, +$("cZ").value); out("cUtmOut", [["خط العرض", g.lat.toFixed(8)], ["خط الطول", g.lon.toFixed(8)], ["DMS", `${Geo.dms(g.lat)}N  ${Geo.dms(g.lon)}E`]]); };
function tab(t) { document.querySelectorAll("main > section").forEach((s) => (s.hidden = s.id !== t)); document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.t === t ? "page" : "false")); scrollTo(0, 0); if (t === "map") draw(); }
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => tab(b.dataset.t)));
const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
let tip = true; try { tip = !localStorage.getItem(KEY + ".tip"); } catch {}
$("installTip").hidden = standalone || !tip;
$("tipOk").onclick = () => { $("installTip").hidden = true; try { localStorage.setItem(KEY + ".tip", "1"); } catch {} };
render(); tab("project");
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
