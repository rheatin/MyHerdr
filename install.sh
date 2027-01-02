#!/bin/sh
# MyHerdr one-click installer (macOS / Linux):
#   curl -fsSL https://github.com/rheatin/MyHerdr/releases/latest/download/install.sh | sh
set -eu
repo="rheatin/MyHerdr"
url="https://github.com/$repo/releases/latest/download/MyHerdr.tar.gz"
home_dir="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "$url" | tar -xz -C "$tmp"
src="$tmp"
if [ ! -d "$src/layouts" ]; then
  for d in "$tmp"/*; do
    if [ -d "$d/layouts" ]; then src="$d"; break; fi
  done
fi
[ -d "$src/layouts" ] || { echo "Release archive has no layouts directory" >&2; exit 1; }
backup="$home_dir/.myherdr-backup-$(date +%Y%m%d-%H%M%S)"
for root in layouts themes mods; do
  [ -d "$src/$root" ] || continue
  mkdir -p "$home_dir/$root"
  for item in "$src/$root"/*; do
    [ -e "$item" ] || continue
    name="$(basename "$item")"
    dest="$home_dir/$root/$name"
    if [ -e "$dest" ]; then
      mkdir -p "$backup/$root"
      cp -R "$dest" "$backup/$root/"
    fi
    rm -rf "$dest"
    cp -R "$item" "$dest"
  done
done
echo "MyHerdr (Nightglass) installed into $home_dir"
[ -d "$backup" ] && echo "Previous files backed up to $backup"
echo "Open Herdr > Settings > Layout and choose 'nightglass' (or run: herdr-app do layout.switch --name nightglass)."
