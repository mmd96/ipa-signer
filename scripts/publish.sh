#!/usr/bin/env bash
# ينشر مجلد الموقع على فرع gh-pages بدون تراكم نسخ قديمة
set -euo pipefail
site="$1"
cp web/index.html web/app.js web/lib.js web/install.js web/style.css web/manifest.webmanifest web/icon.png "$site/"
rm -rf "$site/store" "$site/survey" && cp -r web/store web/survey "$site/"
touch "$site/.nojekyll"
python3 - "$site" <<'PY'
import json, pathlib, sys
site = pathlib.Path(sys.argv[1])
items = [json.loads(p.read_text("utf-8")) for p in site.glob("apps/*/status.json")]
items = sorted((i for i in items if i.get("ok")), key=lambda i: i["date"], reverse=True)
(site / "apps.json").write_text(json.dumps(items, ensure_ascii=False), "utf-8")
PY
cd "$site"
rm -rf .git
git init -q -b gh-pages
git add -A
git -c user.name=ipa-signer -c user.email=ipa-signer@users.noreply.github.com commit -qm "publish"
git push -qf "$REMOTE" gh-pages
