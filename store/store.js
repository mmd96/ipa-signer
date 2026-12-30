"use strict";
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const ua = navigator.userAgent;
const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
document.getElementById("notSafari").hidden = ios && !/CriOS|FxiOS|FBAN|FBAV|Instagram|Telegram/.test(ua);
const list = document.getElementById("list");
const note = (t) => list.replaceChildren(el("div", { className: "card center", textContent: t }));

(async () => {
  try {
    const r = await fetch("../apps.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    const seen = new Set(); // القائمة مرتبة من الأحدث: نعرض آخر نسخة من كل تطبيق
    const apps = (await r.json()).filter((a) => !seen.has(a.bundle) && seen.add(a.bundle));
    if (!apps.length) return note("التطبيقات ستُضاف هنا قريباً.");
    list.replaceChildren(...apps.map((a) => {
      const page = new URL(`../apps/${a.id}/`, location.href).href;
      const href = ios ? "itms-services://?action=download-manifest&url=" + encodeURIComponent(page + "manifest.plist") : page;
      return el("div", { className: "card app" },
        el("img", { src: a.icon ? page + "icon.png" : "../icon.png", alt: "", width: 60, height: 60 }),
        el("div", {}, el("b", { textContent: a.name }),
          el("small", { textContent: `الإصدار ${a.version}` }),
          el("small", { textContent: `iOS ${a.min_ios} أو أحدث` })),
        el("a", { className: "btn main", href, textContent: "تنصيب" }));
    }));
  } catch { note("تعذّر تحميل التطبيقات. تأكد من الاتصال وحدّث الصفحة."); }
})();
