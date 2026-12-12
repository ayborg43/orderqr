#!/bin/sh
# Regenerate the social cards and app icons from their sources.
#
#   scripts/build-og.sh            # write public/og/*.png and public/icons/*.png
#   scripts/build-og.sh --check    # dry run: report what is missing, change nothing
#
# Needs chromium (or google-chrome / chromium-browser); CHROME=... overrides the lookup.
# Sources of truth — do not hand-edit the PNGs, they are build output:
#   assets/og/chopdesk-default.html, assets/og/chopdesk-signup.html -> public/og/*.png   (1200x630)
#   public/favicon.svg                                             -> public/icons/icon-192.png, icon-512.png
#   assets/brand/icon-maskable.svg                                 -> public/icons/icon-512-maskable.png
set -eu
cd "$(dirname "$0")/.."
ROOT=$(pwd)

CHROME=${CHROME:-}
if [ -z "$CHROME" ]; then
  for c in chromium chromium-browser google-chrome google-chrome-stable; do
    if command -v "$c" >/dev/null 2>&1; then CHROME=$(command -v "$c"); break; fi
  done
fi
[ -n "$CHROME" ] || { echo "no chromium on PATH (set CHROME=/path/to/chrome)" >&2; exit 1; }

CHECK=0
[ "${1:-}" = "--check" ] && CHECK=1
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
fail=0

width() { file -b "$1" | sed -n 's/.*PNG image data, \([0-9]*\) x \([0-9]*\).*/\1/p'; }

shot() { # $1=url $2=width $3=height $4=out
  if [ "$CHECK" = 1 ]; then
    if [ -f "$4" ]; then echo "ok      $4"; else echo "MISSING $4"; fail=1; fi
    return 0
  fi
  mkdir -p "$(dirname "$4")"
  "$CHROME" --headless --no-sandbox --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$2,$3" --virtual-time-budget=5000 --screenshot="$4" "$1" >/dev/null 2>&1
  got=$(width "$4" 2>/dev/null || true)
  if [ "$got" = "$2" ]; then echo "ok      $4 (${got}x$3)"; else echo "BAD     $4 (width '${got:-none}', wanted $2)"; fail=1; fi
}

# The HTML sources are laid out at their final size, so the window is the capture.
shot "file://$ROOT/assets/og/chopdesk-default.html" 1200 630 "$ROOT/public/og/chopdesk-default.png"
shot "file://$ROOT/assets/og/chopdesk-signup.html"  1200 630 "$ROOT/public/og/chopdesk-signup.png"

# Icons: the SVG scaled into an exact box on a page, so it is rasterised at the size we need.
icon() { # $1=svg $2=size $3=out
  printf '<html><body style="margin:0;background:#0e3727"><img src="file://%s" width="%s" height="%s" style="display:block"></body></html>' \
    "$1" "$2" "$2" > "$TMP/icon.html"
  shot "file://$TMP/icon.html" "$2" "$2" "$3"
}
icon "$ROOT/public/favicon.svg"            192 "$ROOT/public/icons/icon-192.png"
icon "$ROOT/public/favicon.svg"            512 "$ROOT/public/icons/icon-512.png"
icon "$ROOT/assets/brand/icon-maskable.svg" 512 "$ROOT/public/icons/icon-512-maskable.png"

[ "$fail" = 0 ] || { echo "one or more outputs failed" >&2; exit 1; }
echo "all outputs ok"
