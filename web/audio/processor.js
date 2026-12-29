// AudioWorklet that runs the Blood engine (wasm) on the audio thread.
// Protocol with client.js:
//   in:  {type:'load', id, bytes, muted} {type:'play'} {type:'stop'}
//   out: {type:'loaded', id, ok, line, column, message}   message: UTF-8 bytes
//        {type:'events', items:[{time, kind, midi, velocity}]}  time in seconds
//        {type:'levels', values: Float32Array(4)}              about every 4 blocks
//        {type:'fatal', message}                               once, then silence

const BLOCK = 128
const MAX_EVENTS = 256
const EVENT_FLOATS = 4
const ERROR_BYTES = 512
const LEVEL_EVERY_BLOCKS = 4
const KIND_BAR = 8

class BloodraveProcessor extends AudioWorkletProcessor {
  #exports = null
  #memory = null
  #handle = 0n
  #dead = false
  #blocks = 0

  #buffer = null
  #left = 0
  #right = 0
  #events = 0
  #levels = 0
  #source = 0
  #sourceCapacity = 0
  #loadErr = 0
  #errorText = 0

  #leftView = null
  #rightView = null
  #eventView = null
  #levelView = null
  #errView = null
  #levelOut = new Float32Array(4)

  constructor({ processorOptions: { module } }) {
    super()
    this.port.onmessage = (event) => this.#receive(event.data)
    try {
      const instance = new WebAssembly.Instance(module, {})
      this.#exports = instance.exports
      this.#exports.__wasm_call_ctors?.()
      this.#memory = this.#exports.memory
      this.#handle = this.#exports.br_new(Math.fround(sampleRate))
      if (this.#handle === 0n) throw new Error('the engine needs a 48 kHz audio context')
      this.#left = this.#alloc(BLOCK * 4)
      this.#right = this.#alloc(BLOCK * 4)
      this.#events = this.#alloc(MAX_EVENTS * EVENT_FLOATS * 4)
      this.#levels = this.#alloc(16)
      this.#loadErr = this.#alloc(8)
      this.#errorText = this.#alloc(ERROR_BYTES)
      this.#refreshViews()
    } catch (error) {
      this.#fail(error)
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0]
    if (!out) return true
    const frames = out[0].length
    // Keeps rendering after stop so that tails ring out instead of clicking.
    if (this.#dead) {
      this.#silence(out, 0, frames)
      return true
    }
    try {
      for (let offset = 0; offset < frames; offset += BLOCK) {
        this.#renderBlock(out, offset, Math.min(BLOCK, frames - offset))
      }
    } catch (error) {
      this.#silence(out, 0, frames)
      this.#fail(error)
    }
    return true
  }

  #renderBlock(out, offset, count) {
    this.#refreshViews()
    const e = this.#exports
    const h = this.#handle
    const total = e.br_render(h, this.#left, count, this.#right, count, this.#events, MAX_EVENTS * EVENT_FLOATS)
    this.#refreshViews()

    const left = this.#leftView
    const right = this.#rightView
    const leftOut = out[0]
    const rightOut = out[1] ?? out[0]
    for (let i = 0; i < count; i++) {
      leftOut[offset + i] = left[i]
      rightOut[offset + i] = right[i]
    }

    if (total > 0) this.#postEvents(total, offset)

    this.#blocks++
    if (this.#blocks % LEVEL_EVERY_BLOCKS === 0) {
      e.br_levels(h, this.#levels, 4)
      this.#refreshViews()
      this.#levelOut.set(this.#levelView)
      this.port.postMessage({ type: 'levels', values: this.#levelOut })
    }
  }

  #postEvents(total, blockOffset) {
    const base = blockOffset / sampleRate
    const now = currentTime
    const items = new Array(total)
    for (let i = 0; i < total; i++) {
      const at = i * EVENT_FLOATS
      const frame = Math.round(this.#eventView[at + 1])
      items[i] = {
        time: now + base + frame / sampleRate,
        kind: this.#eventView[at],
        midi: this.#eventView[at + 2],
        velocity: this.#eventView[at + 3],
      }
    }
    this.port.postMessage({ type: 'events', items })
  }

  #receive(message) {
    if (this.#dead) return
    try {
      switch (message.type) {
        case 'load':
          this.#load(message.id, message.bytes, message.muted ?? 0)
          break
        case 'play':
          this.#exports.br_play(this.#handle)
          break
        case 'stop':
          this.#exports.br_stop(this.#handle)
          break
      }
    } catch (error) {
      this.#fail(error)
    }
  }

  #load(id, bytes, muted) {
    const length = bytes.length
    if (length > this.#sourceCapacity) {
      if (this.#source) this.#exports.blood_free(this.#source, this.#sourceCapacity)
      this.#source = 0
      this.#sourceCapacity = 0
      this.#source = this.#alloc(length)
      this.#sourceCapacity = length
    }
    this.#refreshViews()
    new Uint8Array(this.#memory.buffer, this.#source, length).set(bytes)

    const code = this.#exports.br_load(this.#handle, muted, this.#source, length, this.#loadErr, 2)
    this.#refreshViews()
    if (code === 0) {
      this.port.postMessage({ type: 'loaded', id, ok: true })
      return
    }

    const line = this.#errView[0]
    const column = this.#errView[1]
    const written = this.#exports.br_error(code, this.#errorText, ERROR_BYTES) >>> 0
    this.#refreshViews()
    const message = new Uint8Array(this.#memory.buffer, this.#errorText, Math.min(written, ERROR_BYTES)).slice()
    this.port.postMessage({ type: 'loaded', id, ok: false, line, column, message }, [message.buffer])
  }

  #alloc(bytes) {
    const pointer = this.#exports.blood_alloc(bytes, 16) >>> 0
    if (pointer === 0) throw new Error('out of memory in the audio engine')
    return pointer
  }

  // Typed-array views die when wasm memory grows, so they are rebuilt on change.
  #refreshViews() {
    const buffer = this.#memory.buffer
    if (buffer === this.#buffer) return
    this.#buffer = buffer
    this.#leftView = new Float32Array(buffer, this.#left, BLOCK)
    this.#rightView = new Float32Array(buffer, this.#right, BLOCK)
    this.#eventView = new Float32Array(buffer, this.#events, MAX_EVENTS * EVENT_FLOATS)
    this.#levelView = new Float32Array(buffer, this.#levels, 4)
    this.#errView = new Int32Array(buffer, this.#loadErr, 2)
  }

  #silence(out, offset, count) {
    for (const channel of out) channel.fill(0, offset, offset + count)
  }

  #fail(error) {
    if (this.#dead) return
    this.#dead = true
    this.port.postMessage({ type: 'fatal', message: String(error?.message ?? error) })
  }
}

registerProcessor('bloodrave', BloodraveProcessor)
