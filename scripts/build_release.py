#!/usr/bin/env python3
"""Build release archives in dist/ from the current checkout (for a GitHub Release)."""
import gzip
import io
import os
import tarfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, "dist")
ROOTS = ("layouts", "themes", "mods")
FILES = ("manifest.json", "README.md", "install.ps1", "install.sh", "settings-snippet.json")
SKIP_DIRS = {"__pycache__", ".git"}
SKIP_FILES = {".DS_Store", "Thumbs.db", "gpui-kit.d.ts", "jsconfig.json"}


def release_files():
    entries = []
    for name in FILES:
        p = os.path.join(ROOT, name)
        if os.path.isfile(p):
            entries.append((name, p))
    for top in ROOTS:
        base = os.path.join(ROOT, top)
        if not os.path.isdir(base):
            continue
        for dp, dns, fns in os.walk(base):
            dns[:] = sorted(d for d in dns if d not in SKIP_DIRS)
            for fn in sorted(fns):
                if fn in SKIP_FILES or fn in {".DS_Store", "Thumbs.db"}:
                    continue
                p = os.path.join(dp, fn)
                rel = os.path.relpath(p, ROOT).replace("\\", "/")
                entries.append((rel, p))
    return entries


def write_zip(path, entries):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for rel, p in entries:
            zi = zipfile.ZipInfo(rel, date_time=(2020, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = (0o644 & 0xFFFF) << 16
            with open(p, "rb") as f:
                z.writestr(zi, f.read())


def write_tar_gz(path, entries):
    with open(path, "wb") as raw:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode="w") as tar:
                for rel, p in entries:
                    data = open(p, "rb").read()
                    ti = tarfile.TarInfo(rel)
                    ti.size = len(data)
                    ti.mtime = 0
                    ti.mode = 0o644
                    tar.addfile(ti, io.BytesIO(data))


def main():
    entries = release_files()
    os.makedirs(DIST, exist_ok=True)
    zpath = os.path.join(DIST, "MyHerdr.zip")
    tpath = os.path.join(DIST, "MyHerdr.tar.gz")
    write_zip(zpath, entries)
    write_tar_gz(tpath, entries)
    print(f"dist/MyHerdr.zip: {len(entries)} files, {os.path.getsize(zpath)} bytes")
    print(f"dist/MyHerdr.tar.gz: {len(entries)} files, {os.path.getsize(tpath)} bytes")


if __name__ == "__main__":
    main()
