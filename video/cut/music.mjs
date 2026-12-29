// Soundtrack of the short cut, rendered with the BLOODRAVE engine: 150 BPM, so a beat is 0.4 s (24 frames).
// Usage: node video/cut/music.mjs OUT.wav EVENTS.json
import { writeFile } from 'node:fs/promises'
import { RATE, renderProgram, wav } from '../../scripts/render-wav.mjs'

const loop = (name, ...lines) => `loop ${name}\n${lines.map(line => `  ${line}\n`).join('')}`
const program = (...loops) => `tempo 150\n${loops.join('')}`

const four = loop('kick', 'beat kick x...')
const offs = loop('hats', 'beat open ..o.')
const ticks = loop('ticks', 'beat hat o.x.o.xx 1/8')
const clap = loop('clap', 'beat clap ....x...')
const bass = loop('bass', 'synth bass', 'sleep 0.5', 'play c2', 'sleep 0.25', 'play c2', 'sleep 0.25')
const lead = loop('lead', 'synth lead', 'play c4 eb4 g4', 'sleep 0.75', 'play c4 eb4 g4', 'sleep 0.75', 'play bb3 d4 g4', 'sleep 0.5')
const melody = loop('melody', 'synth pluck', 'play g4', 'sleep 0.5', 'play eb5', 'sleep 0.5', 'play c5', 'sleep 0.25', 'play g4', 'sleep 0.75',
  'play bb4', 'sleep 0.5', 'play d5', 'sleep 0.5', 'play c5', 'sleep 1')
// Loops keep their phase from beat 0, so a one-shot at beat B is a loop of exactly B beats.
const once = (name, length, ...lines) => loop(name, ...lines, `sleep ${length - lines.reduce((sum, line) => sum + (line.startsWith('sleep ') ? Number(line.slice(6)) : 0), 0)}`)

const bars = [
  // One word per hit, then a beat of nothing.
  [0, program(
    once('hit', 64, 'sample kick 1.4', 'sample clap 0.8', 'sleep 1', 'sample kick 1.4', 'sample clap 0.8', 'sleep 1', 'sample kick 1.4', 'sample clap 0.8', 'sleep 1'),
    once('stab', 64, 'synth lead', 'play c3 g3', 'sleep 1', 'play c3 g3', 'sleep 1', 'play eb3 bb3', 'sleep 1'),
    once('low', 64, 'synth bass', 'play c2', 'sleep 1', 'play c2', 'sleep 1', 'play eb2', 'sleep 1'))],
  [1, program(four, offs,
    once('boom', 4, 'sample kick 1.4', 'sample open 1', 'sample clap 1'),
    once('low', 4, 'synth bass', 'play c1'),
    once('stab', 4, 'synth lead', 'play c3 g3 c4 eb4'))],
  [2, program(four, offs, ticks)],
  [3, program(four, offs, ticks, clap)],
  [4, program(four, offs, ticks, clap, bass)],
  [5, program(four, offs, ticks, clap, bass, lead)],
  [6, program(four, offs, ticks, clap, bass, lead, melody)],
  [7, program(loop('kick', 'beat kick x..xx.x.'), offs, ticks, clap, bass, lead, melody)],
  // Breath: no drums until the roll.
  [8, program(once('hold', 32, 'synth lead', 'play c3 g3 c4', 'sleep 2', 'play eb3 bb3 eb4'), melody,
    // The last two beats of the bar.
    loop('roll', 'sleep 2', 'beat snare o.o.o.o. 1/8', 'beat snare oooooooo 1/8'))],
  [9, program(loop('kick', 'beat kick x..xx.x.'), offs, ticks, clap, bass, lead, melody, once('crash', 36, 'sample open 1.2', 'sample clap 1'))],
  [11, program(loop('kick', 'beat kick x.xxx.xx'), offs, ticks, loop('clap', 'beat clap ..x...x.'), bass, lead, melody)],
  [13, program(once('boom', 52, 'sample kick 1.5', 'sample open 1', 'sample clap 1'), once('low', 52, 'synth bass', 'play c1'),
    once('stab', 52, 'synth pluck', 'play c3 g3 c4 eb4 g4'))],
]

const BAR = 1.6
const seconds = 23.2
const { left, right, events } = await renderProgram(bars.map(([bar, source]) => ({ at: Math.max(0, bar * BAR - 0.8), source })), seconds)
const fade = RATE * 0.6
const n = Math.round(seconds * RATE)
for (let i = 0; i < fade; i++) for (const side of [left, right]) side[n - 1 - i] *= i / fade
await writeFile(process.argv[2], wav(left.subarray(0, n), right.subarray(0, n)))
await writeFile(process.argv[3], JSON.stringify(events.map(e => [+(e.frame / RATE).toFixed(4), e.kind, e.velocity, e.midi])))
const db = Array.from({ length: Math.ceil(seconds / BAR) }, (_, b) => {
  const part = left.subarray(b * BAR * RATE, Math.min(n, (b + 1) * BAR * RATE))
  return Math.round(10 * Math.log10(part.reduce((a, x) => a + x * x, 0) / part.length))
})
console.log('dBFS per bar', db.join(' '), 'peak', left.reduce((m, x) => Math.max(m, Math.abs(x)), 0).toFixed(2))
console.log('kicks', events.filter(e => e.kind === 0).map(e => +(e.frame / RATE / 0.4).toFixed(2)).join(' '))
