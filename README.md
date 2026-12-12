<div align="center">

# Persian Calendar Card

**A Jalali (Shamsi) calendar card beside the Gregorian calendar in the GNOME Shell clock popup, with Iranian holidays and offline-first occasions.**

[![GNOME Shell 45-51](https://badgen.net/badge/GNOME%20Shell/45%E2%80%9351/blue)](metadata.json)
[![Version 1.2.0](https://badgen.net/badge/Version/1.2.0/purple)](metadata.json)
[![Runtime GJS ESM](https://badgen.net/badge/Runtime/GJS%20ESM/orange)](extension.js)
[![Offline Seed 1404-1410](https://badgen.net/badge/Offline%20Seed/1404%E2%80%931410/cyan)](src/events-data.json)
[![Display X11 & Wayland](https://badgen.net/badge/Display/X11%20%7C%20Wayland/grey)](README.md)
[![License: MIT](https://badgen.net/badge/License/MIT/green)](LICENSE)

<img width="100%" alt="Gnome Persian Calendar Card" src="https://github.com/user-attachments/assets/18bedc88-b1cb-4887-8cf4-dd92d5b17e72" />

</div>

---

## Features

- **Side-by-Side RTL Card:** Displays a Saturday-to-Friday Jalali calendar next to the Gregorian column using `jalaali.js` (Borkowski algorithm).
- **Theme-Native Styling:** Reuses GNOME Shell's `datemenu-calendar-column`, `calendar-*`, `pager-button`, `events-button`, and `datemenu-today-button` classes, adapting holiday red (`#c01c24` / `#f66151`) to light and dark surfaces.
- **Two-Way Sync & Navigation:** Syncs day selection with the Gregorian calendar, jumps to today on header click, switches months on mouse scroll, and keeps occasions cleanly scrollable inside a compact card.
- **Offline-First Occasions:** Ships bundled `1404–1410` data in [`src/events-data.json`](src/events-data.json) with no automatic background requests, plus a manual refresh button in the occasions card that validates and caches the viewed month from `pnldev.com` into `~/.cache/persian-calendar-card/`.

## Supported Systems

Works on any Linux distribution running **GNOME Shell 45–51** (Wayland on 45–51, X11 on 45–49):

| Distribution | GNOME Shell |
| :--- | :--- |
| **Zorin OS 18** | `46` |
| **Ubuntu** `24.04 LTS` / `24.10` / `25.04` / `25.10` / `26.04 LTS` / `26.10` | `46`–`51` |
| **Fedora Workstation** `39`–`45` | `45`–`51` |
| **Debian 13 (Trixie)** | `48` |
| **Arch Linux** | `45`–`51` |

## Install

### Option 1: From GNOME Extensions (Recommended)

[<img width="200" alt="Get it on GNOME Extensions" src="https://github.com/andyholmes/gnome-shell-extensions-badge/raw/master/get-it-on-ego.png">](https://extensions.gnome.org/extension/12227/persian-calendar-card/)

### Option 2: From Release Bundle

1. Download [`persian-calendar-card@mahyardyn.shell-extension.zip`](https://github.com/mahyardyn/gnome-persian-calendar-card/releases/latest/download/persian-calendar-card@mahyardyn.shell-extension.zip) from the latest GitHub Release.

2. Open Terminal in the folder where you saved the file (for example `~/Downloads`) and run:

   ```bash
   gnome-extensions install -f persian-calendar-card@mahyardyn.shell-extension.zip
   ```

3. **Reload GNOME Shell** so it detects the new extension:
   - **Wayland:** Log out and log back in.
   - **X11:** Press `Alt + F2`, type `r`, and press `Enter`.

4. Enable the extension from Terminal (or toggle **Persian Calendar Card** on in the **Extension Manager** app):

   ```bash
   gnome-extensions enable persian-calendar-card@mahyardyn
   ```

5. Click the clock on your panel to open the calendar popup.

### Option 3: Build from Source

Requires `gnome-extensions` CLI and `python3`:

```bash
git clone https://github.com/mahyardyn/gnome-persian-calendar-card.git
cd gnome-persian-calendar-card
./build.sh install
# Reload GNOME Shell (logout/login on Wayland, Alt+F2 -> r on X11), then:
gnome-extensions enable persian-calendar-card@mahyardyn
```

## Uninstall & Logs

```bash
gnome-extensions disable persian-calendar-card@mahyardyn
gnome-extensions uninstall persian-calendar-card@mahyardyn
journalctl -f -o cat /usr/bin/gnome-shell
```

## Development

```bash
node --test tests/*.test.mjs   # Run unit and manifest tests (Node.js 20+)
./build.sh                     # Pack and verify dist/ bundle
./build.sh install             # Pack and install locally
```

## License

[MIT](LICENSE) © 2026 Mahyar Dayani (mahyardyn)

---

## Changelog

### v1.2.0

- **Modular `src/` Architecture:** Split `extension.js` into focused single-responsibility ES modules (`src/calendarCard.js`, `src/eventsStore.js`, `src/jalaali.js`) with strict process isolation and minimal lifecycle orchestration in `extension.js`.
- **E.G.O. Review Compliance:** Removed unnecessary `try-catch` wrappers, redundant optional chaining (`?.`), and LLM-style comments; standardized `constructor()` + `super()`, `GLib.Source.remove()`, and `menu.box` usage for GNOME Shell 45–51.
- **Metadata & Data Hygiene:** Removed non-standard `license` key from `metadata.json` and shipped `src/events-data.json` in unminified, human-readable JSON.

### v1.1.0

- **Async I/O & E.G.O. Compliance:** Replace synchronous `GLib.file_get_contents` / `GLib.file_set_contents` with async `Gio.File` operations (`load_contents_async` / `replace_contents_bytes_async`) and switch theme/color-scheme detection to `St.Settings.get()` and `St.ThemeContext` (removing unbacked `Gio.Settings` lookups).
- **Lifecycle & Signals:** Clean up scrollbar adjustment signals, release transient `Clutter.GridLayout` and selected-button references, and ensure all resources are released cleanly on `disable()`.
- **Scrollbar Layout Fix:** Defer external `St.ScrollBar` visibility updates via `GLib.idle_add` with a `page_size > 0` guard to prevent mid-allocation stage-view and `NaN` width warnings.

### v1.0.0

- Initial release of Persian Calendar Card (`persian-calendar-card@mahyardyn`) for GNOME Shell 45–51 with two-way Gregorian/Jalali selection sync, offline-first Iranian holidays and occasions (`1404–1410` seed + manual `pnldev.com` refresh), and theme-native RTL styling.
