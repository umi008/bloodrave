import { test } from 'node:test'
import assert from 'node:assert/strict'
import { examples } from '../web/examples.js'
import { renderProgram } from '../scripts/render-wav.mjs'

const NOTE = '[a-g][#b]?[0-7]'
const STATEMENT = new RegExp(`^(sample (kick|snare|clap|hat|open|rim)( (0(\\.\\d+)?|1(\\.[0-5]\\d*)?))?|beat (kick|snare|clap|hat|open|rim) [xo.]+( \\d+(/\\d+)?)?|sleep \\d+(\\.\\d+)?|synth (bass|lead|pluck)|play ${NOTE}( ${NOTE})*)$`)

test('examples have unique ids and names, and a group', () => {
  for (const key of ['id', 'name']) assert.equal(new Set(examples.map(e => e[key])).size, examples.length)
  for (const { id, group } of examples) assert.ok(['Originals', 'Classics'].includes(group), id)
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
        assert.ok(bpm >= 40 && bpm <= 240, `${id}: tempo ${bpm}`)
      } else if (/^loop [a-z]+$/.test(line)) {
        close()
        slept = 0
      } else {
        assert.match(line, /^  \S/, `${id}: "${line}" is not indented`)
        assert.ok(slept !== null, `${id}: statement outside a loop`)
        assert.match(line.trim(), STATEMENT, id)
        if (line.trim().startsWith('sleep')) slept += Number(line.trim().slice(6))
        if (line.trim().startsWith('beat')) slept += 1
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

test('classics name their composer or origin and say they are public domain', () => {
  for (const { id, source } of examples.filter(e => e.group === 'Classics')) {
    assert.match(source, /^# .+\n# .+\d{4}.*\. Public domain\.\n/, id)
  }
})

for (const { id, source } of examples) {
  test(`${id} plays in the engine without clipping`, async () => {
    const { left, right, events } = await renderProgram([{ at: 0, source }], 12)
    const peak = [left, right].reduce((m, side) => side.reduce((a, x) => Math.max(a, Math.abs(x)), m), 0)
    assert.ok(peak > 0.2 && peak <= 1, `peak ${peak}`)
    for (const wanted of [[0], [5], [6, 7]]) assert.ok(events.some(e => wanted.includes(e.kind)), `no sound of kind ${wanted}`)
  })
}
