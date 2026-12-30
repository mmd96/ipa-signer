"use strict";
const d = document.body.dataset;
document.getElementById("install").href = "itms-services://?action=download-manifest&url=" + encodeURIComponent(d.manifest);
if (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  document.getElementById("install").hidden = true;
  document.getElementById("other").hidden = false;
  document.getElementById("qr").innerHTML = Lib.qrSvg(d.page);
}
