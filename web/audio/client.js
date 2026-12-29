// Main-thread side of the engine: owns the AudioContext, the worklet and the
// timing of note and bar notifications so they line up with what is heard.

const SAMPLE_RATE = 48000
const PROCESSOR_NAME = 'bloodrave'
const PROCESSOR_URL = new URL('./processor.js', import.meta.url)
const WASM_URL = new URL('../bloodrave.wasm', import.meta.url)
const KIND_BAR = 8
// Note notifications only move visuals. The busiest example makes about 22 a
// second; this allows 128, counted in quarter seconds of audio time.
const NOTE_WINDOW = 0.25
const NOTES_PER_WINDOW = 32

const encoder = new TextEncoder()
const decoder = new TextDecoder()

class AudioEvent extends Event {
  constructor(type, detail) {
    super(type)
    this.detail = detail
  }
}

export class AudioClient extends EventTarget {
  #env
  #context = null
  #node = null
  #boot = null
  #playing = false
  #fatal = null
  #sequence = 0
  #pending = new Map()
  #timers = new Set()
  #capture = null
  #window = null
  #notes = 0

  constructor(env = {}) {
    super()
    this.#env = {
      AudioContext: env.AudioContext ?? globalThis.AudioContext,
      AudioWorkletNode: env.AudioWorkletNode ?? globalThis.AudioWorkletNode,
      fetch: env.fetch ?? ((url) => globalThis.fetch(url)),
      compile: env.compile ?? ((bytes) => WebAssembly.compile(bytes)),
      setTimeout: env.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms)),
      clearTimeout: env.clearTimeout ?? ((id) => globalThis.clearTimeout(id)),
    }
  }

  get playing() {
    return this.#playing
  }

  async start() {
    if (this.#fatal) throw this.#fatal
    if (this.#node) return
    this.#boot ??= this.#startEngine().catch((error) => {
      this.#boot = null
      throw error
    })
    await this.#boot
  }

  /** muted: bit i silences the i-th loop in source order. */
  async load(source, muted = 0) {
    if (this.#fatal) throw this.#fatal
    await this.start()
    if (this.#fatal) throw this.#fatal

    const id = ++this.#sequence
    const bytes = encoder.encode(String(source))
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject })
      this.#node.port.postMessage({ type: 'load', id, bytes, muted }, [bytes.buffer])
    })
  }

  /** A MediaStream of what is played, for recording. Null before start. */
  captureStream() {
    if (!this.#node) return null
    if (!this.#capture) {
      this.#capture = this.#context.createMediaStreamDestination()
      this.#node.connect(this.#capture)
    }
    return this.#capture.stream
  }

  play() {
    if (this.#fatal) return
    this.#playing = true
    this.#node?.port.postMessage({ type: 'play' })
  }

  stop() {
    this.#playing = false
    this.#clearTimers()
    this.#node?.port.postMessage({ type: 'stop' })
  }

  async #startEngine() {
    const { AudioContext, AudioWorkletNode, fetch, compile } = this.#env
    const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' })
    await context.audioWorklet.addModule(PROCESSOR_URL.href)

    const response = await fetch(WASM_URL.href)
    if (!response.ok) throw new Error(`cannot load the engine: HTTP ${response.status}`)
    const module = await compile(await response.arrayBuffer())

    const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { module },
    })
    node.port.onmessage = (event) => this.#receive(event.data)
    node.connect(context.destination)
    if (context.state !== 'running') context.resume().catch(() => {})

    this.#context = context
    this.#node = node
    if (this.#playing) node.port.postMessage({ type: 'play' })
  }

  #receive(message) {
    switch (message.type) {
      case 'loaded':
        this.#settle(message)
        break
      case 'events':
        // Events already in flight when stop() ran are no longer wanted.
        if (this.#playing) for (const item of message.items) this.#schedule(item)
        break
      case 'levels':
        this.dispatchEvent(new AudioEvent('levels', message.values))
        break
      case 'fatal':
        this.#die(new Error(message.message))
        break
    }
  }

  #settle(message) {
    const pending = this.#pending.get(message.id)
    if (!pending) return
    this.#pending.delete(message.id)
    if (message.ok) {
      pending.resolve({ ok: true })
    } else {
      pending.resolve({
        ok: false,
        line: message.line,
        column: message.column,
        message: decoder.decode(message.message),
      })
    }
  }

  // The worklet reports the frame time; the sound reaches the speakers
  // outputLatency later, so the notification waits for that moment.
  #schedule(item) {
    if (item.kind !== KIND_BAR) {
      const window = Math.floor(item.time / NOTE_WINDOW)
      if (window !== this.#window) {
        this.#window = window
        this.#notes = 0
      }
      if (++this.#notes > NOTES_PER_WINDOW) return
    }
    const context = this.#context
    const delayMs = Math.max(0, (item.time - context.currentTime + (context.outputLatency ?? 0)) * 1000)
    const timer = this.#env.setTimeout(() => {
      this.#timers.delete(timer)
      if (item.kind === KIND_BAR) {
        this.dispatchEvent(new AudioEvent('bar', { applied: item.velocity === 1 }))
      } else {
        this.dispatchEvent(new AudioEvent('note', { kind: item.kind, midi: item.midi, velocity: item.velocity }))
      }
    }, delayMs)
    this.#timers.add(timer)
  }

  #clearTimers() {
    for (const timer of this.#timers) this.#env.clearTimeout(timer)
    this.#timers.clear()
    this.#window = null
  }

  #die(error) {
    if (this.#fatal) return
    this.#fatal = error
    this.#playing = false
    this.#clearTimers()
    for (const pending of this.#pending.values()) pending.reject(error)
    this.#pending.clear()
    this.dispatchEvent(new AudioEvent('fatal', { message: error.message }))
  }
}
