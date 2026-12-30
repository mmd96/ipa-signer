"use strict";
/* حسابات مطابقة لتطبيق الآيفون STEC Survey: WGS84 / UTM شمال */
const Geo = (() => {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2), e4 = e2 * e2, e6 = e4 * e2, R = Math.PI / 180;
  const { sin, cos, tan, sqrt, pow, atan2, hypot, abs } = Math;
  const cm = (z) => ((z - 1) * 6 - 177) * R;
  function toUTM(lat, lon, z) {
    const p = lat * R, s = sin(p), c = cos(p), t = tan(p), N = a / sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c, A = c * (lon * R - cm(z));
    const M = a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * p - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * sin(2 * p) + (15 * e4 / 256 + 45 * e6 / 1024) * sin(4 * p) - (35 * e6 / 3072) * sin(6 * p));
    return { e: k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000,
      n: k0 * (M + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720)) };
  }
  function toLL(x, y, z) {
    const mu = y / k0 / (a * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256)), q = sqrt(1 - e2), e1 = (1 - q) / (1 + q);
    const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * sin(4 * mu) + (151 * e1 ** 3 / 96) * sin(6 * mu) + (1097 * e1 ** 4 / 512) * sin(8 * mu);
    const s = sin(p), c = cos(p), t = tan(p), C = ep2 * c * c, T = t * t, N = a / sqrt(1 - e2 * s * s), Q = a * (1 - e2) / pow(1 - e2 * s * s, 1.5), D = (x - 500000) / (N * k0);
    return { lat: (p - (N * t / Q) * (D * D / 2 - (5 + 3 * T + 10 * C - 4 * C * C - 9 * ep2) * D ** 4 / 24 + (61 + 90 * T + 298 * C + 45 * T * T - 252 * ep2 - 3 * C * C) * D ** 6 / 720)) / R,
      lon: (cm(z) + (D - (1 + 2 * T + C) * D ** 3 / 6 + (5 - 2 * C + 28 * T - 3 * C * C + 8 * ep2 + 24 * T * T) * D ** 5 / 120) / c) / R };
  }
  const zoneOf = (lon) => Math.floor((lon + 180) / 6) + 1;
  const azimuth = (dE, dN) => (atan2(dE, dN) / R + 360) % 360;
  function dms(v) {
    const sec = Math.round(abs(v) * 360000) / 100, d = Math.floor(sec / 3600), m = Math.floor((sec - d * 3600) / 60);
    return `${v < 0 ? "-" : ""}${d}°${String(m).padStart(2, "0")}'${(sec - d * 3600 - m * 60).toFixed(2).padStart(5, "0")}"`;
  }
  function area(p) { // نطرح أول نقطة لأن إحداثيات UTM كبيرة وتُفقد الدقة
    let s = 0;
    for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length], o = p[0]; s += (u.e - o.e) * (v.n - o.n) - (v.e - o.e) * (u.n - o.n); }
    return abs(s) / 2;
  }
  const perimeter = (p) => p.reduce((s, u, i) => { const v = p[(i + 1) % p.length]; return s + hypot(v.e - u.e, v.n - u.n); }, 0);
  /* الأرقام العربية ٠-٩ والفاصلة العشرية العربية */
  const latin = (s) => String(s).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776).replace(/٫/g, ".").replace(/[\u200e\u200f\u2066-\u2069]/g, "");
  const num = (s) => { const t = latin(s).trim(); return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN; };
  function angle(s) {
    const t = latin(s).trim().toUpperCase(), neg = /^-|[SW]$/.test(t), p = t.replace(/[NSEW°º'′"″:-]/g, " ").trim().split(/\s+/).map(num);
    if (!p.length || p.length > 3 || p.some(isNaN) || p.slice(1).some((x) => x >= 60)) return NaN;
    return (neg ? -1 : 1) * (p[0] + (p[1] || 0) / 60 + (p[2] || 0) / 3600);
  }
  const f3 = (v) => v.toFixed(3);

  const clean = (s) => String(s).replace(/[\r\n,;\t"]/g, " ").trim();
  const csv = (pr) => pr.points.map((p) => [clean(p.name), f3(p.e), f3(p.n), f3(p.h), clean(p.code)].join(",")).join("\r\n") + "\r\n";
  const xml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  function dxf(pr) {
    const esc = (s) => clean(s).replace(/[^\x20-\x7e]/g, (c) => "\\U+" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0"));
    let s = "0\r\nSECTION\r\n2\r\nENTITIES\r\n";
    const o = (...v) => { s += v.join("\r\n") + "\r\n"; };
    for (const p of pr.points) {
      o(0, "POINT", 8, "POINTS", 10, f3(p.e), 20, f3(p.n), 30, f3(p.h));
      o(0, "TEXT", 8, "NAMES", 10, f3(p.e + 0.3), 20, f3(p.n + 0.3), 30, f3(p.h), 40, "0.5", 1, esc(p.name));
      if (p.code) o(0, "TEXT", 8, "CODES", 10, f3(p.e + 0.3), 20, f3(p.n - 0.5), 30, f3(p.h), 40, "0.4", 1, esc(p.code));
    }
    return s + "0\r\nENDSEC\r\n0\r\nEOF\r\n";
  }
  const kml = (pr) => `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(pr.name)}</name>\n` +
    pr.points.map((p) => { const g = toLL(p.e, p.n, pr.zone); return `<Placemark><name>${xml(p.name)}</name><description>${xml(p.code)}</description><Point><coordinates>${g.lon.toFixed(8)},${g.lat.toFixed(8)},${f3(p.h)}</coordinates></Point></Placemark>\n`; }).join("") + "</Document></kml>\n";
  function parse(text) {
    const pts = []; let bad = 0;
    for (const line of text.replace(/^\ufeff/, "").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const q = (/[,;\t]/.test(line) ? line.split(/[,;\t]/) : line.trim().split(/\s+/)).map((x) => x.trim().replace(/^"|"$/g, ""));
      const e = num(q[1] ?? ""), n = num(q[2] ?? ""), h = q[3] ? num(q[3]) : 0;
      if (!q[0] || isNaN(e) || isNaN(n) || isNaN(h)) { bad++; continue; }
      pts.push({ name: q[0].slice(0, 40), e, n, h, code: (q[4] || "").slice(0, 40) });
    }
    return { pts, bad };
  }
  return { toUTM, toLL, zoneOf, azimuth, dms, area, perimeter, num, angle, f3, csv, dxf, kml, parse };
})();
if (typeof module !== "undefined") module.exports = Geo;
