import { test } from 'node:test'
import assert from 'node:assert/strict'
import { examples } from '../web/examples.js'

const NOTE = '[a-g][#b]?[0-7]'
const STATEMENT = new RegExp(`^(sample (kick|snare|clap|hat|open|rim)( (0(\\.\\d+)?|1(\\.[0-5]\\d*)?))?|sleep \\d+(\\.\\d+)?|synth (bass|lead|pluck)|play ${NOTE}( ${NOTE})*)$`)

test('four examples with unique ids and names', () => {
  assert.equal(examples.length, 4)
  for (const key of ['id', 'name']) assert.equal(new Set(examples.map(e => e[key])).size, 4)
})

test('every example uses only the documented language', () => {
  for (const { id, source } of examples) {
    let slept = null
    const close = () => assert.ok(slept === null || slept > 0, `${id}: a loop never sleeps`)
    for (const raw of source.split('\n')) {
      const line = raw.replace(/(^|\s)#.*$/, '').trimEnd()
      if (!line) continue
      if (/^tempo /.test(line)) {
        const bpm = Number(line.slice(6))
        assert.ok(bpm >= 118 && bpm <= 150, `${id}: tempo ${bpm}`)
      } else if (/^loop [a-z]+$/.test(line)) {
        close()
        slept = 0
      } else {
        assert.match(line, /^  \S/, `${id}: "${line}" is not indented`)
        assert.ok(slept !== null, `${id}: statement outside a loop`)
        assert.match(line.trim(), STATEMENT, id)
        if (line.trim().startsWith('sleep')) slept += Number(line.trim().slice(6))
      }
    }
    close()
  }
})

test('the default example is short and has drums, bass and melody', () => {
  const [first] = examples
  assert.ok(first.source.split('\n').length <= 36)
  for (const word of ['sample kick', 'synth bass', 'synth pluck', '#']) assert.ok(first.source.includes(word))
})
