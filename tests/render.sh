#!/bin/sh
# Renders every demo scene in headless Chrome and fails on any script error.
# Pictures go to tests/out/ (not committed) so a person can look at them.
set -e
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -x "$CHROME" ] || CHROME="$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)"
[ -n "$CHROME" ] || { echo "No Chrome found. Set CHROME=/path/to/chrome"; exit 2; }
mkdir -p tests/out
fail=0
for scene in still still-all still-needs still-flags still-team3 still-all-many14 still-many30 still-all-many14-cols3 still-many30-cols4; do
  log="$("$CHROME" --headless=new --disable-gpu --hide-scrollbars --window-size=500,1400 \
    --virtual-time-budget=3000 --enable-logging=stderr \
    --screenshot="tests/out/$scene.png" "file://$PWD/panel/index.html#$scene" 2>&1 || true)"
  if echo "$log" | grep -E "Uncaught|SyntaxError|ReferenceError|TypeError" >/dev/null; then
    echo "FAIL $scene"; echo "$log" | grep -E "Uncaught|SyntaxError|ReferenceError|TypeError" | head -5; fail=1
  elif [ ! -s "tests/out/$scene.png" ]; then
    echo "FAIL $scene (no picture)"; fail=1
  else
    echo "ok   $scene"
  fi
done
exit $fail
