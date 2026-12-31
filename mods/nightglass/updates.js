// Fingerprint check against the MyHerdr GitHub repo + one-click layout update.
import { exec, readTextFile, appHome, shared, setShared, openOverlay, window, checking } from "herdr";
import { createHash } from "crypto";

export const UPDATE_URL = "https://raw.githubusercontent.com/rheatin/MyHerdr/main/manifest.json";
export const ARCHIVE_URL = "https://github.com/rheatin/MyHerdr/archive/refs/heads/main.tar.gz";
export const UPDATE_PENDING = "nightglass.update.pending";
export const UPDATE_NOTIFIED = "nightglass.update.notified";

const norm = (s) => String(s).replace(/\r\n/g, "\n");
const sha = (text) => createHash("sha256").update(norm(text)).digest("hex");

async function fetchManifest() {
  const bin = window()?.platform === "windows" ? "curl.exe" : "curl";
  const res = await exec(bin, ["-fsSL", "--max-time", "12", UPDATE_URL]);
  if (res.code !== 0) throw new Error(res.stderr || "manifest download failed");
  return JSON.parse(res.stdout);
}

export async function compareLayout() {
  const man = await fetchManifest();
  const home = appHome();
  const changes = [];
  for (const [rel, want] of Object.entries(man.files ?? {})) {
    const text = await readTextFile(`${home}/${rel}`);
    if (text == null || sha(text) !== want) changes.push(rel);
  }
  return { version: man.version ?? "new", changes };
}

export async function checkLayoutUpdate(view, cx, autoOpen = true) {
  if (checking() || view.updateBusy) return;
  view.updateBusy = true;
  try {
    const { version, changes } = await compareLayout();
    if (!changes.length) {
      if (shared(UPDATE_PENDING)) setShared(UPDATE_PENDING, null);
      return;
    }
    setShared(UPDATE_PENDING, { version, changes });
    if (autoOpen && shared(UPDATE_NOTIFIED) !== version) {
      setShared(UPDATE_NOTIFIED, version);
      openOverlay({
        mod: "nightglass", kind: "dialog", modal: false, frame: "none",
        width: 440, height: 280, props: { role: "update" }
      });
    }
    cx.notify();
  } catch {
    // offline or GitHub unreachable: keep the current layout silently
  } finally {
    view.updateBusy = false;
  }
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export async function applyLayoutUpdate() {
  const home = appHome().replace(/\\/g, "/");
  const platform = window()?.platform ?? "linux";
  if (platform === "windows") {
    const script = `
$ErrorActionPreference = 'Stop'
$tmp = Join-Path $env:TEMP ('myherdr-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $tgz = Join-Path $tmp 'repo.tar.gz'
  $url = 'https://github.com/rheatin/MyHerdr/archive/refs/heads/main.tar.gz'
  $ok = $false
  if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
    & curl.exe -fsSL -o $tgz $url
    if ($LASTEXITCODE -eq 0) { $ok = $true }
  }
  if (-not $ok) {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tgz
  }
  $tar = Get-Command tar.exe -ErrorAction SilentlyContinue
  if ($tar) { & tar.exe -xzf $tgz -C $tmp } else { throw 'tar.exe not found' }
  if ($LASTEXITCODE -ne 0) { throw 'extract failed' }
  $src = Join-Path $tmp 'MyHerdr-main'
  $dst = ${psQuote(home)}
  foreach ($root in @('layouts','themes','mods')) {
    $from = Join-Path $src $root
    if (-not (Test-Path $from)) { continue }
    $to = Join-Path $dst $root
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    Get-ChildItem $from -Force | ForEach-Object {
      $target = Join-Path $to $_.Name
      if ($_.PSIsContainer) {
        New-Item -ItemType Directory -Force -Path $target | Out-Null
        Get-ChildItem $_.FullName -Force | ForEach-Object {
          Copy-Item $_.FullName (Join-Path $target $_.Name) -Recurse -Force
        }
      } else {
        Copy-Item $_.FullName $target -Force
      }
    }
  }
  'ok'
} finally {
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
}`;
    const res = await exec("powershell", ["-NoProfile", "-Command", script], { timeout: 120000 });
    if (res.code !== 0) throw new Error(res.stderr || res.stdout || "update failed");
  } else {
    const script = `
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL ${shQuote(ARCHIVE_URL)} | tar -xz -C "$tmp"
src="$tmp/MyHerdr-main"
dst=${shQuote(home)}
for root in layouts themes mods; do
  [ -d "$src/$root" ] || continue
  mkdir -p "$dst/$root"
  for item in "$src/$root"/*; do
    [ -e "$item" ] || continue
    name=$(basename "$item")
    rm -rf "$dst/$root/$name"
    cp -R "$item" "$dst/$root/$name"
  done
done
echo ok`;
    const res = await exec("sh", ["-c", script], { timeout: 120000 });
    if (res.code !== 0) throw new Error(res.stderr || res.stdout || "update failed");
  }
  setShared(UPDATE_PENDING, null);
}
