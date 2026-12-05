#!/usr/bin/env bash
# Build the extension bundle: dist/persian-calendar-card@mahyardyn.shell-extension.zip
set -euo pipefail
cd "$(dirname "$0")"

command -v gnome-extensions >/dev/null || {
    echo "gnome-extensions not found (install gnome-shell package)" >&2
    exit 1
}

OUT_DIR="dist"
ZIP_PATH="${OUT_DIR}/persian-calendar-card@mahyardyn.shell-extension.zip"

mkdir -p "${OUT_DIR}"
rm -f "${ZIP_PATH}" "persian-calendar-card@mahyardyn.shell-extension.zip"

gnome-extensions pack --force \
    --extra-source=jalaali.js \
    --extra-source=events-data.json \
    --extra-source=LICENSE \
    --out-dir="${OUT_DIR}" \
    >/dev/null

python3 - <<'PY'
import zipfile
zip_path = 'dist/persian-calendar-card@mahyardyn.shell-extension.zip'
names = sorted(zipfile.ZipFile(zip_path).namelist())
expected = sorted(['metadata.json', 'extension.js', 'jalaali.js', 'events-data.json', 'LICENSE'])
assert names == expected, f'unexpected bundle contents: {names}'
print('OK:', zip_path, '->', ', '.join(names))
PY
