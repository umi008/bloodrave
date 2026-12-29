# Promo video

A 20 s, 1920x1080, 30 fps film made with [Bloodshot](https://github.com/anomalyco/bloodshot) (MIT).
The soundtrack is made in BLOODRAVE and muxed afterwards. [Watch it](../docs/promo.mp4).

| File | Purpose |
|---|---|
| `bloodrave.blood` | The film |
| `render.sh` | Renders `out/picture.mp4` inside WSL Debian; resumable |
| `build.sh` | Muxes `out/picture.mp4` and `music.wav` into `out/bloodrave.mp4` |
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
