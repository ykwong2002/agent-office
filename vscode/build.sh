#!/bin/sh
# Copies the shared panel into the extension and packs a .vsix.
set -e
cd "$(dirname "$0")"
cp ../panel/index.html media/index.html
cp ../preview.png media/preview.png
npx --yes @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license -o agent-office.vsix
