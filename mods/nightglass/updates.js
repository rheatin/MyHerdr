// Fingerprint check against the latest MyHerdr GitHub Release + one-click layout update.
// Releases are immutable tag checkpoints; the main branch is never treated as an update.
import { exec, readTextFile, appHome, shared, setShared, openOverlay, window, checking } from "herdr";
import { createHash } from "crypto";

const REPO = "rheatin/MyHerdr";
export const UPDATE_URL = `https://github.com/${REPO}/releases/latest/download/manifest.json`;
export const UPDATE_PENDING = "nightglass.update.pending";
export const UPDATE_NOTIFIED = "nightglass.update.notified";
const IGNORED_KEY = "myherdr.update.ignored";
const INSTALLED_KEY = "myherdr.update.installed";

const assetUrl = (version, name) => `https://github.com/${REPO}/releases/download/${encodeURIComponent(version)}/${name}`;
const norm = (s) => String(s).replace(/\r\n/g, "\n");
const sha = (text) => createHash("sha256").update(norm(text)).digest("hex");

const localGet = (key) => { try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; } };
const localSet = (key, value) => { try { globalThis.localStorage?.setItem(key, value); } catch { /* storage unavailable */ } };
const localRemove = (key) => { try { globalThis.localStorage?.removeItem(key); } catch { /* storage unavailable */ } };
const ignoredVersion = () => localGet(IGNORED_KEY) ?? shared("myherdr.update.ignored") ?? null;
const installedVersion = () => localGet(INSTALLED_KEY) ?? shared("myherdr.update.installed") ?? null;
const markInstalled = (version) => { localSet(INSTALLED_KEY, version); setShared("myherdr.update.installed", version); };
const markIgnored = (version) => { localSet(IGNORED_KEY, version); setShared("myherdr.update.ignored", version); };

async function fetchManifest(version = null) {
  const url = version ? assetUrl(version, "manifest.json") : UPDATE_URL;
  const bin = window()?.platform === "windows" ? "curl.exe" : "curl";
  const res = await exec(bin, ["-fsSL", "--max-time", "12", url]);
  if (res.code !== 0) throw new Error(res.stderr || "manifest download failed");
  const man = JSON.parse(res.stdout);
  if (!man || typeof man.version !== "string" || !man.version || !man.files || typeof man.files !== "object") {
    throw new Error("invalid release manifest");
  }
  if (version && man.version !== version) throw new Error("release manifest version mismatch");
  return man;
}

export async function compareLayout() {
  const man = await fetchManifest();
  const home = appHome();
  const changes = [];
  for (const [rel, want] of Object.entries(man.files ?? {})) {
    const text = await readTextFile(`${home}/${rel}`);
    if (text == null || sha(text) !== want) changes.push(rel);
  }
  return { version: man.version, changes };
}

export async function checkLayoutUpdate(view, cx, autoOpen = true) {
  if (checking() || view.updateBusy) return;
  view.updateBusy = true;
  try {
    const { version, changes } = await compareLayout();
    if (!changes.length) {
      if (installedVersion() !== version) markInstalled(version);
      if (shared(UPDATE_PENDING)) setShared(UPDATE_PENDING, null);
      return;
    }
    // One notification / Later per tag; local edits on top of the currently installed tag do not nag.
    if (ignoredVersion() === version || installedVersion() === version) {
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
    // offline or no release yet: keep the current layout silently
  } finally {
    view.updateBusy = false;
  }
}

export function ignoreUpdate() {
  const version = shared(UPDATE_PENDING)?.version;
  if (version) markIgnored(version);
  setShared(UPDATE_PENDING, null);
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const stageFrom = (res) => {
  const line = String(res.stdout || "").split(/\r?\n/).reverse().find(l => l.startsWith("MYHERDR_STAGE="));
  if (!line) throw new Error(res.stderr || res.stdout || "release extraction failed");
  return line.slice("MYHERDR_STAGE=".length).trim();
};

export async function applyLayoutUpdate() {
  let version = shared(UPDATE_PENDING)?.version;
  if (!version) version = (await fetchManifest()).version;
  const man = await fetchManifest(version);
  const home = appHome().replace(/\\/g, "/");
  const platform = window()?.platform ?? "linux";
  const zipUrl = assetUrl(version, "MyHerdr.zip");
  const tarUrl = assetUrl(version, "MyHerdr.tar.gz");
  let stage = "";
  let download;
  if (platform === "windows") {
    const script = `
$ErrorActionPreference = 'Stop'
$tmp = Join-Path $env:TEMP ('myherdr-update-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'MyHerdr.zip'
  Invoke-WebRequest -UseBasicParsing -Uri ${psQuote(zipUrl)} -OutFile $zip
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $extract = Join-Path $tmp 'stage'
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $extract)
  $src = $extract
  if (-not (Test-Path (Join-Path $src 'layouts'))) {
    $found = Get-ChildItem $extract -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'layouts') } | Select-Object -First 1
    if ($found) { $src = $found.FullName }
  }
  if (-not (Test-Path (Join-Path $src 'layouts'))) { throw 'Release archive has no layouts directory' }
  Write-Output ('MYHERDR_STAGE=' + $src.Replace('\\','/'))
} catch {
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
  throw
}`;
    download = await exec("powershell", ["-NoProfile", "-Command", script], { timeout: 120000 });
  } else {
    const script = `
set -eu
tmp=$(mktemp -d)
curl -fsSL ${shQuote(tarUrl)} | tar -xz -C "$tmp" || { rm -rf "$tmp"; exit 1; }
src="$tmp"
if [ ! -d "$src/layouts" ]; then
  for d in "$tmp"/*; do
    if [ -d "$d/layouts" ]; then src="$d"; break; fi
  done
fi
if [ ! -d "$src/layouts" ]; then rm -rf "$tmp"; echo "Release archive has no layouts directory" >&2; exit 1; fi
echo "MYHERDR_STAGE=$src"`;
    download = await exec("sh", ["-c", script], { timeout: 120000 });
  }
  if (download.code !== 0) throw new Error(download.stderr || download.stdout || "update download failed");
  stage = stageFrom(download);

  try {
    // Verify every release text file before touching the installed copy.
    for (const [rel, want] of Object.entries(man.files ?? {})) {
      const text = await readTextFile(`${stage}/${rel}`);
      if (text == null) throw new Error(`Release is missing ${rel}`);
      if (sha(text) !== want) throw new Error(`Checksum mismatch: ${rel}`);
    }

    if (platform === "windows") {
      const script = `
$ErrorActionPreference = 'Stop'
$src = ${psQuote(stage)}
$dst = ${psQuote(home)}
foreach ($root in @('layouts','themes','mods')) {
  $from = Join-Path $src $root
  if (-not (Test-Path $from)) { continue }
  $to = Join-Path $dst $root
  New-Item -ItemType Directory -Force -Path $to | Out-Null
  Get-ChildItem $from -Force | ForEach-Object {
    $target = Join-Path $to $_.Name
    if ($_.PSIsContainer) {
      if (Test-Path $target) { Remove-Item -Recurse -Force $target }
      Copy-Item $_.FullName $target -Recurse -Force
    } else {
      Copy-Item $_.FullName $target -Force
    }
  }
}
'ok'`;
      const res = await exec("powershell", ["-NoProfile", "-Command", script], { timeout: 120000 });
      if (res.code !== 0) throw new Error(res.stderr || res.stdout || "update failed");
    } else {
      const script = `
set -eu
src=${shQuote(stage)}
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
    markInstalled(version);
    localRemove(IGNORED_KEY);
    setShared("myherdr.update.ignored", null);
    setShared(UPDATE_PENDING, null);
    return version;
  } finally {
    try {
      if (stage) {
        if (platform === "windows") await exec("powershell", ["-NoProfile", "-Command", `Remove-Item -Recurse -Force ${psQuote(stage)} -ErrorAction SilentlyContinue`], { timeout: 30000 });
        else await exec("sh", ["-c", `rm -rf ${shQuote(stage)}`], { timeout: 30000 });
      }
    } catch { /* temp cleanup best effort */ }
  }
}
