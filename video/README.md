# Promo video

A 20 s, 1920x1080, 30 fps film made with [Bloodshot](https://github.com/anomalyco/bloodshot) (MIT).
The soundtrack is made in BLOODRAVE and muxed afterwards. [Watch it](../docs/promo.mp4).

| File | Purpose |
|---|---|
| `bloodrave.blood` | The film |
| `render.sh` | Renders `out/picture.mp4` inside WSL Debian; resumable |
| `build.sh` | Muxes `out/picture.mp4` and `music.wav` into `out/bloodrave.mp4` |
| `cut/` | The [social cut](#social-cut), rendered with the app's own liquid |
| `bloodshot-wsl-gpu.patch` | Lets Bloodshot use the GPU under WSL2 |
| `bloodshot-ffmpeg7.patch` | Lets Bloodshot v0.1.0 build against FFmpeg 7.1 (Debian 13) |

## Setup (WSL Debian, as root)

Bloodshot pins Blood 0.0.23 inside its own checkout, so the app toolchain (0.0.26) is untouched.

1. Install `glslc rsync ffmpeg`, the FFmpeg, Vulkan, Wayland, XCB, xkbcommon, Fontconfig,
   HarfBuzz, FreeType, FriBidi, ICU, GLU, cairo, libpng, libexif and zlib development packages,
   and `fonts-noto-core fonts-dejavu fonts-liberation`.
2. Extract [wgpu-native v29.0.1.1](https://github.com/gfx-rs/wgpu-native/releases/tag/v29.0.1.1),
   copy `include/webgpu/*.h` to `/usr/local/include/webgpu/` and `lib/libwgpu_native.*` to
   `/usr/local/lib/`, then run `ldconfig`.
3. Check out and set up Bloodshot:

```sh
git clone https://github.com/anomalyco/bloodshot /root/bloodshot-work/repo
cd /root/bloodshot-work/repo
git checkout v0.1.0
git apply /path/to/bloodrave/video/bloodshot-ffmpeg7.patch
./scripts/bloodshot setup
```

## GPU (optional)

Without this step the film is path traced on the CPU, which is far slower. Debian's Mesa has no
Vulkan driver for the GPU under WSL2, so build Mesa's Vulkan-on-D3D12 driver, `dzn`:

1. Configure Mesa 25.0.7 with `-Dvulkan-drivers=microsoft-experimental -Dgallium-drivers=
   -Dplatforms= -Dllvm=disabled -Dopengl=false -Dbuildtype=release -Dprefix=/root/gpu/dzn`
   and install it. `render.sh` uses it when that folder exists; set `DZN` for another path.
2. Apply `bloodshot-wsl-gpu.patch` to the Bloodshot checkout.
3. Make the same `WGPUInstanceExtras` change around `wgpuCreateInstance` in
   `pkg/ui/linux/wgpu_linux.c`. Setup generates that file and git ignores it, so the patch
   cannot carry it.

## Render

```sh
bash video/render.sh   # in WSL; WORKERS=1 and CHUNK=50 by default
sh video/build.sh      # anywhere with ffmpeg
```

If the render process uses many CPU cores, it has lost the GPU and fallen back to software.
Kill it: `render.sh` tries the chunk again.

`node scripts/promo-music.mjs video/music.wav` makes the soundtrack again.

## How the liquid works

Airborne blood is a set of closed-form particle paths, so any frame can be rendered on its own.
Each frame sums the particles into a density grid and meshes the surface where they merge.
The pool is a damped wave simulation stepped from the start of the film. Bloodshot's Linux
tracer deforms only very small meshes, so every frame's surfaces are baked as static meshes.

## Social cut

A 23 s, 1920x1080, 60 fps edit at 150 BPM. Chrome steps the app's liquid one frame at a time, so
the render is exact however long a frame takes. Words are distance fields shaded as the same
liquid. It needs Chrome and ffmpeg with `h264_nvenc`, and takes about a minute on an RTX 4060 Ti.

```sh
mkdir -p video/out/cut/film
node video/cut/music.mjs video/out/cut/music.wav video/out/cut/events.json
pnpm dev                       # in another terminal, for the next line
node video/cut/capture.mjs     # records the real app playing
ffmpeg -i video/out/bloodrave.mp4 -q:v 2 video/out/cut/film/%04d.jpg
node video/cut/render.mjs video/out/cut/post.mp4
```

`--from BEAT --to BEAT` renders a part, and `render.mjs sheet.png --stills 0,1.2 --columns 4`
renders single beats. The edit is the `shots` list in `cut/shots.js`. Keep cuts between bright
and dark shots apart: flashes must stay at three per second or fewer.
