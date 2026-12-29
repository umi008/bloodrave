#!/usr/bin/env bash
# Render the picture inside WSL Debian into video/out/picture.mp4.
# Resumable: finished frames are kept in $WORK/frames and skipped on the next run.
# Needs a Bloodshot v0.1.0 checkout already set up (see video/README.md).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
export WORK="${WORK:-/root/bloodshot-work}"
export REPO="$WORK/repo"
export FRAMES="$WORK/frames"
export CHUNK="${CHUNK:-50}"
export TOTAL=600
WORKERS="${WORKERS:-1}"          # more share one GPU without gain, and four lost the device
DZN="${DZN:-/root/gpu/dzn}"      # Mesa's Vulkan-on-D3D12 driver; absent means CPU

export WGPU_ALLOW_UNDERLYING_NONCOMPLIANT_ADAPTER=1
export FONTCONFIG_FILE="$REPO/scripts/fonts-linux.conf"
if [[ -d "$DZN" ]]; then
  export VK_ICD_FILENAMES="$DZN/share/vulkan/icd.d/dzn_icd.x86_64.json"
  export LD_LIBRARY_PATH="$DZN/lib64:/usr/lib/wsl/lib"
fi
cp "$HERE/bloodrave.blood" "$REPO/src/examples/flagship/bloodrave.blood"
(cd "$REPO" && ./scripts/bloodshot build bloodrave </dev/null >"$WORK/build.log" 2>&1) ||
  { cat "$WORK/build.log" >&2; exit 1; }

# A changed film invalidates every frame.
stamp="$(sha256sum "$HERE/bloodrave.blood" | cut -d' ' -f1)"
if [[ "$(cat "$FRAMES/.stamp" 2>/dev/null || true)" != "$stamp" ]]; then
  rm -rf "$FRAMES"
fi
mkdir -p "$FRAMES"
echo "$stamp" >"$FRAMES/.stamp"

render_chunk() {
  local first=$1 last=$(($1 + CHUNK)) scratch="$WORK/chunk-$1" want f try start
  ((last <= TOTAL)) || last=$TOTAL
  start=$(date +%s)
  for try in 1 2 3; do
    want=""
    for ((f = first; f < last; f++)); do
      [[ -s "$FRAMES/f$f.png" ]] || want="$want${want:+,}f$f"
    done
    [[ -n "$want" ]] || return 0
    # Render into a scratch folder so an interrupted chunk leaves no partial frame.
    rm -rf "$scratch"
    if (cd "$REPO" && nice ./target/bloodrave --size 1920x1080 --scale 2 \
      --set first="$first" --set last="$last" --stills "$scratch" --at "$want" \
      </dev/null >"$scratch.log" 2>&1); then
      mv "$scratch"/f*.png "$FRAMES/"
      rm -rf "$scratch"
      echo "frames $first-$((last - 1)): $(($(date +%s) - start)) s"
      return 0
    fi
    echo "frames $first-$((last - 1)): attempt $try failed: $(tail -1 "$scratch.log")" >&2
  done
  return 1
}
export -f render_chunk
seq 0 "$CHUNK" $((TOTAL - 1)) | xargs -P "$WORKERS" -I{} bash -c 'set -euo pipefail; render_chunk {}'

# ffmpeg stops quietly at the first gap, so a missing frame would shorten the film.
missing=0
for ((f = 0; f < TOTAL; f++)); do
  [[ -s "$FRAMES/f$f.png" ]] || missing=$((missing + 1))
done
((missing == 0)) || { echo "$missing of $TOTAL frames are missing: run this again" >&2; exit 1; }

mkdir -p "$HERE/out"
ffmpeg -nostdin -y -v error -framerate 30 -i "$FRAMES/f%d.png" -frames:v "$TOTAL" \
  -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -movflags +faststart "$HERE/out/picture.mp4"
echo "wrote $HERE/out/picture.mp4"
