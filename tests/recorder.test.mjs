import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickFormat, coverCrop, createRecorder } from '../web/recorder.js'

test('MP4 with H.264 and AAC is preferred, then honest fallbacks', () => {
  assert.deepEqual(pickFormat(() => true), { mimeType: 'video/mp4;codecs=avc1.640028,mp4a.40.2', extension: 'mp4' })
  assert.deepEqual(pickFormat(t => t.startsWith('video/webm')), { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' })
  assert.equal(pickFormat(() => false), null)
})

test('cover crop keeps the middle of the source at the target shape', () => {
  assert.deepEqual(coverCrop(1600, 1600, 1280, 720), [0, 350, 1600, 900])
  assert.deepEqual(coverCrop(3200, 900, 1280, 720), [800, 0, 1600, 900])
})

const context2d = () => new Proxy({ calls: [] }, {
  get: (target, key) => key in target ? target[key]
    : key === 'createLinearGradient' ? () => ({ addColorStop() {} })
    : key === 'measureText' ? text => ({ width: text.length * 10 })
    : (...args) => target.calls.push([key, ...args]),
  set: (target, key, value) => (target[key] = value, true),
})

function setup({ supported = () => true, data = 'x', silent = false, refuses = false } = {}) {
  const env = { time: 0, intervals: new Map(), timeouts: [], urls: [], revoked: [], downloads: [], tracks: [], recorders: [] }
  const track = () => {
    const t = { stopped: false, stop() { this.stopped = true }, clone: track }
    env.tracks.push(t)
    return t
  }
  const sound = track()
  const stream = (video, audio) => ({
    video, audio,
    getVideoTracks: () => video, getAudioTracks: () => audio, getTracks: () => [...video, ...audio],
    addTrack: t => audio.push(t),
  })
  env.sound = sound
  class MediaRecorder {
    static isTypeSupported = supported
    state = 'inactive'
    constructor(input, options) { this.input = input; this.options = options; env.recorders.push(this) }
    start() {
      if (refuses) throw new Error('no encoder')
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      if (silent) return
      this.ondataavailable({ data: new Blob([data]) })
      this.onstop()
    }
  }
  env.visuals = { onFrame: null }
  env.states = []
  env.saved = []
  env.recorder = createRecorder({
    visuals: () => env.visuals,
    source: { width: 100, height: 100 },
    audio: () => ({ captureStream: () => stream([], [sound]) }),
    program: () => ({ value: 'loop a\n  sample kick\n', firstLine: 0 }),
    onState: state => env.states.push(state),
    onSaved: name => env.saved.push(name),
    env: {
      MediaRecorder,
      createCanvas: () => ({ width: 0, height: 0, getContext: context2d, captureStream: () => stream([track()], []) }),
      now: () => env.time,
      setInterval: fn => (env.intervals.set(env.intervals.size + 1, fn), env.intervals.size),
      clearInterval: id => env.intervals.delete(id),
      setTimeout: fn => env.timeouts.push(fn),
      createURL: () => (env.urls.push('blob:' + env.urls.length), env.urls.at(-1)),
      revokeURL: url => env.revoked.push(url),
      download: (url, name) => env.downloads.push({ url, name }),
      fonts: { load: async () => {} },
    },
  })
  env.tick = ms => {
    env.time += ms
    for (const fn of [...env.intervals.values()]) fn()
  }
  return env
}

test('a clip records picture and sound and downloads an mp4 on stop', async () => {
  const env = setup()
  await env.recorder.start()
  assert.equal(env.recorder.recording, true)
  const [recorder] = env.recorders
  assert.equal(recorder.input.getAudioTracks().length, 1)
  assert.equal(typeof env.visuals.onFrame, 'function')
  env.visuals.onFrame()
  env.tick(2000)
  assert.equal(env.states.at(-1).seconds, 2)
  env.recorder.stop()
  assert.match(env.downloads[0].name, /^bloodrave-.*\.mp4$/)
  assert.equal(env.recorder.recording, false)
  assert.equal(env.states.at(-1).recording, false)
})

test('a clip stops by itself at 60 seconds', async () => {
  const env = setup()
  await env.recorder.start()
  env.tick(59_900)
  assert.equal(env.downloads.length, 0)
  env.tick(100)
  assert.equal(env.downloads.length, 1)
})

test('many clips leave no tracks, timers, frame hook or URLs, and the sound source stays usable', async () => {
  const env = setup()
  for (let i = 0; i < 5; i++) {
    await env.recorder.start()
    env.recorder.stop()
  }
  env.timeouts.forEach(fn => fn())
  assert.equal(env.intervals.size, 0)
  assert.equal(env.visuals.onFrame, null)
  assert.deepEqual(env.revoked, env.urls)
  assert.equal(env.sound.stopped, false)
  assert.ok(env.tracks.filter(t => t !== env.sound).every(t => t.stopped))
})

test('records without visuals, and reports when recording is impossible', async () => {
  const env = setup()
  env.visuals = null
  await env.recorder.start()
  env.tick(100)
  env.recorder.stop()
  assert.equal(env.downloads.length, 1)
  assert.equal(setup({ supported: () => false }).recorder.supported, false)
})

test('the encoder is warmed up once, with a clip that is thrown away', async () => {
  const env = setup()
  const ready = env.recorder.prepare()
  env.timeouts.forEach(fn => fn())
  await ready
  await env.recorder.prepare()
  assert.equal(env.recorders.length, 1)
  assert.equal(env.downloads.length, 0)
  assert.equal(env.intervals.size, 0)
  assert.ok(env.tracks.filter(t => t !== env.sound).every(t => t.stopped))
})

test('the page hears the name of the saved file, or null when there was nothing to save', async () => {
  const env = setup()
  await env.recorder.start()
  env.recorder.stop()
  assert.deepEqual(env.saved, [env.downloads[0].name])

  const empty = setup({ data: '' })
  await empty.recorder.start()
  empty.recorder.stop()
  assert.deepEqual(empty.saved, [null])
  assert.equal(empty.downloads.length, 0)
})

test('an encoder that never answers cannot hold the button', async () => {
  const env = setup({ silent: true })
  const ready = env.recorder.prepare()
  for (const fn of env.timeouts) fn()
  assert.equal(await Promise.race([ready.then(() => 'ready'), new Promise(r => setTimeout(r, 200, 'stuck'))]), 'ready')
})

const idle = env => {
  assert.equal(env.intervals.size, 0)
  assert.ok(env.tracks.filter(t => t !== env.sound).every(t => t.stopped))
}

test('a warm-up that never ends or never starts leaves nothing running', async () => {
  const silent = setup({ silent: true })
  const ready = silent.recorder.prepare()
  for (const fn of silent.timeouts) fn()
  await ready
  idle(silent)

  const refuses = setup({ refuses: true })
  await refuses.recorder.prepare()
  idle(refuses)
})
