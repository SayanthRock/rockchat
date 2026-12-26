#!/usr/bin/env python3
"""Rebuild the downloadable TWA APK at the website version.

The downloadable app is a Trusted Web Activity wrapper: it opens the live
website, so its screens/options always match the website. Only the APK
versionName/versionCode go stale. This script takes the currently embedded
APK (lib/apk-base64.ts), patches its binary AndroidManifest.xml to the
version in lib/version.ts, strips the old signature, and writes an unsigned
APK. CI then zipaligns and signs it with the release keystore from GitHub
Actions secrets and re-embeds it as base64. The signing key itself is never
in the repo.
"""
import base64
import re
import struct
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def website_version() -> str:
    text = (ROOT / "lib/version.ts").read_text()
    m = re.search(r'APP_VERSION\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"', text)
    if not m:
        sys.exit("APP_VERSION not found in lib/version.ts")
    return m.group(1)


def embedded_apk() -> bytes:
    text = (ROOT / "lib/apk-base64.ts").read_text()
    if "APK_BASE64" not in text:
        sys.exit("APK_BASE64 not found in lib/apk-base64.ts")
    # The base64 may be split into several concatenated string chunks.
    chunks = re.findall(r'"([A-Za-z0-9+/=]+)"', text.split("APK_BASE64", 1)[1])
    if not chunks:
        sys.exit("APK_BASE64 value not found in lib/apk-base64.ts")
    return base64.b64decode("".join(chunks))


def patch_manifest(data: bytes, version: str, code: int) -> bytes:
    # versionName lives in the UTF-16 string pool; same-length replace only.
    names = re.findall(rb"(?:[0-9]\x00\.\x00[0-9]\x00\.\x00[0-9]{1,2}(?:\x00[0-9])?\x00)", data)
    old = None
    for n in names:
        s = n.decode("utf-16-le")
        if re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", s) and len(s) == len(version):
            old = s
            break
    if old is None:
        sys.exit(f"no same-length versionName found to patch to {version}")
    data = data.replace(old.encode("utf-16-le"), version.encode("utf-16-le"))
    # versionCode is a single int32 in the manifest attribute chunk.
    major, minor, patch = (int(x) for x in old.split("."))
    old_code = major * 1000 + minor * 100 + patch
    offsets = [i for i in range(len(data) - 4)
               if struct.unpack_from("<i", data, i)[0] == old_code]
    if len(offsets) != 1:
        sys.exit(f"versionCode {old_code} found at {len(offsets)} offsets, expected 1")
    i = offsets[0]
    return data[:i] + struct.pack("<i", code) + data[i + 4:]


def main() -> None:
    version = website_version()
    major, minor, patch = (int(x) for x in version.split("."))
    code = major * 1000 + minor * 100 + patch
    src = ROOT / ".twa-source.apk"
    src.write_bytes(embedded_apk())
    out = ROOT / ".twa-unsigned.apk"
    zin = zipfile.ZipFile(src)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for info in zin.infolist():
            name = info.filename
            if (name.startswith("META-INF/") and "versions" not in name
                    and name.rsplit(".", 1)[-1].upper() in ("SF", "RSA", "DSA", "EC", "MF")):
                continue  # old signature; CI re-signs
            data = zin.read(name)
            if name == "AndroidManifest.xml":
                data = patch_manifest(data, version, code)
            ct = (zipfile.ZIP_STORED
                  if name == "resources.arsc" or name.endswith(".so")
                  else zipfile.ZIP_DEFLATED)
            zi = zipfile.ZipInfo(name, date_time=info.date_time)
            zi.compress_type = ct
            zi.external_attr = info.external_attr
            z.writestr(zi, data)
    print(f"unsigned TWA APK v{version} (versionCode {code}) -> {out}")


if __name__ == "__main__":
    main()
