#!/usr/bin/env python3
"""يوقّع ملف IPA بشهادة صاحب المستودع ويجهّز صفحة التنصيب.

الاستخدام: sign.py --ipa in.ipa --site SITE_DIR --id ID --out signed.ipa
متغيرات البيئة: P12_B64, P12_PASSWORD, PROFILE_B64, SITE_URL, IPA_URL_PUBLIC,
NEW_BUNDLE_ID (اختياري), NEW_NAME (اختياري), ZSIGN
"""
import argparse, base64, datetime as dt, hashlib, html, json, os, plistlib, re
import secrets, shutil, struct, subprocess, sys, tempfile, zipfile, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class Fail(Exception):
    """خطأ مفهوم يظهر للمستخدم."""


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, **kw)


def b64(name, label):
    raw = os.environ.get(name, "").strip()
    if not raw:
        raise Fail(f"{label} غير محفوظ. افتح تبويب «الإعداد» واحفظه أولاً.")
    try:
        return base64.b64decode(raw)
    except ValueError:
        raise Fail(f"{label} تالف. أعد حفظه من تبويب «الإعداد».")


def load_p12(data, password, tmp):
    """يفتح p12 (القديم أو الحديث) ويرجع (p12 حديث, كلمة مؤقتة, شهادة DER)."""
    src = tmp / "in.p12"
    src.write_bytes(data)
    env = dict(os.environ, PIN=password)
    err = b""
    for extra in ([], ["-legacy"]):
        r = run(["openssl", "pkcs12", "-in", str(src), "-nodes", "-passin", "env:PIN", *extra], env=env)
        if r.returncode == 0 and b"PRIVATE KEY" in r.stdout:
            break
        err += r.stderr
    else:
        if b"mac verify" in err.lower() or b"invalid password" in err.lower():
            raise Fail("كلمة سر ملف p12 غير صحيحة.")
        raise Fail("ملف p12 غير صالح أو لا يحتوي على المفتاح الخاص.")
    pem = tmp / "all.pem"
    pem.write_bytes(r.stdout)
    key = run(["openssl", "pkey", "-in", str(pem), "-pubout"]).stdout
    leaf = None
    for c in re.findall(rb"-----BEGIN CERTIFICATE-----.*?-----END CERTIFICATE-----", r.stdout, re.S):
        if run(["openssl", "x509", "-pubkey", "-noout"], input=c).stdout == key:
            leaf = c
    if not leaf:
        raise Fail("ملف p12 لا يحتوي على شهادة مطابقة للمفتاح.")
    if run(["openssl", "x509", "-checkend", "0", "-noout"], input=leaf).returncode != 0:
        raise Fail("شهادة التوقيع منتهية الصلاحية. جدّدها من حساب Apple Developer.")
    pin = secrets.token_hex(12)
    out = tmp / "key.p12"
    r = run(["openssl", "pkcs12", "-export", "-in", str(pem), "-out", str(out), "-passout", "env:PIN"],
            env=dict(os.environ, PIN=pin))
    if r.returncode != 0:
        raise Fail("تعذّر تجهيز الشهادة للتوقيع.")
    return out, pin, run(["openssl", "x509", "-outform", "DER"], input=leaf).stdout


def load_profile(data, leaf_der):
    r = run(["openssl", "smime", "-inform", "DER", "-verify", "-noverify"], input=data)
    try:
        p = plistlib.loads(r.stdout)
        ent = p["Entitlements"]
        app_id = ent["application-identifier"]
    except Exception:
        raise Fail("ملف mobileprovision غير صالح (يجب أن يكون لتطبيقات iPhone).")
    exp = p["ExpirationDate"]
    if exp < dt.datetime.now(dt.timezone.utc).replace(tzinfo=None):
        raise Fail("ملف mobileprovision منتهي الصلاحية. نزّل نسخة جديدة من حساب Apple Developer.")
    if leaf_der not in [bytes(c) for c in p.get("DeveloperCertificates", [])]:
        raise Fail("الشهادة p12 وملف mobileprovision غير متطابقين. يجب اختيار نفس الشهادة عند إنشاء الملف.")
    devices = p.get("ProvisionedDevices") or []
    if not devices and not p.get("ProvisionsAllDevices"):
        raise Fail("هذا الملف من نوع App Store ولا يسمح بالتنصيب من رابط. أنشئ ملفاً من نوع Ad Hoc.")
    return dict(entitlements=ent, team=app_id.split(".", 1)[0], pattern=app_id.split(".", 1)[1], expires=exp.strftime("%Y-%m-%d"),
                devices=len(devices), all_devices=bool(p.get("ProvisionsAllDevices")),
                name=p.get("Name", ""))


def pick_bundle(original, wanted, pattern):
    """يختار معرّفاً يسمح به ملف التصريح."""
    if "*" not in pattern:
        if wanted and wanted != pattern:
            raise Fail(f"ملف mobileprovision يسمح فقط بالمعرّف {pattern}.")
        return pattern
    bid = wanted or original
    if not re.fullmatch(r"[A-Za-z0-9.-]{1,155}", bid):
        raise Fail("معرّف التطبيق غير صالح. استخدم حروفاً إنجليزية وأرقاماً ونقاطاً.")
    prefix = pattern.split("*")[0]
    if not bid.startswith(prefix):
        if wanted:
            raise Fail(f"المعرّف يجب أن يبدأ بـ {prefix}")
        bid = prefix + bid
    return bid


def is_encrypted(data):
    """يفحص cryptid في Mach-O: تطبيقات App Store مشفّرة ولا يمكن إعادة توقيعها."""
    def thin(off):
        magic = data[off:off + 4]
        size = {b"\xcf\xfa\xed\xfe": 32, b"\xce\xfa\xed\xfe": 28}.get(magic)
        if not size:
            raise Fail("الملف التنفيذي داخل الـ IPA غير صالح.")
        pos = off + size
        for _ in range(struct.unpack_from("<I", data, off + 16)[0]):
            cmd, ln = struct.unpack_from("<II", data, pos)
            if cmd in (0x21, 0x2C) and struct.unpack_from("<I", data, pos + 16)[0]:
                return True
            if ln < 8:
                break
            pos += ln
        return False
    try:
        if data[:4] == b"\xca\xfe\xba\xbe":
            n = struct.unpack_from(">I", data, 4)[0]
            return any(thin(struct.unpack_from(">I", data, 16 + i * 20)[0]) for i in range(n))
        return thin(0)
    except struct.error:
        raise Fail("الملف التنفيذي داخل الـ IPA غير صالح.")


def fix_png(data):
    """يحوّل أيقونة PNG بصيغة Apple (CgBI) إلى PNG عادي يعرضه أي متصفح."""
    if data[12:16] != b"CgBI":
        return data
    pos, idat, width, keep = 8, b"", 0, []
    while pos < len(data):
        ln = struct.unpack_from(">I", data, pos)[0]
        typ, body = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + ln]
        if typ == b"IHDR":
            width = struct.unpack_from(">I", body)[0]
            if body[8:10] != b"\x08\x06":
                return b""
            keep.append((typ, body))
        elif typ == b"IDAT":
            idat += body
        pos += ln + 12
    px, row = bytearray(zlib.decompress(idat, -15)), width * 4 + 1
    for s in range(0, len(px), row):
        px[s + 1:s + row:4], px[s + 3:s + row:4] = px[s + 3:s + row:4], px[s + 1:s + row:4]
    out = data[:8]
    for typ, body in keep + [(b"IDAT", zlib.compress(bytes(px), 9)), (b"IEND", b"")]:
        out += struct.pack(">I", len(body)) + typ + body + struct.pack(">I", zlib.crc32(typ + body))
    return out


def read_ipa(path):
    if not zipfile.is_zipfile(path):
        raise Fail("الملف ليس IPA صالحاً. إذا استخدمت رابطاً فتأكد أنه رابط تنزيل مباشر.")
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        info_name = next((n for n in names if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", n)), None)
        if not info_name:
            raise Fail("لا يوجد تطبيق iPhone داخل هذا الملف.")
        base = info_name[:-len("Info.plist")]
        try:
            info = plistlib.loads(z.read(info_name))
            exe = z.read(base + info["CFBundleExecutable"])
        except Exception:
            raise Fail("ملف الـ IPA ناقص أو تالف.")
        if is_encrypted(exe):
            raise Fail("هذا التطبيق مشفّر من App Store، ولا يمكن إعادة توقيعه.")
        icons = [n for n in names if re.fullmatch(re.escape(base) + r"[^/]*icon[^/]*\.png", n, re.I)]
        icon = b""
        if icons:
            try:
                icon = fix_png(z.read(max(icons, key=lambda n: z.getinfo(n).file_size)))
            except Exception:
                icon = b""
        return info, icon, any(".appex/" in n for n in names)


def build(a, status):
    env = os.environ.get
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        p12, pin, leaf = load_p12(b64("P12_B64", "ملف الشهادة p12"), env("P12_PASSWORD", "").removeprefix("p:"), tmp)
        prov_raw = b64("PROFILE_B64", "ملف mobileprovision")
        prof = load_profile(prov_raw, leaf)
        (tmp / "p.mobileprovision").write_bytes(prov_raw)

        info, icon, has_ext = read_ipa(a.ipa)
        original = info["CFBundleIdentifier"]
        bundle = pick_bundle(original, env("NEW_BUNDLE_ID", "").strip(), prof["pattern"])
        name = (env("NEW_NAME", "").strip() or info.get("CFBundleDisplayName")
                or info.get("CFBundleName") or "App")
        version = str(info.get("CFBundleShortVersionString") or info.get("CFBundleVersion") or "1.0")

        cmd = [env("ZSIGN", "zsign"), "-f", "-k", str(p12), "-p", pin, "-m", str(tmp / "p.mobileprovision"),
               "-b", bundle, "-n", name, "-W", "-U", "-z", "6", "-t", str(tmp), "-o", str(Path(a.out).resolve())]
        # ملف تصريح بمعرّف واحد لا يغطي الإضافات، فتُحذف حتى ينجح التنصيب
        drop_ext = has_ext and "*" not in prof["pattern"]
        if drop_ext:
            cmd.append("-E")
        if drop_ext or not has_ext:
            # المعرّف الفعلي بدل النجمة، مثلما يفعل Xcode
            full = f"{prof['team']}.{bundle}"
            ent = dict(prof["entitlements"], **{"application-identifier": full})
            if "keychain-access-groups" in ent:
                ent["keychain-access-groups"] = [full]
            (tmp / "ent.plist").write_bytes(plistlib.dumps(ent))
            cmd += ["-e", str(tmp / "ent.plist")]
        r = run([*cmd, str(Path(a.ipa).resolve())], cwd=tmp)
        log = (r.stdout + r.stderr).decode("utf-8", "replace").replace(pin, "***")
        print(log)
        if r.returncode != 0 or not Path(a.out).exists():
            raise Fail("فشل التوقيع. افتح سجل التشغيل في GitHub لمعرفة السبب.")

    d = Path(a.site) / "apps" / a.id
    page_url = f"{env('SITE_URL').rstrip('/')}/apps/{a.id}/"
    has_icon = bool(icon)
    if has_icon:
        (d / "icon.png").write_bytes(icon)
    meta = {"bundle-identifier": bundle, "bundle-version": version, "kind": "software", "title": name}
    assets = [{"kind": "software-package", "url": env("IPA_URL_PUBLIC")}]
    if has_icon:
        assets += [{"kind": k, "url": page_url + "icon.png"} for k in ("display-image", "full-size-image")]
    (d / "manifest.plist").write_bytes(plistlib.dumps({"items": [{"assets": assets, "metadata": meta}]}))

    size = Path(a.out).stat().st_size
    status.update(ok=True, name=name, bundle=bundle, version=version, size=size, icon=has_icon,
                  min_ios=str(info.get("MinimumOSVersion", "")), expires=prof["expires"],
                  devices=prof["devices"], all_devices=prof["all_devices"], extensions_removed=drop_ext,
                  sha256=hashlib.sha256(Path(a.out).read_bytes()).hexdigest())
    tpl = (ROOT / "web" / "install.template.html").read_text("utf-8")
    values = dict(NAME=name, VERSION=version, SIZE=f"{size / 1048576:.1f}", EXPIRES=prof["expires"],
                  MIN_IOS=status["min_ios"], MANIFEST=page_url + "manifest.plist", PAGE=page_url,
                  ICON="icon.png" if has_icon else "../../icon.png")
    page = re.sub(r"\{\{(\w+)\}\}", lambda m: html.escape(values[m[1]], quote=True), tpl)
    (d / "index.html").write_text(page, "utf-8")


def main():
    ap = argparse.ArgumentParser()
    for x in ("ipa", "site", "id", "out"):
        ap.add_argument("--" + x, required=True)
    a = ap.parse_args()
    if not re.fullmatch(r"[a-z0-9]{8,32}", a.id):
        sys.exit("bad id")
    d = Path(a.site) / "apps" / a.id
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    status = {"id": a.id, "ok": False, "date": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    try:
        build(a, status)
    except Fail as e:
        status["error"] = str(e)
    except Exception as e:  # خطأ غير متوقع: يُسجّل ويظهر للمستخدم بدل الانتظار بلا نتيجة
        print(repr(e), file=sys.stderr)
        status["error"] = "حدث خطأ غير متوقع أثناء التوقيع. راجع سجل التشغيل في GitHub."
    (d / "status.json").write_text(json.dumps(status, ensure_ascii=False), "utf-8")
    print(json.dumps(status, ensure_ascii=False))
    sys.exit(0 if status["ok"] else 3)


if __name__ == "__main__":
    main()
