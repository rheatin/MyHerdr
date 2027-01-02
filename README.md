# MyHerdr

Nightglass panel layout for [Herdr](https://github.com/rheatin/herdr) — the workspace I run day to day: tree sidebar, four-column Board, compact terminal header, queue prompts to the focused agent, Recent Agents, copy-on-select and right-click paste.

## Install directly from GitHub

### Windows (PowerShell)
```powershell
irm https://github.com/rheatin/MyHerdr/releases/latest/download/install.ps1 | iex
```

### macOS / Linux
```sh
curl -fsSL https://github.com/rheatin/MyHerdr/releases/latest/download/install.sh | sh
```

The installer downloads the latest tagged GitHub Release and copies `layouts/`, `themes/` and `mods/` into `~/.config/herdr-app` (honoring `HERDR_APP_HOME`), backing up any files it replaces. Then pick `nightglass` in Herdr: **Settings → Layout**, or run:

```sh
herdr-app do layout.switch --name nightglass
```

`settings-snippet.json` has optional settings (`copy_on_select`, layout options). Copy-on-select is on by default in Herdr; paste-menu already makes terminal right-click paste directly.

## What is inside

- `layouts/nightglass.json` + `nightglass.svg` — the layout (sidebar, Board, pane header, terminal padding)
- `themes/nightglass.json`, `nightglass-light.json` — dark / light themes
- `mods/nightglass/` — sidebar, tree spaces, stats, queue popup, recent agents, update checker
- `mods/nightglass-toast/` — toast look
- `mods/nightglass-emu/` — Android emulator dock (optional; needs `scrcpy` / `adb` / SSH)
- `mods/paste-menu/` — terminal right-click pastes the clipboard
- `manifest.json` — version + SHA-256 fingerprint of every panel file

## Releases and auto update

Clients only update to **GitHub Release tags**; `main` is for development and is never polled by installed copies.

Installed copies check the latest release manifest (`releases/latest/download/manifest.json`) shortly after start and then every 5 minutes:
- it hashes local panel files and compares them with the release manifest;
- when a file differs, a popup appears listing the changed files and the release tag;
- **Update now** downloads the release's pinned archives (`MyHerdr.zip` / `MyHerdr.tar.gz`), verifies every file's SHA-256 against that release's manifest, then installs `layouts/`, `themes/` and `mods/` and reloads Nightglass;
- **Later** ignores that release tag; only a newer tag prompts again;
- local edits on top of the already-installed release tag do not trigger nagging.

### Publish a release

```sh
python3 scripts/build_manifest.py --version v2027.01.02-1
git add -A
git commit -m "Release v2027.01.02-1"
git tag v2027.01.02-1
git push origin main
git push origin v2027.01.02-1
```

Pushing the `v*` tag runs `.github/workflows/release.yml`, which checks that `manifest.json` matches the tree and tag, builds `MyHerdr.zip` / `MyHerdr.tar.gz`, and creates the GitHub Release with `manifest.json` and the installers as assets.

Local development does not need to match a release: run `python3 scripts/build_manifest.py` (or a dev version) only when preparing a release; never point clients at `main`.

## Notes

- Fonts are not hard-coded; they follow each person's `settings.json` / Settings → Look.
- Toggle the Board button with `layouts.nightglass.board` in `settings.json`.
- `nightglass-emu` is optional; without Android tooling the rest of the layout works normally.
