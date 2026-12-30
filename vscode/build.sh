#!/bin/sh
# Copies the shared panel into the extension and packs a .vsix.
set -e
cd "$(dirname "$0")"
# the webview needs one self-contained page, so the logic file is inlined
node -e "
const fs = require('fs')
const tag = '<script src=\"logic.js\"></script>'
const page = fs.readFileSync('../panel/index.html', 'utf8')
if (!page.includes(tag)) throw new Error('logic.js tag not found in panel/index.html')
fs.writeFileSync('media/index.html', page.replace(tag, () => '<script>\n' + fs.readFileSync('../panel/logic.js', 'utf8') + '</script>'))
"
cp ../preview.png media/preview.png
npx --yes @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license -o agent-office.vsix
