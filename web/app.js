"use strict";
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PART = 15 * 1024 * 1024, MAX = 400 * 1024 * 1024;

const store = {
  get(k) { try { return localStorage.getItem("ipasigner." + k) || ""; } catch { return ""; } },
  set(k, v) { try { v ? localStorage.setItem("ipasigner." + k, v) : localStorage.removeItem("ipasigner." + k); } catch {} },
};
const guess = () => {
  const m = location.hostname.match(/^(.+)\.github\.io$/);
  const r = location.pathname.split("/")[1];
  return m && r ? `${m[1]}/${r}` : "";
};
let repo = store.get("repo") || guess();
let token = store.get("token");

class UserError extends Error {}

async function api(method, path, body, okMissing) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      method, cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: body && JSON.stringify(body),
    });
  } catch { throw new UserError("لا يوجد اتصال بالإنترنت. تأكد من الشبكة وحاول من جديد."); }
  if (r.status === 404 && okMissing) return null;
  if (r.status === 401) throw new UserError("مفتاح GitHub غير صحيح أو منتهي. أنشئ مفتاحاً جديداً من تبويب «الإعداد».");
  if (r.status === 403 || r.status === 404)
    throw new UserError("المفتاح لا يملك الصلاحية المطلوبة. تأكد من اختيار المستودع وصلاحيات Contents و Actions و Secrets.");
  if (!r.ok) throw new UserError(`رفض GitHub الطلب (رقم ${r.status}). حاول من جديد بعد قليل.`);
  const t = await r.text();
  return t ? JSON.parse(t) : {};
}

const toB64 = (blob) => new Promise((ok, no) => {
  const f = new FileReader();
  f.onload = () => ok(f.result.slice(f.result.indexOf(",") + 1));
  f.onerror = () => no(new UserError("تعذّرت قراءة الملف من الجهاز."));
  f.readAsDataURL(blob);
});
const message = (e) => (e instanceof UserError ? e.message : "حدث خطأ غير متوقع: " + e.message);
const mb = (n) => (n / 1048576).toFixed(1) + " MB";

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

/* ---------- التبويبات ---------- */
function show(tab) {
  document.querySelectorAll("main > section").forEach((s) => (s.hidden = s.id !== tab));
  document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false"));
  $("needSetup").hidden = !!(token && store.get("cert"));
  if (tab === "apps") loadApps();
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => show(b.dataset.tab)));

/* ---------- الإعداد ---------- */
function state(id, text, ok) { $(id).textContent = text; $(id).className = "state " + (ok === undefined ? "" : ok ? "ok" : "no"); }

$("repo").value = repo;
if (token) state("tokenState", "المفتاح محفوظ على هذا الجهاز ✓", true);
if (store.get("cert")) state("certState", "الشهادة محفوظة ✓", true);

$("tokenForm").onsubmit = async (e) => {
  e.preventDefault();
  const old = [repo, token];
  repo = $("repo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "");
  token = $("token").value.trim();
  state("tokenState", "جارٍ الفحص…");
  try {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new UserError("اكتب المستودع بهذا الشكل: owner/repo");
    await api("GET", "/actions/secrets/public-key");
    const s = await api("GET", "/actions/secrets?per_page=100");
    const names = s.secrets.map((x) => x.name);
    store.set("repo", repo); store.set("token", token);
    $("token").value = "";
    state("tokenState", "المفتاح يعمل ومحفوظ على هذا الجهاز ✓", true);
    const has = names.includes("P12_B64") && names.includes("PROFILE_B64");
    store.set("cert", has ? "1" : "");
    if (has) state("certState", "الشهادة محفوظة مسبقاً ✓", true);
  } catch (err) { [repo, token] = old; state("tokenState", message(err), false); }
};
$("forget").onclick = () => { token = ""; store.set("token", ""); state("tokenState", "حُذف المفتاح من هذا الجهاز."); };

$("certForm").onsubmit = async (e) => {
  e.preventDefault();
  state("certState", "جارٍ الحفظ…");
  try {
    if (!token) throw new UserError("احفظ مفتاح GitHub أولاً.");
    const p12 = $("p12").files[0], prov = $("prov").files[0];
    if (/\.mobileprovision$/i.test(p12.name) || /\.p12$/i.test(prov.name)) throw new UserError("الملفان معكوسان. ضع كل ملف في مكانه.");
    if (p12.size > 34000 || prov.size > 34000) throw new UserError("حجم الملف أكبر من المسموح (34 KB). تأكد أنك اخترت الملف الصحيح.");
    const key = await api("GET", "/actions/secrets/public-key");
    const pub = Uint8Array.from(atob(key.key), (c) => c.charCodeAt(0));
    const values = { P12_B64: await toB64(p12), P12_PASSWORD: "p:" + $("p12pass").value, PROFILE_B64: await toB64(prov) };
    for (const [name, value] of Object.entries(values)) {
      const sealed = Lib.seal(new TextEncoder().encode(value), pub);
      await api("PUT", `/actions/secrets/${name}`, { key_id: key.key_id, encrypted_value: await toB64(new Blob([sealed])) });
    }
    store.set("cert", "1");
    $("certForm").reset();
    state("certState", "حُفظت الشهادة ✓ تستطيع التوقيع الآن.", true);
  } catch (err) { state("certState", message(err), false); }
};

/* ---------- التوقيع ---------- */
$("ipa").onchange = () => {
  const f = $("ipa").files[0];
  $("ipaName").textContent = f ? f.name : "اختر ملف IPA";
  $("ipaInfo").textContent = f ? mb(f.size) : "من ملفات الهاتف أو الكمبيوتر";
};
function stage(text, pct, hint = "") {
  $("progress").hidden = false; $("stage").textContent = text; $("hint").textContent = hint;
  pct === null ? $("bar").removeAttribute("value") : ($("bar").value = pct);
}

async function upload(file, id) {
  const tree = [];
  for (let i = 0, n = 0; i < file.size; i += PART, n++) {
    stage("جارٍ رفع الملف…", (i / file.size) * 100, `${mb(i)} من ${mb(file.size)}`);
    const blob = await api("POST", "/git/blobs", { content: await toB64(file.slice(i, i + PART)), encoding: "base64" });
    tree.push({ path: "part-" + String(n).padStart(3, "0"), mode: "100644", type: "blob", sha: blob.sha });
  }
  const t = await api("POST", "/git/trees", { tree });
  const c = await api("POST", "/git/commits", { message: "upload", tree: t.sha, parents: [] });
  await api("POST", "/git/refs", { ref: "refs/heads/upload/" + id, sha: c.sha });
}

async function waitFor(id) {
  const start = Date.now();
  while (Date.now() - start < 30 * 60000) {
    await sleep(6000);
    let s, runs;
    try {
      s = await api("GET", `/contents/apps/${id}/status.json?ref=gh-pages`, null, true);
      if (!s) runs = await api("GET", "/actions/workflows/sign.yml/runs?event=workflow_dispatch&per_page=20");
    } catch { continue; } // انقطاع مؤقت: نكمل المتابعة
    if (s) return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.content.replace(/\s/g, "")), (c) => c.charCodeAt(0))));
    const run = runs.workflow_runs.find((r) => r.display_title.endsWith(id));
    if (run && run.status === "completed" && run.conclusion !== "success") {
      await sleep(3000);
      if (!(await api("GET", `/contents/apps/${id}/status.json?ref=gh-pages`, null, true)))
        throw new UserError("توقّف التوقيع في GitHub قبل أن يكتمل. افتح تبويب Actions في المستودع لمعرفة السبب.");
    }
    stage(run && run.status === "in_progress" ? "جارٍ التوقيع…" : "بانتظار خادم GitHub…", null, "أول مرة تأخذ حوالي دقيقتين.");
  }
  throw new UserError("تأخر التوقيع أكثر من المتوقع. افتح تبويب «تطبيقاتي» بعد قليل.");
}

async function waitPublished(id) {
  for (let i = 0; i < 60; i++) {
    const r = await fetch(`apps/${id}/manifest.plist?t=${Date.now()}`, { cache: "no-store" }).catch(() => null);
    if (r && r.ok) return true;
    await sleep(5000);
  }
  return false;
}

const pageUrl = (id) => new URL(`apps/${id}/`, location.href).href;
const installUrl = (id) => "itms-services://?action=download-manifest&url=" + encodeURIComponent(pageUrl(id) + "manifest.plist");

function appCard(a, withQr) {
  const link = pageUrl(a.id);
  const copy = el("button", { type: "button", textContent: "نسخ الرابط" });
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(link); copy.textContent = "تم النسخ ✓"; }
    catch { prompt("انسخ الرابط:", link); }
    setTimeout(() => (copy.textContent = "نسخ الرابط"), 2000);
  };
  const actions = el("div", { className: "row" }, el("a", { className: "btn main", href: installUrl(a.id), textContent: "تنصيب" }), copy);
  if (navigator.share) {
    const share = el("button", { type: "button", textContent: "مشاركة" });
    share.onclick = () => navigator.share({ title: a.name, url: link }).catch(() => {});
    actions.append(share);
  }
  const devices = a.all_devices ? "كل الأجهزة" : `${a.devices} جهاز مسجّل`;
  const box = el("div", {},
    el("div", { className: "app" },
      el("img", { src: a.icon ? `apps/${a.id}/icon.png` : "icon.png", alt: "", width: 56, height: 56 }),
      el("div", {}, el("b", { textContent: a.name }), el("small", { textContent: `الإصدار ${a.version} · ${mb(a.size)}` }),
        el("small", { textContent: `${devices} · ينتهي ${a.expires}` }))),
    actions);
  if (a.extensions_removed) box.append(el("p", { className: "note", textContent: "حُذفت إضافات التطبيق (Extensions) لأن ملف mobileprovision لا يغطيها." }));
  if (withQr) {
    const q = el("div", { className: "qr" }); q.innerHTML = Lib.qrSvg(link);
    box.append(q, el("p", { className: "center", textContent: "صوّر الرمز بكاميرا الآيفون، أو افتح الرابط في Safari." }));
  }
  return box;
}

$("signForm").onsubmit = async (e) => {
  e.preventDefault();
  const file = $("ipa").files[0], url = $("url").value.trim();
  $("error").hidden = $("result").hidden = true;
  $("go").disabled = true;
  try {
    if (!token) throw new UserError("أكمل تبويب «الإعداد» أولاً.");
    if (!file && !url) throw new UserError("اختر ملف IPA أو ضع رابطه.");
    if (file && url) throw new UserError("اختر طريقة واحدة: الملف أو الرابط.");
    if (url && !/^https:\/\//i.test(url)) throw new UserError("الرابط يجب أن يبدأ بـ https://");
    if (file && !/\.ipa$/i.test(file.name)) throw new UserError("الملف المختار ليس بصيغة IPA.");
    if (file && file.size > MAX) throw new UserError("الملف أكبر من 400 MB. استخدم رابط تنزيل بدلاً من الرفع.");
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => "abcdefghijklmnopqrstuvwxyz234567"[b & 31]).join("");
    if (file) await upload(file, id);
    stage("جارٍ بدء التوقيع…", null);
    const info = await api("GET", "");
    await api("POST", "/actions/workflows/sign.yml/dispatches", { ref: info.default_branch,
      inputs: { action: "sign", id, ipa_url: url, bundle_id: $("bundle").value.trim(), app_name: $("name").value.trim() } });
    const s = await waitFor(id);
    if (!s.ok) throw new UserError(s.error);
    stage("تم التوقيع. جارٍ نشر الرابط…", null, "حوالي دقيقة.");
    const live = await waitPublished(id);
    $("result").replaceChildren(el("h2", { textContent: "الرابط جاهز ✓" }), appCard(s, true));
    if (!live) $("result").prepend(el("p", { className: "note", textContent: "النشر متأخر قليلاً. إذا لم يفتح الرابط انتظر دقيقتين." }));
    $("result").hidden = false;
    $("signForm").reset(); $("ipa").onchange();
  } catch (err) { $("error").textContent = message(err); $("error").hidden = false; }
  $("progress").hidden = true; $("go").disabled = false;
};

/* ---------- تطبيقاتي ---------- */
async function loadApps() {
  const list = $("list");
  list.replaceChildren(el("p", { className: "center", textContent: "جارٍ التحميل…" }));
  try {
    const r = await fetch("apps.json?t=" + Date.now(), { cache: "no-store" });
    const items = r.ok ? await r.json() : [];
    if (!items.length) return list.replaceChildren(el("p", { className: "center", textContent: "لا توجد تطبيقات بعد. وقّع أول تطبيق من تبويب «توقيع»." }));
    list.replaceChildren(...items.map((a) => {
      const card = el("div", { className: "card" }, appCard(a, false));
      const del = el("button", { type: "button", className: "link", textContent: "حذف التطبيق والرابط" });
      del.onclick = async () => {
        if (!confirm(`حذف «${a.name}»؟ سيتوقف رابط التنصيب نهائياً.`)) return;
        del.disabled = true;
        try {
          if (!token) throw new UserError("احفظ مفتاح GitHub أولاً.");
          const info = await api("GET", "");
          await api("POST", "/actions/workflows/sign.yml/dispatches", { ref: info.default_branch, inputs: { action: "delete", id: a.id } });
          del.textContent = "جارٍ الحذف، يختفي خلال دقيقتين.";
        } catch (err) { del.textContent = message(err); del.disabled = false; }
      };
      if (token) card.append(del);
      return card;
    }));
  } catch { list.replaceChildren(el("p", { className: "center", textContent: "تعذّر تحميل القائمة. تأكد من الاتصال." })); }
}

show(token && store.get("cert") ? "sign" : "setup");
