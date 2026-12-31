# MyHerdr one-click installer (Windows): irm https://raw.githubusercontent.com/rheatin/MyHerdr/main/install.ps1 | iex
$ErrorActionPreference = "Stop"
$repo = "rheatin/MyHerdr"
$url = "https://github.com/$repo/archive/refs/heads/main.tar.gz"
$homeDir = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $env:USERPROFILE ".config\herdr-app" }
$tmp = Join-Path $env:TEMP ("myherdr-install-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $tgz = Join-Path $tmp "repo.tar.gz"
  $ok = $false
  if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
    & curl.exe -fsSL -o $tgz $url
    if ($LASTEXITCODE -eq 0) { $ok = $true }
  }
  if (-not $ok) { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $tgz }
  if (-not (Get-Command tar.exe -ErrorAction SilentlyContinue)) { throw "tar.exe not found (Windows 10/11 includes it)" }
  & tar.exe -xzf $tgz -C $tmp
  if ($LASTEXITCODE -ne 0) { throw "extract failed" }
  $src = Join-Path $tmp "MyHerdr-main"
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
