import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEngine, renderProgram } from '../scripts/render-wav.mjs'

const peak = x => x.reduce((a, b) => Math.max(a, Math.abs(b)), 0)

test('the wasm build plays the program from the brief', async () => {
  const source = 'loop drums\n  sample kick\n  sleep 0.5\n  sample hat\n  sleep 0.5\n\nloop bass\n  play c2\n  sleep 1\n'
  const { left, events } = await renderProgram([{ at: 0, source }], 2)
  assert.deepEqual(events.filter(e => e.kind === 0).map(e => e.frame), [0, 24000, 48000, 72000])
  assert.deepEqual(events.filter(e => e.kind === 5).map(e => e.midi), [36, 36, 36, 36])
  assert.ok(peak(left) > 0.3 && peak(left) < 1)
})

test('errors cross the wasm boundary with line and column', async () => {
  const engine = await createEngine()
  assert.deepEqual(engine.load('loop a\n  play x9\n'), { ok: false, code: 8, line: 2, column: 8 })
  assert.deepEqual(engine.load(''), { ok: true })
})

test('the wasm load takes a mute mask', async () => {
  const source = 'loop a\n  sample kick\n  sleep 1\nloop b\n  sample hat\n  sleep 1\n'
  const { events } = await renderProgram([{ at: 0, source, muted: 1 }], 1)
  assert.deepEqual([...new Set(events.map(e => e.kind))].sort(), [2, 8])
})

test('a hostile pile of plucks renders well under real time', async () => {
  const chord = 'play c0 c0 c0 c0 c0 c0'
  const source = 'tempo 240\n' + Array.from({ length: 16 }, (_, i) => `loop l${i}\n  synth pluck\n  ${chord}\n  sleep 1/32\n`).join('')
  const start = performance.now()
  await renderProgram([{ at: 0, source }], 10)
  const ratio = 10000 / (performance.now() - start)
  console.log(`hostile program: ${ratio.toFixed(0)}x real time`)
  assert.ok(ratio > 12, `only ${ratio.toFixed(1)}x`)
})

test('a dense program renders far faster than real time', async () => {
  const source = 'tempo 240\nloop a\n  sample kick\n  sample hat\n  play c1\n  sleep 1/4\nloop b\n  play c4 e4 g4 b4 d5 f5\n  sleep 1/4\nloop c\n  synth pluck\n  play c5 e5 g5\n  sleep 1/8\n'
  const start = performance.now()
  await renderProgram([{ at: 0, source }], 10)
  const ratio = 10000 / (performance.now() - start)
  console.log(`dense program: ${ratio.toFixed(0)}x real time`)
  assert.ok(ratio > 4, `only ${ratio.toFixed(1)}x`)
})
