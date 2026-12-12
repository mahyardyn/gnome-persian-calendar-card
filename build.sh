#!/usr/bin/env bash
# Build and install script for Persian Calendar Card (persian-calendar-card@mahyardyn).
set -euo pipefail
cd "$(dirname "$0")"

UUID="persian-calendar-card@mahyardyn"
OUT_DIR="dist"
ZIP_PATH="${OUT_DIR}/${UUID}.shell-extension.zip"

require_cmd() {
    command -v "$1" >/dev/null || {
        echo "$1 not found" >&2
        exit 1
    }
}

cmd_pack() {
    require_cmd gnome-extensions
    require_cmd python3

    mkdir -p "${OUT_DIR}"
    rm -f "${ZIP_PATH}" "${UUID}.shell-extension.zip"

    gnome-extensions pack --force \
        --extra-source=src \
        --extra-source=LICENSE \
        --out-dir="${OUT_DIR}" \
        >/dev/null

    python3 - <<'PY'
import zipfile

zip_path = 'dist/persian-calendar-card@mahyardyn.shell-extension.zip'
names = sorted(n for n in zipfile.ZipFile(zip_path).namelist() if not n.endswith('/'))
expected = sorted([
    'metadata.json',
    'extension.js',
    'src/calendarCard.js',
    'src/eventsStore.js',
    'src/jalaali.js',
    'src/events-data.json',
    'LICENSE',
])
assert names == expected, f'unexpected bundle contents: {names}'
print('OK:', zip_path, '->', ', '.join(names))
PY
}

cmd_install() {
    cmd_pack
    gnome-extensions install --force "${ZIP_PATH}"
    echo "OK: installed ${ZIP_PATH}"
}

case "${1:-pack}" in
    pack)    cmd_pack ;;
    install) cmd_install ;;
    *)
        echo "Usage: $0 [pack|install]" >&2
        exit 2
        ;;
esac
