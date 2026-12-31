#!/usr/bin/env python3
"""Regenerate manifest.json (version + SHA-256 of every panel text file)."""
import hashlib, json, os, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_NAMES = {"gpui-kit.d.ts", "jsconfig.json"}
SKIP_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2", ".ttf"}

def panel_files():
    for top in ("layouts", "themes", "mods"):
        base = os.path.join(ROOT, top)
        for dp, _, fs in os.walk(base):
            for f in sorted(fs):
                if f in SKIP_NAMES or os.path.splitext(f)[1].lower() in SKIP_EXT:
                    continue
                p = os.path.join(dp, f)
                rel = os.path.relpath(p, ROOT).replace("\\", "/")
                yield rel, p

def main():
    files = {}
    for rel, p in sorted(panel_files()):
        try:
            text = open(p, "rb").read().decode("utf-8").replace("\r\n", "\n")
        except UnicodeDecodeError:
            continue
        files[rel] = hashlib.sha256(text.encode("utf-8")).hexdigest()
    out = {
        "version": time.strftime("%Y%m%d-%H%M%S", time.gmtime()),
        "files": files,
    }
    with open(os.path.join(ROOT, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"manifest.json: {len(files)} files, version {out['version']}")

if __name__ == "__main__":
    main()
