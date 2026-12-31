#!/usr/bin/env bash
set -euo pipefail

# Captures AGmail dashboard screenshots on Xvfb :99 (no GPU/headless browser needed).
# Usage: bash tools/ui-snap.sh [base_url] [out_dir]
# Example: bash tools/ui-snap.sh http://127.0.0.1:8505 /tmp/shooter/ui

BASE_URL="${1:-http://127.0.0.1:8505}"
OUT_DIR="${2:-/tmp/shooter/ui}"
DISPLAY_NUM="${DISPLAY_NUM:-99}"
SCREEN="1400x900x24"
FF_BIN="${FF_BIN:-/nix/store/q4xlzpaa1m824n92lp2wjjx4nihnajm0-firefox-153.0.3/bin/firefox}"
XWD_BIN="${XWD_BIN:-/nix/store/zxi7cfy6dl1pjzi4wljkjzf0xqvj8nb3-xwd-1.0.10/bin/xwd}"
XWDTOPNM_BIN="${XWDTOPNM_BIN:-/nix/store/6x9ypxmh59hakvldvjyid23wlzd10qgm-netpbm-11.15.3-bin/bin/xwdtopnm}"
PNMTOPNG_BIN="${PNMTOPNG_BIN:-/nix/store/6x9ypxmh59hakvldvjyid23wlzd10qgm-netpbm-11.15.3-bin/bin/pnmtopng}"

mkdir -p "$OUT_DIR"

if ! pgrep -af "Xvfb :$DISPLAY_NUM" >/dev/null 2>&1; then
  Xvfb ":$DISPLAY_NUM" -screen 0 "$SCREEN" >/tmp/shooter/xvfb.log 2>&1 &
  sleep 1
fi

snap() {
  local name="$1" url="$2" width="$3" height="$4" wait_s="${5:-12}"
  local profile="/tmp/shooter/ffprof-snap-$name"
  local unit="ff-snap-$name"
  systemctl --user stop "$unit" >/dev/null 2>&1 || true
  rm -rf "$profile"
  systemd-run --user --collect --unit="$unit" \
    env DISPLAY=":$DISPLAY_NUM" \
    "$FF_BIN" --new-instance --profile "$profile" --width="$width" --height="$height" "$url" >/dev/null 2>&1
  sleep "$wait_s"
  "$XWD_BIN" -root -display ":$DISPLAY_NUM" -out "$OUT_DIR/$name.xwd"
  "$XWDTOPNM_BIN" < "$OUT_DIR/$name.xwd" | "$PNMTOPNG_BIN" > "$OUT_DIR/$name.png"
  rm -f "$OUT_DIR/$name.xwd"
  systemctl --user stop "$unit" >/dev/null 2>&1 || true
  echo "saved $OUT_DIR/$name.png"
}

snap "desktop-inbox" "$BASE_URL" 1400 900 15
snap "mobile-inbox" "$BASE_URL" 390 844 15

echo "done"
