// Renders programs offline with the wasm engine.
// Usage: node scripts/render-wav.mjs OUT.wav SECONDS PROGRAM.txt [START_SECONDS:PROGRAM.txt ...]
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

export const RATE = 48000

export async function createEngine() {
  const bytes = await readFile(new URL('../web/bloodrave.wasm', import.meta.url))
  const { instance: { exports: e } } = await WebAssembly.instantiate(bytes, {})
  e.__wasm_call_ctors?.()
  const h = e.br_new(RATE)
  const alloc = n => e.blood_alloc(n, 16) >>> 0
  const left = alloc(512), right = alloc(512), events = alloc(4096), err = alloc(8)
  return {
    play: () => e.br_play(h),
    stop: () => e.br_stop(h),
    load(source, muted = 0) {
      const src = new TextEncoder().encode(source)
      const p = alloc(src.length || 1)
      new Uint8Array(e.memory.buffer, p, src.length).set(src)
      const code = e.br_load(h, muted, p, src.length, err, 2)
      e.blood_free(p, src.length || 1)
      const [line, column] = new Int32Array(e.memory.buffer, err, 2)
      return code === 0 ? { ok: true } : { ok: false, code, line, column }
    },
    render(outLeft, outRight, at) {
      const count = e.br_render(h, left, 128, right, 128, events, 1024)
      outLeft.set(new Float32Array(e.memory.buffer, left, 128), at)
      outRight.set(new Float32Array(e.memory.buffer, right, 128), at)
      return Array.from({ length: count }, (_, i) => [...new Float32Array(e.memory.buffer, events + i * 16, 4)])
    },
  }
}

/** `parts` is [{ at: seconds, source }], in order. Later parts start on the next bar. */
export async function renderProgram(parts, seconds) {
  const engine = await createEngine()
  const blocks = Math.ceil(seconds * RATE / 128)
  const left = new Float32Array(blocks * 128), right = new Float32Array(blocks * 128)
  const queue = [...parts], events = []
  for (let b = 0; b < blocks; b++) {
    while (queue.length && queue[0].at * RATE <= b * 128) {
      const result = engine.load(queue[0].source, queue.shift().muted)
      if (!result.ok) throw new Error(`error ${result.code} at ${result.line}:${result.column}`)
      if (b === 0) engine.play()
    }
    for (const [kind, offset, midi, velocity] of engine.render(left, right, b * 128)) events.push({ kind, frame: b * 128 + offset, midi, velocity })
  }
  return { left, right, events }
}

export function wav(left, right) {
  const out = Buffer.alloc(44 + left.length * 4)
  out.write('RIFF', 0); out.writeUInt32LE(out.length - 8, 4); out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22)
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34)
  out.write('data', 36); out.writeUInt32LE(left.length * 4, 40)
  for (let i = 0; i < left.length; i++) {
    out.writeInt16LE(Math.round(left[i] * 32767), 44 + i * 4)
    out.writeInt16LE(Math.round(right[i] * 32767), 46 + i * 4)
  }
  return out
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, seconds, first, ...rest] = process.argv.slice(2)
  const parts = [{ at: 0, source: await readFile(first, 'utf8') }]
  for (const part of rest) {
    const cut = part.indexOf(':')
    parts.push({ at: Number(part.slice(0, cut)), source: await readFile(part.slice(cut + 1), 'utf8') })
  }
  const { left, right } = await renderProgram(parts, Number(seconds))
  await writeFile(out, wav(left, right))
}
