#!/usr/bin/env python3
"""Embed a signed APK as base64 in lib/apk-base64.ts (chunked strings)."""
import base64, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
def main():
    if len(sys.argv) != 2:
        sys.exit("usage: embed-apk.py <signed.apk>")
    data = Path(sys.argv[1]).read_bytes()
    b64 = base64.b64encode(data).decode()
    chunks = [b64[i:i+100000] for i in range(0, len(b64), 100000)]
    body = " +\n  ".join(f'"{c}"' for c in chunks)
    (ROOT / "lib/apk-base64.ts").write_text(
        "// Downloadable ROCK CHAT Android app (TWA), embedded as base64.\n"
        "// Auto-updated by .github/workflows/twa-apk-auto.yml on version bump.\n"
        f"export const APK_BASE64 =\n  {body};\n")
    print(f"embedded {len(data)} bytes")
if __name__ == "__main__":
    main()
