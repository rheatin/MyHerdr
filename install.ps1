# MyHerdr one-click installer (Windows): irm https://github.com/rheatin/MyHerdr/releases/latest/download/install.ps1 | iex
$ErrorActionPreference = "Stop"
$repo = "rheatin/MyHerdr"
$base = "https://github.com/$repo/releases/latest/download"
$url = "$base/MyHerdr.zip"
$homeDir = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $env:USERPROFILE ".config\herdr-app" }
$tmp = Join-Path $env:TEMP ("myherdr-install-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp "MyHerdr.zip"
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $extract = Join-Path $tmp "release"
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $extract)
  $src = $extract
  if (-not (Test-Path (Join-Path $src "layouts"))) {
    $found = Get-ChildItem $extract -Directory | Where-Object { Test-Path (Join-Path $_.FullName "layouts") } | Select-Object -First 1
    if ($found) { $src = $found.FullName }
  }
  if (-not (Test-Path (Join-Path $src "layouts"))) { throw "Release archive has no layouts directory" }
  $backup = Join-Path $homeDir (".myherdr-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
  foreach ($root in @("layouts", "themes", "mods")) {
    $from = Join-Path $src $root
    if (-not (Test-Path $from)) { continue }
    $to = Join-Path $homeDir $root
    New-Item -ItemType Directory -Force -Path $to | Out-Null
    Get-ChildItem $from -Force | ForEach-Object {
      $target = Join-Path $to $_.Name
      if (Test-Path $target) {
        $b = Join-Path $backup "$root\$($_.Name)"
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $b) | Out-Null
        Copy-Item $target $b -Recurse -Force
      }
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
  Write-Host "MyHerdr (Nightglass) installed into $homeDir"
  if (Test-Path $backup) { Write-Host "Previous files backed up to $backup" }
  Write-Host "Open Herdr > Settings > Layout and choose 'nightglass' (or run: herdr-app do layout.switch --name nightglass)."
} finally {
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
}
