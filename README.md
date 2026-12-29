# BLOODRAVE

A live-coding music instrument in the browser. Type a few loops, hear them, and edit while they play. Thick chrome-red blood moves with every sound.

The audio engine is written in [Blood](https://blood-lang.org), compiled to WebAssembly, and runs inside an AudioWorklet.

![BLOODRAVE playing: a drop lands and throws up a crown of red liquid beside the code](docs/screenshot.png)

[Watch the 20-second film](docs/promo.mp4), with music made in BLOODRAVE.

## Try it

You need Node 22 or newer and a browser with WebGL2 and AudioWorklet. The compiled engine is in the repository, so there is nothing to build.

```sh
git clone https://github.com/umi008/bloodrave
cd bloodrave
node scripts/serve.mjs
```

Open the address it prints and press **Ctrl+Enter**. Checked in Chrome on Windows; other browsers are untested.

## The language

```
tempo 128            # beats per minute, 40 to 240

loop drums           # each loop repeats on its own
  sample kick
  sleep 0.5          # beats
  sample hat 0.6     # optional volume, 0 to 1.5
  sleep 0.5

loop bass
  synth bass
  play c2
  sleep 1

loop melody
  synth pluck
  play eb4 c5        # several notes make a chord
  sleep 2
```

| Word | Values |
|---|---|
| `sample` | `kick` `snare` `clap` `hat` `open` `rim` |
| `beat` | a sample and a pattern, like `beat kick x...x.o.`: `x` hits, `o` hits softly, `.` waits. Steps last 1/4 beat unless you add a length, like `1/2` |
| `synth` | `bass` `lead` `pluck` |
| `play` | notes from `c0` to `b7`, with `#` or `b` |
| `sleep` | beats; every loop needs a `sleep` or a `beat` |

Edits land on the next bar, and four dots count towards it. If a line has a mistake, the page points to it and the last good version keeps playing.

The page opens with 14 programs to start from: seven originals and seven public-domain classics, such as Korobeiniki, Für Elise and the Toccata in D minor.

**Share** puts the whole program in the link. No server stores it. If you edit a shared program, your own is kept and **Restore my draft** brings it back.

**Record** starts a clip and **Save clip** downloads it: up to 60 seconds of blood, code and sound as an MP4 (1280×720, H.264 and AAC), ready to attach to a post. Browsers that cannot write MP4 save WebM.

Click a loop's name under the editor to mute it. Mutes are not part of the link.

| Sound | What the blood does |
|---|---|
| Kick | A drop lands and throws up a crown |
| Snare, clap, rim | A sideways splash |
| Hats | Fine droplets |
| Bass | The surface swells and ripples |
| Lead, pluck | Threads stretch and snap |
| Pointer and typing | It ripples, and a press splashes |
| Silence | It sets and goes still |

## Development

```sh
pnpm install
pnpm test            # page, share links and the compiled engine
```

To change the engine you need Blood **0.0.26**, Clang 16 or newer and `wasm-ld`, on Linux, macOS or WSL. Blood is pre-alpha, so use that exact version.

```sh
sh scripts/test.sh   # engine tests
sh scripts/build.sh  # writes web/bloodrave.wasm
```

| Path | Contents |
|---|---|
| `engine/` | Parser, scheduler and voices, in Blood |
| `web/audio/` | AudioWorklet and its client |
| `web/visuals/` | WebGL2 liquid and logo |
| `web/` | Editor page |
| `video/` | Source of the [promo film](video/README.md) |

Render a program to a WAV file without a browser:

```sh
node scripts/render-wav.mjs out.wav 20 program.txt
```

## Credits

Made by [umi008](https://github.com/umi008), [@umillann](https://x.com/umillann) on X.

Released under the [MIT License](LICENSE). Third-party code and fonts are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
