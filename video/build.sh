#!/usr/bin/env sh
# Mux the rendered picture with the soundtrack made in BLOODRAVE.
# Usage: sh video/build.sh   (needs video/out/picture.mp4 and video/music.wav)
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
picture="$here/out/picture.mp4"
music="$here/music.wav"
out="$here/out/bloodrave.mp4"
[ -f "$picture" ] || { echo "missing $picture: run video/render.sh first" >&2; exit 1; }
[ -f "$music" ] || { echo "missing $music" >&2; exit 1; }
cd "$here"
ffmpeg -y -v error -i out/picture.mp4 -i music.wav -map 0:v:0 -map 1:a:0 \
  -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p \
  -c:a aac -b:a 256k -ar 48000 -t 20 -movflags +faststart out/bloodrave.mp4
echo "wrote $out"
