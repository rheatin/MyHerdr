# MyHerdr

Nightglass panel layout for [Herdr](https://github.com/rheatin/herdr) — the workspace I run day to day: tree sidebar, four-column Board, compact terminal header, queue prompts to the focused agent, Recent Agents, copy-on-select and right-click paste.

## Install directly from GitHub

### Windows (PowerShell)
```powershell
irm https://raw.githubusercontent.com/rheatin/MyHerdr/main/install.ps1 | iex
```

### macOS / Linux
```sh
curl -fsSL https://raw.githubusercontent.com/rheatin/MyHerdr/main/install.sh | sh
```

The installer downloads the repo and copies `layouts/`, `themes/` and `mods/` into `~/.config/herdr-app` (honoring `HERDR_APP_HOME`), backing up any files it replaces. Then pick `nightglass` in Herdr: **Settings → Layout**, or run:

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

## Auto update check (fingerprint heartbeat)

Installed copies check `manifest.json` from this repo shortly after start and then every 5 minutes:
- it hashes local panel files and compares them with the GitHub manifest;
- when a file differs, a popup appears listing the changed files;
- **Update now** downloads the latest archive from GitHub, installs `layouts/`, `themes/` and `mods/` in one click, and reloads Nightglass;
- **Later** closes the popup for that manifest version.

To publish an update: change files, run `python3 scripts/build_manifest.py`, commit and push.

## Notes

- Fonts are not hard-coded; they follow each person's `settings.json` / Settings → Look.
- Toggle the Board button with `layouts.nightglass.board` in `settings.json`.
- `nightglass-emu` is optional; without Android tooling the rest of the layout works normally.
