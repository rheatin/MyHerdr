#!/usr/bin/env python3
"""Build or check manifest.json (release tag + SHA-256 of every panel text file)."""
import argparse
import hashlib
import json
import os
import sys
import time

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


def normalized_text(p):
    return open(p, "rb").read().decode("utf-8").replace("\r\n", "\n")


def hashes():
    return {
        rel: hashlib.sha256(normalized_text(p).encode("utf-8")).hexdigest()
        for rel, p in sorted(panel_files())
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--version", metavar="TAG", help="manifest version (release tag, e.g. v2027.01.02-1)")
    ap.add_argument("--check", action="store_true", help="verify manifest.json hashes (and --version) match the tree")
    args = ap.parse_args()

    manifest_path = os.path.join(ROOT, "manifest.json")
    current = hashes()

    if args.check:
        try:
            man = json.load(open(manifest_path, encoding="utf-8"))
        except Exception as e:
            sys.exit(f"manifest.json: cannot read: {e}")
        errors = []
        if args.version and man.get("version") != args.version:
            errors.append(f"version is {man.get('version')!r}, expected {args.version!r}")
        recorded = man.get("files")
        if not isinstance(recorded, dict):
            errors.append("missing files map")
            recorded = {}
        for rel in sorted(set(current) | set(recorded)):
            if rel not in current:
                errors.append(f"missing file: {rel}")
            elif rel not in recorded:
                errors.append(f"not in manifest: {rel}")
            elif current[rel] != recorded[rel]:
                errors.append(f"hash mismatch: {rel}")
        if errors:
            print("manifest check failed:", file=sys.stderr)
            for e in errors[:40]:
                print("  " + e, file=sys.stderr)
            if len(errors) > 40:
                print(f"  ... and {len(errors) - 40} more", file=sys.stderr)
            sys.exit(1)
        print(f"manifest.json: OK ({len(current)} files, version {man.get('version')})")
        return

    version = args.version or time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    out = {"version": version, "files": current}
    with open(manifest_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"manifest.json: {len(current)} files, version {version}")


if __name__ == "__main__":
    main()
