// Renders the promo video's soundtrack with the BLOODRAVE engine: 20 s at 120 BPM.
// Usage: node scripts/promo-music.mjs OUT.wav
import { writeFile } from 'node:fs/promises'
import { RATE, renderProgram, wav } from './render-wav.mjs'

const loop = (name, ...lines) => `loop ${name}\n${lines.map(line => `  ${line}\n`).join('')}`
const program = (...loops) => `tempo 120\n${loops.join('')}`

const drums = beats => loop('drums', 'sample kick', `sleep ${beats}`)
const hats = loop('hats', 'sleep 0.5', 'sample open 0.5', 'sleep 0.5')
const clap = loop('clap', 'sleep 1', 'sample clap 0.6', 'sleep 1')
const ticks = loop('ticks', 'sample hat 0.4', 'sleep 0.25')
const bass = loop('bass', 'play c2', 'sleep 1')
const lead = loop('lead', 'play c4 eb4 g4', 'sleep 0.5')
const melody = loop('melody', 'synth pluck',
  'play g4', 'sleep 0.75', 'play eb4', 'sleep 0.75', 'play c5', 'sleep 0.5',
  'play bb4', 'sleep 0.75', 'play g4', 'sleep 0.75', 'play f4', 'sleep 0.5')

// The beat starts 3 s into the film. Bars last 2 s, so an edit lands at 5, 7, 9 ... 17.
const BEAT = 3
const film = [
  [3, program(drums(1))],
  [5, program(drums(1), hats)],
  // Bass and melody enter half way through this bar, at 8 s.
  [7, program(drums(1), hats,
    loop('bass', 'sleep 2', 'play c2', 'sleep 1', 'play c2', 'sleep 1'),
    loop('melody', 'synth pluck', 'sleep 2', 'play g4', 'sleep 0.75', 'play eb4', 'sleep 0.75', 'play c5', 'sleep 0.5'))],
  [9, program(drums(1), hats, clap, bass, melody)],
  [11, program(drums(1), hats, clap, bass, melody, lead)],
  // The number changes and everything bursts.
  [15, program(drums(0.5), ticks, hats, clap, bass, melody, lead)],
  // Last hit at 18 s, then only tails. Loops keep their phase, so a 28-beat loop restarts here, on beat 28.
  [17, program(ticks.replace('sleep 0.25', 'sleep 28'),
    loop('drums', 'sample kick', 'sleep 0.5', 'sample kick', 'sleep 0.5', 'sample kick', 'sleep 0.5', 'sample kick', 'sleep 0.5',
      'sample kick 1.4', 'sample open 0.8', 'sleep 26'),
    loop('bass', 'play c2', 'sleep 1', 'play c2', 'sleep 1', 'play c1', 'sleep 26'),
    loop('lead', 'play c4 eb4 g4', 'sleep 1', 'play c4 eb4 g4', 'sleep 1', 'play c3 g3 c4 eb4', 'sleep 26'))],
]

const seconds = 20
const main = await renderProgram(film.map(([at, source]) => ({ at: Math.max(0, at - BEAT - 1), source })), seconds - BEAT)
const drop = await renderProgram([{ at: 0, source: program(loop('drop', 'sample kick', 'sleep 32')) }], 2.4)

const left = new Float32Array(seconds * RATE), right = new Float32Array(seconds * RATE)
const mix = (part, at) => {
  for (const [from, to] of [[part.left, left], [part.right, right]]) {
    for (let i = 0; i < from.length && at * RATE + i < to.length; i++) to[at * RATE + i] += from[i]
  }
}
mix(drop, 0.5)
mix(main, BEAT)
const fade = RATE / 2
for (let i = 0; i < fade; i++) {
  left[left.length - 1 - i] *= i / fade
  right[right.length - 1 - i] *= i / fade
}
const peak = [left, right].reduce((m, side) => side.reduce((a, x) => Math.max(a, Math.abs(x)), m), 0)
await writeFile(process.argv[2], wav(left, right))
const kicks = main.events.filter(e => e.kind === 0).map(e => (BEAT + e.frame / RATE).toFixed(2))
console.log(`peak ${peak.toFixed(3)}, kicks at ${kicks.join(' ')}`)
console.log('first bass', BEAT + main.events.find(e => e.kind === 5).frame / RATE)
const db = []
for (let s = 0; s < seconds; s++) {
  let sum = 0
  for (let i = s * RATE; i < (s + 1) * RATE; i++) sum += left[i] ** 2
  db.push(Math.round(10 * Math.log10(sum / RATE + 1e-12)))
}
console.log('RMS dBFS per second', db.join(' '))
