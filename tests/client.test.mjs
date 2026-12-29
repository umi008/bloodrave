import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AudioClient } from '../web/audio/client.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

class FakePort {
  messages = []
  onmessage = null
  postMessage(data) {
    this.messages.push(data)
  }
  deliver(data) {
    this.onmessage({ data })
  }
  last(type) {
    return this.messages.filter((m) => m.type === type).at(-1)
  }
}

class FakeContext {
  static instances = []
  currentTime = 0
  outputLatency = 0.01
  state = 'suspended'
  destination = {}
  modules = []
  audioWorklet = {
    addModule: async (url) => {
      this.modules.push(url)
    },
  }
  constructor(options) {
    this.options = options
    FakeContext.instances.push(this)
  }
  resume() {
    this.state = 'running'
    return Promise.resolve()
  }
}

class FakeWorkletNode {
  static instances = []
  port = new FakePort()
  constructor(context, name, options) {
    this.context = context
    this.name = name
    this.options = options
    this.connected = null
    FakeWorkletNode.instances.push(this)
  }
  connect(destination) {
    this.connected = destination
  }
}

function makeEnv() {
  const timers = []
  return {
    AudioContext: FakeContext,
    AudioWorkletNode: FakeWorkletNode,
    fetch: async (url) => {
      env.fetched.push(url)
      return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([0, 97, 115, 109]).buffer }
    },
    compile: async (bytes) => ({ fakeModule: true, length: bytes.byteLength }),
    setTimeout: (fn, ms) => {
      const timer = { id: timers.length + 1, fn, ms, cleared: false }
      timers.push(timer)
      return timer.id
    },
    clearTimeout: (id) => {
      const timer = timers.find((t) => t.id === id)
      if (timer) timer.cleared = true
    },
    fetched: [],
    timers,
    runTimers() {
      for (const timer of timers) {
        if (!timer.cleared && !timer.ran) {
          timer.ran = true
          timer.fn()
        }
      }
    },
  }
}

let env
function setup() {
  FakeContext.instances = []
  FakeWorkletNode.instances = []
  env = makeEnv()
  const client = new AudioClient(env)
  const events = []
  for (const type of ['note', 'bar', 'levels', 'fatal']) {
    client.addEventListener(type, (event) => events.push({ type, detail: event.detail }))
  }
  return { client, events }
}

const node = () => FakeWorkletNode.instances.at(-1)
const port = () => node().port
const context = () => FakeContext.instances.at(-1)

test('start creates a 48 kHz interactive context and loads the worklet and wasm', async () => {
  const { client } = setup()
  await client.start()

  assert.equal(context().options.sampleRate, 48000)
  assert.equal(context().options.latencyHint, 'interactive')
  assert.match(context().modules[0], /web\/audio\/processor\.js$/)
  assert.match(env.fetched[0], /web\/bloodrave\.wasm$/)
  assert.equal(node().name, 'bloodrave')
  assert.deepEqual(node().options.processorOptions.module, { fakeModule: true, length: 4 })
  assert.equal(node().connected, context().destination)
})

test('start rejects when the engine cannot be fetched', async () => {
  setup()
  const client = new AudioClient({ ...env, fetch: async () => ({ ok: false, status: 404 }) })
  await assert.rejects(client.start(), /HTTP 404/)
})

test('load before start starts the context and resolves ok on a reply', async () => {
  const { client } = setup()
  const pending = client.load('loop drums\n  sample kick\n  sleep 1\n')
  assert.equal(FakeContext.instances.length, 1)

  await new Promise((resolve) => setTimeout(resolve, 0))
  const load = port().last('load')
  assert.equal(decoder.decode(load.bytes), 'loop drums\n  sample kick\n  sleep 1\n')

  port().deliver({ type: 'loaded', id: load.id, ok: true })
  assert.deepEqual(await pending, { ok: true })
})

test('load maps a rejected program to line, column and decoded message', async () => {
  const { client } = setup()
  const pending = client.load('loop bass\n  play h9\n')
  await new Promise((resolve) => setTimeout(resolve, 0))
  const load = port().last('load')

  port().deliver({
    type: 'loaded',
    id: load.id,
    ok: false,
    line: 2,
    column: 8,
    message: encoder.encode('nota desconocida ñ'),
  })
  assert.deepEqual(await pending, {
    ok: false,
    line: 2,
    column: 8,
    message: 'nota desconocida ñ',
  })
})

test('replies are matched to their load by id', async () => {
  const { client } = setup()
  const first = client.load('loop drums\n  sample kick\n  sleep 1\n')
  const second = client.load('loop drums\n  sample snare\n  sleep 1\n')
  await new Promise((resolve) => setTimeout(resolve, 0))
  const [a, b] = port().messages.filter((m) => m.type === 'load')

  port().deliver({ type: 'loaded', id: b.id, ok: false, line: 1, column: 1, message: encoder.encode('bad') })
  port().deliver({ type: 'loaded', id: a.id, ok: true })
  assert.deepEqual(await first, { ok: true })
  assert.equal((await second).ok, false)
})

test('a fatal reply rejects pending loads, dispatches fatal and rejects later loads', async () => {
  const { client, events } = setup()
  const pending = client.load('loop drums\n  sample kick\n  sleep 1\n')
  await new Promise((resolve) => setTimeout(resolve, 0))

  port().deliver({ type: 'fatal', message: 'unreachable executed' })
  await assert.rejects(pending, /unreachable executed/)
  assert.deepEqual(events.filter((e) => e.type === 'fatal'), [
    { type: 'fatal', detail: { message: 'unreachable executed' } },
  ])
  await assert.rejects(client.load('loop drums\n  sleep 1\n'), /unreachable executed/)
})

test('note is dispatched at event time minus currentTime plus output latency', async () => {
  const { client, events } = setup()
  await client.start()
  context().currentTime = 1
  client.play()

  port().deliver({ type: 'events', items: [{ time: 1.5, kind: 0, midi: 0, velocity: 1 }] })
  assert.equal(env.timers.length, 1)
  assert.ok(Math.abs(env.timers[0].ms - 510) < 1e-6)

  env.runTimers()
  assert.deepEqual(events.filter((e) => e.type === 'note'), [
    { type: 'note', detail: { kind: 0, midi: 0, velocity: 1 } },
  ])
})

test('an event already in the past is dispatched immediately', async () => {
  const { client } = setup()
  await client.start()
  client.play()
  context().currentTime = 2
  port().deliver({ type: 'events', items: [{ time: 1.9, kind: 2, midi: 0, velocity: 0.5 }] })
  assert.equal(env.timers[0].ms, 0)
})

test('kind 8 is dispatched as bar with applied from its velocity', async () => {
  const { client, events } = setup()
  await client.start()
  client.play()
  port().deliver({
    type: 'events',
    items: [
      { time: 0, kind: 8, midi: 0, velocity: 1 },
      { time: 0, kind: 8, midi: 0, velocity: 0 },
    ],
  })
  env.runTimers()
  assert.deepEqual(events, [
    { type: 'bar', detail: { applied: true } },
    { type: 'bar', detail: { applied: false } },
  ])
})

test('events already in flight when stop runs are ignored', async () => {
  const { client } = setup()
  await client.start()
  client.play()
  client.stop()
  port().deliver({ type: 'events', items: [{ time: 5, kind: 0, midi: 0, velocity: 1 }] })
  assert.equal(env.timers.length, 0)
})

test('stop drops pending notes and bars and tells the worklet', async () => {
  const { client, events } = setup()
  await client.start()
  client.play()
  port().deliver({
    type: 'events',
    items: [
      { time: 5, kind: 0, midi: 0, velocity: 1 },
      { time: 5, kind: 8, midi: 0, velocity: 1 },
    ],
  })
  client.stop()
  env.runTimers()

  assert.deepEqual(events, [])
  assert.ok(env.timers.every((t) => t.cleared))
  assert.deepEqual(port().last('stop'), { type: 'stop' })
})

test('playing reflects play and stop', async () => {
  const { client } = setup()
  await client.start()
  assert.equal(client.playing, false)
  client.play()
  assert.equal(client.playing, true)
  client.stop()
  assert.equal(client.playing, false)
})

test('play requested before start is sent once the worklet exists', async () => {
  const { client } = setup()
  client.play()
  await client.start()
  assert.equal(port().last('play')?.type, 'play')
  assert.equal(client.playing, true)
})

test('levels are dispatched with their four values', async () => {
  const { client, events } = setup()
  await client.start()
  port().deliver({ type: 'levels', values: Float32Array.of(0.1, 0.2, 0.3, 0.4) })
  const [levels] = events
  assert.equal(levels.type, 'levels')
  assert.deepEqual(Array.from(levels.detail), [
    Math.fround(0.1),
    Math.fround(0.2),
    Math.fround(0.3),
    Math.fround(0.4),
  ])
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('load sends the mute mask, 0 by default', async () => {
  const { client } = setup()
  await client.start()
  client.load('a')
  await tick()
  assert.equal(port().last('load').muted, 0)
  client.load('a', 5)
  await tick()
  assert.equal(port().last('load').muted, 5)
})

test('captureStream is null before start, then one lazy stream of the output', async () => {
  const { client } = setup()
  assert.equal(client.captureStream(), null)
  await client.start()
  let made = 0
  context().createMediaStreamDestination = () => ({ stream: { id: ++made } })
  const linked = []
  node().connect = (to) => linked.push(to)
  assert.equal(made, 0)
  assert.equal(client.captureStream(), client.captureStream())
  assert.equal(made, 1)
  assert.equal(linked.length, 1)
})

test('note notifications and their timers are capped per second; bars always pass', async () => {
  const { client, events } = setup()
  await client.start()
  client.play()
  const items = []
  for (let i = 0; i < 4000; i++) items.push({ time: i / 4000, kind: 6, midi: 60, velocity: 1 })
  items.push({ time: 0.999, kind: 8, midi: 0, velocity: 1 })
  port().deliver({ type: 'events', items })
  assert.ok(env.timers.length <= 129, `timers: ${env.timers.length}`)
  env.runTimers()
  const notes = events.filter((e) => e.type === 'note').length
  assert.ok(notes >= 100 && notes <= 128, `notes: ${notes}`)
  assert.equal(events.filter((e) => e.type === 'bar').length, 1)
})

test('a musical chord burst is not thinned', async () => {
  const { client } = setup()
  await client.start()
  client.play()
  port().deliver({ type: 'events', items: Array.from({ length: 24 }, () => ({ time: 1, kind: 6, midi: 60, velocity: 1 })) })
  assert.equal(env.timers.length, 24)
})
