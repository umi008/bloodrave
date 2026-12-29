import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLogo } from '../web/visuals/logo.js'
import { createVisuals } from '../web/visuals/index.js'

// Just enough browser for the visuals: a WebGL2 that records its calls, a 2D canvas
// with blank ink, and animation frames stepped by hand.
let clock = 0
let queue = []
const reduced = { matches: false }
globalThis.devicePixelRatio = 2
globalThis.matchMedia = () => reduced
globalThis.requestAnimationFrame = (fn) => queue.push(fn)
globalThis.cancelAnimationFrame = () => {}
performance.now = () => clock
globalThis.document = {
  hidden: false,
  addEventListener() {},
  removeEventListener() {},
  createElement: () => ({
    getContext: () => ({
      measureText: () => ({ width: 100, actualBoundingBoxAscent: 50 }),
      getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      fillText() {}, strokeText() {}, beginPath() {}, moveTo() {}, lineTo() {},
      stroke() {}, arc() {}, fill() {}, quadraticCurveTo() {},
    }),
  }),
}

function fakeCanvas(width, height, clientWidth, clientHeight) {
  const calls = []
  const special = {
    getProgramParameter: () => true,
    getUniformLocation: (program, name) => name,
    getAttribLocation: () => 0,
    getInternalformatParameter: () => [4],
    isContextLost: () => false,
  }
  const canvas = { width, height, clientWidth, clientHeight, calls, addEventListener() {}, removeEventListener() {} }
  const gl = new Proxy({}, {
    get(_, name) {
      if (name === 'drawingBufferWidth') return canvas.width
      if (name === 'drawingBufferHeight') return canvas.height
      return (...args) => {
        calls.push([name, ...args])
        return special[name] ? special[name](...args) : {}
      }
    },
  })
  canvas.getContext = () => gl
  return canvas
}

function frames(n) {
  for (let i = 0; i < n; i++) {
    clock += 1000 / 60
    const run = queue
    queue = []
    for (const fn of run) fn(clock)
  }
}

// Disturbances sent to the wave simulation and the most splash particles drawn in one call.
const pokes = (canvas) => canvas.calls.filter(([n, u]) => n === 'uniform1i' && u === 'uPokes').reduce((sum, c) => sum + c[2], 0)
const drops = (canvas) => Math.max(0, ...canvas.calls.filter(([n]) => n === 'drawArraysInstanced').map((c) => c[4]))
const draws = (canvas) => canvas.calls.filter(([n]) => n === 'drawArrays').length

function pool() {
  queue = []
  const canvas = fakeCanvas(300, 150, 800, 600)
  return { canvas, visuals: createVisuals(canvas) }
}

test('the logo leaves a canvas without layout size alone, then recovers', () => {
  queue = []
  const canvas = fakeCanvas(720, 160, 0, 0)
  const logo = createLogo(canvas)
  frames(5)
  assert.deepEqual([canvas.width, canvas.height, draws(canvas)], [720, 160, 0])
  canvas.clientWidth = 360
  canvas.clientHeight = 72
  frames(2)
  assert.deepEqual([canvas.width, canvas.height, draws(canvas)], [720, 144, 2])
  logo.destroy()
})

test('touch moves the blood while the music is stopped', () => {
  const { canvas, visuals } = pool()
  frames(30)
  assert.equal(pokes(canvas), 0)
  visuals.touch(0.5, 0.8, 1)
  frames(10)
  assert.ok(pokes(canvas) > 0, 'ripples')
  assert.ok(drops(canvas) > 0, 'drops')
  visuals.destroy()
})

test('a soft touch only ripples, also above the horizon', () => {
  const { canvas, visuals } = pool()
  visuals.touch(0.2, 0.05, 0.2)
  frames(10)
  assert.ok(pokes(canvas) > 0)
  assert.equal(drops(canvas), 0)
  visuals.destroy()
})

test('many touches in one frame are coalesced and bounded', () => {
  const { canvas, visuals } = pool()
  for (let i = 0; i < 1000; i++) visuals.touch(Math.random(), Math.random(), 1)
  frames(10)
  assert.ok(pokes(canvas) >= 1 && pokes(canvas) <= 8, `${pokes(canvas)} ripples`)
  assert.ok(drops(canvas) <= 100, `${drops(canvas)} particles`)
  visuals.destroy()
})

test('touching hard for a long time stays bounded', () => {
  const { canvas, visuals } = pool()
  for (let i = 0; i < 600; i++) {
    visuals.touch(0.5, 0.7, 1)
    frames(1)
  }
  assert.ok(drops(canvas) <= 600, `${drops(canvas)} particles`)
  visuals.destroy()
})

test('reduced motion throws fewer drops', () => {
  const thrown = () => {
    const { canvas, visuals } = pool()
    visuals.touch(0.5, 0.8, 1)
    frames(10)
    visuals.destroy()
    return drops(canvas)
  }
  const full = thrown()
  reduced.matches = true
  const calm = thrown()
  reduced.matches = false
  assert.ok(calm < full, `${calm} < ${full}`)
})

test('touch ignores values that are not numbers', () => {
  const { canvas, visuals } = pool()
  visuals.touch(NaN, 0.5, 1)
  visuals.touch(0.5, undefined, 1)
  visuals.touch(0.5, 0.5, 0)
  frames(5)
  assert.equal(pokes(canvas), 0)
  visuals.destroy()
})

test('onFrame defaults to null and runs right after each draw', () => {
  const { canvas, visuals } = pool()
  assert.equal(visuals.onFrame, null)
  frames(1)
  const seen = []
  visuals.onFrame = () => seen.push(canvas.calls.at(-1)[0])
  frames(3)
  assert.deepEqual(seen, ['bindVertexArray', 'bindVertexArray', 'bindVertexArray'])
  visuals.destroy()
})
