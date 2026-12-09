
<div align="center">

# Persian Calendar Card

**A Jalali (Shamsi) calendar card beside the Gregorian calendar in the GNOME Shell clock popup, with Iranian holidays and offline-first occasions.**

[![GNOME Shell 45-51](https://badgen.net/badge/GNOME%20Shell/45%E2%80%9351/blue)](metadata.json)
[![Version 1.0.0](https://badgen.net/badge/Version/1.0.0/purple)](metadata.json)
[![Runtime GJS ESM](https://badgen.net/badge/Runtime/GJS%20ESM/orange)](extension.js)
[![Offline Seed 1404-1410](https://badgen.net/badge/Offline%20Seed/1404%E2%80%931410/cyan)](events-data.json)
[![Display X11 & Wayland](https://badgen.net/badge/Display/X11%20%7C%20Wayland/grey)](README.md)
[![License: MIT](https://badgen.net/badge/License/MIT/green)](LICENSE)

<img width="100%" alt="Gnome Persian Calendar Card" src="https://github.com/user-attachments/assets/18bedc88-b1cb-4887-8cf4-dd92d5b17e72" />

</div>

---

## Features

- **Side-by-Side RTL Card:** Displays a Saturday-to-Friday Jalali calendar next to the Gregorian column using `jalaali.js` (Borkowski algorithm).
- **Theme-Native Styling:** Reuses GNOME Shell's `datemenu-calendar-column`, `calendar-*`, `pager-button`, `events-button`, and `datemenu-today-button` classes, adapting holiday red (`#c01c24` / `#f66151`) to light and dark surfaces.
- **Two-Way Sync & Navigation:** Syncs day selection with the Gregorian calendar, jumps to today on header click, switches months on mouse scroll, and keeps occasions cleanly scrollable inside a compact card.
- **Offline-First Occasions:** Ships bundled `1404–1410` data in [`events-data.json`](events-data.json) with no automatic background requests, plus a manual refresh button in the occasions card that validates and caches the viewed month from `pnldev.com` into `~/.cache/persian-calendar-card/`.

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

### Option 1: From Release Bundle (Recommended)

1. Download `persian-calendar-card@mahyardyn.shell-extension.zip` from [GitHub Releases](https://github.com/mahyardyn/gnome-persian-calendar-card/releases).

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

### Option 2: Build from Source

Requires `gnome-extensions` CLI and `python3`:

```bash
git clone https://github.com/mahyardyn/gnome-persian-calendar-card.git
cd gnome-persian-calendar-card
./build.sh
gnome-extensions install -f dist/persian-calendar-card@mahyardyn.shell-extension.zip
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
```

## License

[MIT](LICENSE) © 2026 Mahyar (mahyardyn)
