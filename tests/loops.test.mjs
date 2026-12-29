import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loopNames, muteMask, tempoOf } from '../web/loops.js'

test('loop names come from `loop` at column 0, in source order', () => {
  const source = 'tempo 120\nloop drums  # hi\n  sample kick\n  loop no\n# loop no\n\tloop no\nloop\tbass\r\nloops x\nloop\nloop # none\n'
  assert.deepEqual(loopNames(source), ['drums', 'bass'])
})

test('only the first 16 loops get a name', () => {
  const source = Array.from({ length: 20 }, (_, i) => `loop l${i}\n`).join('')
  assert.equal(loopNames(source).length, 16)
})

test('mute mask has bit i for the i-th loop, by name', () => {
  const muted = new Set(['bass', 'gone'])
  assert.equal(muteMask(['drums', 'bass'], muted), 2)
  assert.equal(muteMask(['bass', 'drums'], muted), 1)
  assert.equal(muteMask([], muted), 0)
})

test('tempo is the last valid tempo line, else 120', () => {
  assert.equal(tempoOf('loop a\n  sleep 1\n'), 120)
  assert.equal(tempoOf('tempo 90 # x\nloop a\n  tempo 200\ntempo 1/2\ntempo 140.5\n'), 140.5)
})
