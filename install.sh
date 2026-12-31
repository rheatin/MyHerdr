#!/bin/sh
# MyHerdr one-click installer (macOS / Linux):
#   curl -fsSL https://raw.githubusercontent.com/rheatin/MyHerdr/main/install.sh | sh
set -eu
repo="rheatin/MyHerdr"
url="https://github.com/$repo/archive/refs/heads/main.tar.gz"
home_dir="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl -fsSL "$url" | tar -xz -C "$tmp"
src="$tmp/MyHerdr-main"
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
