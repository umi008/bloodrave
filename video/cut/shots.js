// The cut: what is on screen on each beat (0.4 s) of the soundtrack.
//
// A shot has a range of beats and any of:
//   cam(s)    where the camera is; the pool plays the music by itself
//   scene     own events as [seconds, action], instead of the music; rate(s) slows or stops them
//   enter     something extra on the first frame
//   frame(s)  a frame of the app or of the film instead of the pool, and the part of it to show
//   title(s)  liquid lettering on top; over(c, s) draws anything else
//   lens(s)   punch, shake, blur
// s: b beat of the song, k beats since the cut, u 0..1 through the shot, kick and clap 1..0 since the last hit.

const TAN = 0.364, WIDE = (TAN * 16) / 9
const CROWN = { x: 0.9, d: 6.2 }
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const mix = (a, b, u) => a + (b - a) * clamp(u)
const ease = u => 1 - (1 - clamp(u)) ** 3
const swell = u => clamp(u) ** 2 * (3 - 2 * clamp(u))
const shiver = (t, s) => Math.sin(t * 37.1 + s * 11) * 0.5 + Math.sin(t * 61.7 + s * 5.3) * 0.3 + Math.sin(t * 23.3 + s * 2.1) * 0.2

/** Camera that puts a point of the pool (x, height y, distance d) at a place of the frame (-1..1). */
const look = ({ x = CROWN.x, y = 0.5, d = CROWN.d, eye = 1.6, zoom = 1, sx = 0, sy = 0 }) =>
  ({ x: x - sx * WIDE * zoom * d, y: eye, zoom, hor: sy - (y - eye) / (TAN * zoom * d) })

/** Hand-held weight: hits punch in, shake and roll; every cut lands with a rush. */
const hold = (s, { cut = 0.22, punch = 0.06, shake = 1, roll = 0, zoom = 1, land: strength = 1, side = 1, whip = 0, exposure = 1 } = {}) => {
  const land = strength * Math.exp(-s.seconds * 18)
  const force = s.kick + s.clap * 0.6
  return {
    zoom: zoom * (1.02 + punch * s.kick + 0.08 * land), rush: cut * land + 0.04 * s.kick, split: 0.002 + 0.005 * force + 0.008 * land,
    roll: roll + side * 0.014 * s.clap + 0.008 * shake * force * shiver(s.t, 1), x: 0.008 * shake * force * shiver(s.t, 2), y: 0.010 * shake * force * shiver(s.t, 3),
    whipX: whip * land, exposure,
  }
}

/** Beads thrown out of a word when it lands. */
const spray = (seed, seconds, power = 1) => Array.from({ length: 22 }, (_, i) => {
  const r = n => { const v = Math.sin((i + 1) * 91.7 + seed * 17.3 + n * 47.1) * 43758.5; return v - Math.floor(v) }
  const a = r(1) * 6.283, v = (0.5 + 1.1 * r(2)) * power, t = seconds
  return [0.5 + (r(4) - 0.5) * 0.7 + (Math.cos(a) * v * t) / 1.78, 0.5 + (r(5) - 0.5) * 0.5 + Math.sin(a) * v * t + 1.6 * t * t, (0.012 + 0.05 * r(3) ** 2) * clamp(1 - t * 1.2), 0]
})

/** A falling drop: a round belly under a tapering tail. */
const drop = (y, r) => Array.from({ length: 12 }, (_, i) => [0.5 + 0.0015 * Math.sin(i), y - r * 2.6 * (i / 11) ** 1.2, r * (1 - i / 11) ** 0.8 + 0.004, 0])

const MONO = "800 100px 'Martian Mono'"
const PATTERN = 'x.xxx.xx'
const CODE = [
  // beat it starts on, lines, character that swells and the beats it does so
  { at: 8, id: 'kick', y: 0.30, lines: ['beat kick', 'x...'], fat: 9, hits: b => b % 1 },
  { at: 12, id: 'clap', y: 0.70, lines: ['beat clap', '....x...'], fat: 13, hits: b => (b + 1) % 2 },
  { at: 16, id: 'bass', y: 0.24, lines: ['play c2'], fat: -1, hits: () => 1 },
  { at: 20, id: 'lead', y: 0.70, lines: ['play c4', 'eb4 g4'], fat: -1, hits: () => 1 },
]

export function words(liquid) {
  for (const word of ['THERE', 'WILL', 'BE', 'BLOOD']) liquid.word(word, [word], { width: 0.9, height: 0.84 })
  for (const { id, lines, fat, y } of CODE) {
    const place = { font: MONO, width: 0.88, height: lines.length > 1 ? 0.52 : 0.34, y, weight: 5, stretch: 1.25 }
    const length = lines.join('').length
    for (let n = 0; n <= length; n++) liquid.word(`${id}${n}`, lines, { ...place, shown: n })
    liquid.word(`${id}!`, lines, { ...place, fat })
  }
  for (let n = 0; n <= PATTERN.length; n++) liquid.word(`type${n}`, [PATTERN], { font: MONO, width: 0.88, height: 0.32, y: 0.74, weight: 6, shown: n })
  for (let n = 0; n < PATTERN.length; n++) liquid.word(`step${n}`, [PATTERN], { font: MONO, width: 0.88, height: 0.32, y: 0.74, weight: 6, fat: n })
  liquid.word('step', [PATTERN], { font: MONO, width: 0.88, height: 0.32, y: 0.74, weight: 6 })
  liquid.word('YOU TYPE', ['YOU TYPE'], { width: 0.86, height: 0.48, y: 0.33 })
  liquid.word('IT BLEEDS', ['IT BLEEDS'], { width: 0.86, height: 0.48, y: 0.33 })
  liquid.word('BLOODRAVE', ['BLOODRAVE'], { width: 0.88, height: 0.50, y: 0.42 })
}

/** The line being typed over the pool: letters bubble up one by one, then swell on their hits. */
const code = s => {
  const line = CODE.findLast(l => s.b >= l.at)
  const length = line.lines.join('').length
  const typed = (s.b - line.at) * 13
  if (typed < length) return { from: `${line.id}${Math.floor(typed)}`, to: `${line.id}${Math.floor(typed) + 1}`, morph: typed % 1, bead: 0.04, turb: 0.01, lift: 0.6 }
  const since = line.hits(s.b)
  return { from: `${line.id}!`, to: `${line.id}${length}`, morph: line.fat < 0 ? 1 : ease(since * 2.2), bead: 0.04, lift: 0.6, pulse: Math.max(s.kick, s.lead * (line.id === 'lead')), turb: 0.008 + 0.03 * s.lead * (line.id === 'lead') }
}
const steps = s => {
  const at = (s.b * 4) % 8, n = Math.floor(at)
  const lit = PATTERN[n] === 'x'
  return { from: lit ? `step${n}` : 'step', to: 'step', morph: ease((at % 1) * 0.9), bead: 0.045, turb: 0.006, lift: 0.6 }
}

/** Seconds of the app recording and of the film, as frames. */
const app = (seconds, part) => ({ path: `app/${String(Math.max(1, Math.round((seconds + 0.05) * 60) + 1)).padStart(4, '0')}`, ...part })
const film = (seconds, part) => ({ path: `film/${String(Math.min(600, Math.round(seconds * 30) + 1)).padStart(4, '0')}`, ...part })
// Bars of the recording: 0.61 plain, 3.81 typing, 5.41 typed, 8.61 muting, 13.41 last.
const WHOLE = { x: 0.46, y: 0.5 }
const EDITOR = { x: 0.15, y: 0.25, scale: 4 }

export const shots = [
  // One word per hit.
  { from: 0, to: 1, cam: s => look({ y: 0.7, zoom: 0.55, eye: 0.5 }),
    title: s => ({ from: 'THERE', to: 'WILL', morph: swell((s.k - 0.72) / 0.5), turb: 0.012 + 0.22 * swell((s.k - 0.7) / 0.3), balls: spray(1, s.seconds + 0.05), light: s.u - 0.5 }),
    lens: s => hold(s, { land: 0, punch: 0.045, roll: -0.015 }) },
  { from: 1, to: 2, cam: s => look({ y: 0.5, eye: 0.4, zoom: 0.5 }),
    title: s => ({ from: s.k < 0.2 ? 'THERE' : 'WILL', to: s.k < 0.2 ? 'WILL' : 'BE', morph: s.k < 0.2 ? 0.56 + s.k * 2.2 : swell((s.k - 0.72) / 0.5), turb: 0.012 + 0.2 * clamp(1 - s.k / 0.2) + 0.22 * swell((s.k - 0.7) / 0.3), balls: spray(2, s.seconds), light: 0.5 - s.u }),
    lens: s => hold(s, { cut: 0.1, roll: 0.02 }) },
  { from: 2, to: 3, cam: s => look({ y: 0.5, eye: 0.4, zoom: 0.5 }),
    // The last word drains into one drop.
    title: s => ({ from: s.k < 0.2 ? 'WILL' : 'BE', to: 'BE', morph: s.k < 0.2 ? 0.56 + s.k * 2.2 : 1, turb: 0.012 + 0.2 * clamp(1 - s.k / 0.2) + 0.3 * swell((s.k - 0.6) / 0.4), thin: 0.16 * swell((s.k - 0.6) / 0.4), balls: spray(5, s.seconds), light: s.u - 0.5 }),
    lens: s => hold(s, { cut: 0.1, roll: -0.02, zoom: 1 - 0.1 * swell((s.k - 0.6) / 0.4) }) },
  // A beat of nothing: the drop, in slow motion.
  { from: 3, to: 4, scene: [], rate: 0.5, cam: s => look({ y: mix(0.9, 0.3, s.u ** 3), eye: 0.6, zoom: mix(0.5, 0.7, s.u) }),
    title: s => ({ balls: drop(mix(0.60, 0.50, ease(s.u)) + 0.62 * s.u ** 5, mix(0.13, 0.10, s.u)), bead: 0.11, light: mix(-0.9, 0.9, s.u), pulse: 0 }),
    lens: s => ({ zoom: 1.03 + 0.05 * s.u, split: 0.002, rush: 0.12 * s.u ** 6 }) },
  { from: 4, to: 5, enter: v => { v.at.x = 2.4; v.event(0, 1.4); v.at.x = -0.8; v.event(0, 1.4); v.at.x = CROWN.x },
    cam: s => look({ y: 0.75, eye: 0.3, zoom: 0.85 }),
    title: s => ({ from: 'BLOOD', thin: 0.03 * Math.exp(-s.seconds * 30), turb: 0.012 + 0.22 * Math.exp(-s.seconds * 18), balls: spray(3, s.seconds, 1.5), light: s.u - 0.4 }),
    lens: s => hold(s, { cut: 0.12, punch: 0.06, shake: 1.6, zoom: 1 + 0.03 * s.u }) },
  // Through the letters.
  { from: 5, to: 6, cam: s => look({ y: 0.7, eye: 0.3, zoom: 0.5 }), title: s => ({ from: 'BLOOD', view: [mix(0.14, 0.72, ease(s.u)), mix(0.36, 0.62, s.u), 2.7], bead: 0.2, turb: 0.012, light: s.u * 2 - 1 }), lens: s => hold(s, { exposure: 0.8, roll: 0.12, whip: 0.1 }) },
  { from: 6, to: 6.5, cam: s => look({ y: 0.75, eye: 0.3, zoom: 0.85 }), title: s => ({ from: 'BLOOD', turb: 0.02, melt: 0.12 * s.u, light: 0.6 }), lens: s => hold(s, { exposure: 0.8, zoom: 1 + 0.03 * s.u }) },
  { from: 6.5, to: 8, cam: s => look({ y: 0.75, eye: 0.3, zoom: 0.85 }),
    title: s => ({ from: 'BLOOD', turb: 0.02, melt: 0.12 + 1.9 * s.u ** 2, sheet: mix(-0.6, 1.15, s.u ** 1.5), light: 0.6 + s.u }),
    lens: s => hold(s, { exposure: 0.8, cut: 0, zoom: 1.03 + 0.05 * s.u }) },

  // One line of code, one kind of splash.
  { from: 8, to: 9, cam: s => look({ y: 0.55, eye: 0.35, zoom: 0.46, sy: -0.35 }), title: s => [code(s), { sheet: 3, sheetTop: mix(-0.55, 1.1, s.k * 1.25), light: 0.5 }], lens: s => hold(s, { cut: 0 }) },
  { from: 9, to: 10, cam: s => look({ y: 0.95, eye: 0.9, zoom: 0.26, sy: -0.4 }), title: code, lens: s => hold(s, { roll: 0.05 }) },
  { from: 10, to: 11, cam: s => look({ y: 0.35, eye: 3.4, zoom: 0.55, sy: -0.35 }), title: code, lens: s => hold(s, { roll: -0.09 * (1 - s.u) }) },
  { from: 11, to: 12, cam: s => look({ y: 0.6, eye: 0.2, zoom: mix(0.6, 0.34, ease(s.u)), sy: -0.35 }), title: code, lens: s => hold(s) },
  { from: 12, to: 13, cam: s => look({ x: 0.3, y: 0.5, eye: 0.5, zoom: 0.62, sy: 0.35 }), title: code, lens: s => hold(s, { whip: 0.12 }) },
  { from: 13, to: 14, cam: s => look({ x: 1.7, y: 0.5, eye: 0.3, zoom: 0.42, sy: 0.35 }), title: code, lens: s => hold(s, { whip: -0.12, roll: 0.04 }) },
  { from: 14, to: 15, cam: s => look({ y: 0.8, eye: 0.6, zoom: 0.3, sy: 0.4 }), title: code, lens: s => hold(s, { roll: -0.05 }) },
  { from: 15, to: 16, cam: s => look({ x: 0.1, y: 0.5, eye: 0.4, zoom: 0.5, sy: 0.3 }), title: code, lens: s => hold(s, { whip: 0.12, side: -1 }) },
  { from: 16, to: 17.5, cam: s => look({ x: 1.0, y: 0.2, eye: 0.42, zoom: 0.75, sy: -0.25 }), title: code, lens: s => hold(s, { punch: 0.1 }) },
  { from: 17.5, to: 18, cam: s => look({ y: 0.9, eye: 0.5, zoom: 0.24, sy: -0.4 }), title: code, lens: s => hold(s, { roll: 0.06 }) },
  { from: 18, to: 20, frame: s => film(9.0 + s.seconds * 1.6, { x: 0.6, y: 0.5, scale: 1.75 + 0.25 * s.u }), title: code, lens: s => hold(s, { exposure: 1.3 }) },
  { from: 20, to: 21.5, cam: s => look({ x: 0.9, y: 0.95, eye: 0.35, zoom: 0.52, sy: 0.35 }), title: code, lens: s => hold(s) },
  { from: 21.5, to: 22, cam: s => look({ x: 0.9, y: 1.3, eye: 0.9, zoom: 0.26, sy: 0.4 }), title: code, lens: s => hold(s, { roll: -0.06 }) },
  { from: 22, to: 24, frame: s => film(12.2 + s.seconds * 1.8, { x: 0.63, y: 0.56, scale: 1.65 + 0.3 * s.u }), title: s => ({ ...code(s), melt: 1.2 * swell((s.k - 1.2) / 0.8) }), lens: s => hold(s, { exposure: 1.3, roll: 0.03 * s.u }) },

  // The app itself, recorded while it plays this song.
  { from: 24, to: 26, frame: s => app(2.21 + s.seconds, { ...WHOLE, scale: 1 + 0.06 * s.u }), lens: s => hold(s, { cut: 0.08, zoom: 1, punch: 0.03 }) },
  { from: 26, to: 28, frame: s => app(4.5 + s.seconds, { ...EDITOR, scale: mix(3.2, 4.4, ease(s.u)) }), lens: s => hold(s, { punch: 0.03, shake: 0.5, roll: -0.02 }) },
  { from: 28, to: 29.5, frame: s => app(5.41 + s.seconds, { ...WHOLE, scale: 1.02 + 0.08 * s.u }), lens: s => hold(s, { cut: 0.08 }) },
  { from: 29.5, to: 30, frame: s => app(5.41 + 0.6 + s.seconds, { ...EDITOR, scale: 4.4 }), lens: s => hold(s, { roll: 0.03 }) },
  { from: 30, to: 31, cam: s => look({ y: 0.8, eye: 0.5, zoom: 0.3 }), lens: s => hold(s, { roll: -0.06 }) },
  { from: 31, to: 32, frame: s => app(5.41 + 1.2 + s.seconds, { x: mix(0.46, 0.75, swell(s.u)), y: 0.5, scale: 1.02 + 1.2 * swell(s.u) }), lens: s => hold(s, { whip: 0.15 }) },

  // The breath: a splash held in the air.
  { from: 32, to: 36, scene: [[-0.62, v => { v.event(0, 1.45) }], [-0.45, v => v.event(1, 1.3)]], rate: s => 0.9 * Math.exp(-s.seconds * 7) + 0.035 + 0.05 * swell((s.b - 35) / 1),
    cam: s => look({ x: mix(0.75, 1.05, s.u), y: 0.62, eye: mix(0.9, 0.35, swell(s.u)), zoom: mix(0.85, 0.55, swell(s.u)), sy: -0.42 }),
    title: s => s.b < 34
      ? { from: 'YOU TYPE', to: 'IT BLEEDS', thin: 0.08 * Math.exp(-s.seconds * 12), morph: swell((s.k - 1.5) / 0.55), turb: 0.014 + 0.25 * Math.exp(-s.seconds * 10) + 0.2 * swell((s.k - 1.5) / 0.3), light: s.u * 2 - 0.5, bead: 0.06 }
      : { from: 'YOU TYPE', to: 'IT BLEEDS', morph: swell((s.k - 1.5) / 0.55), turb: 0.014 + 0.2 * clamp(1 - (s.k - 2) / 0.25), melt: 1.6 * swell((s.k - 3) / 1), light: s.u * 2 - 0.5, bead: 0.06 },
    lens: s => ({ ...hold(s, { cut: 0.3 }), zoom: 1.02 + 0.10 * s.u ** 3, x: 0.004 * shiver(s.t, 2) * clamp(s.k - 2), y: 0.005 * shiver(s.t, 3) * clamp(s.k - 2), rush: 0.3 * Math.exp(-s.seconds * 18) + 0.25 * clamp((s.k - 3.6) / 0.4) ** 2 }) },

  // Everything at once.
  { from: 36, to: 37.5, frame: s => film(15.0 + s.seconds * 2.0, { x: 0.68, y: 0.48, scale: 1.55 + 0.1 * s.u }), lens: s => hold(s, { cut: 0.15, punch: 0.1, shake: 1.8, exposure: 1.45 }) },
  { from: 37.5, to: 38, cam: s => look({ y: 0.9, eye: 0.5, zoom: 0.24 }), lens: s => hold(s, { roll: 0.08 }) },
  { from: 38, to: 39, cam: s => look({ y: 0.7, eye: 0.15, zoom: 0.62 }), lens: s => hold(s, { exposure: 0.72, roll: -0.05 }) },
  { from: 39, to: 40, frame: s => app(7.01 + 1.2 + s.seconds, { ...WHOLE, scale: 1.05 }), lens: s => hold(s, { exposure: 0.72, cut: 0.08, whip: 0.12 }) },
  { from: 40, to: 41, cam: s => look({ y: 0.3, eye: 4.4, zoom: 0.62 }), lens: s => hold(s, { exposure: 0.72, roll: mix(0.35, -0.05, ease(s.u)) }) },
  { from: 41, to: 41.5, cam: s => look({ x: 1.8, y: 0.5, eye: 0.3, zoom: 0.36 }), lens: s => hold(s, { exposure: 0.72, whip: -0.12 }) },
  { from: 41.5, to: 42, cam: s => look({ x: 0.1, y: 0.5, eye: 0.3, zoom: 0.36 }), lens: s => hold(s, { exposure: 0.72, whip: 0.12 }) },
  // The next pattern, typed one step per hit.
  { from: 42, to: 43, frame: s => app(12.60 + s.seconds * 1.4, { ...EDITOR, scale: 4.4 }), lens: s => hold(s, { zoom: 1 + 0.08 * s.u }) },
  { from: 43, to: 44, cam: s => look({ y: 0.4, eye: 0.2, zoom: 0.7, sy: 0.25 }), title: s => ({ from: `type${Math.min(7, Math.floor(s.k * 8))}`, to: `type${Math.min(7, Math.floor(s.k * 8)) + 1}`, morph: ease((s.k * 8) % 1 * 1.5), bead: 0.045, turb: 0.01, lift: 0.6 }), lens: s => hold(s, { exposure: 0.72 }) },
  { from: 44, to: 45, cam: s => look({ y: 0.7, eye: 0.3, zoom: 0.45, sy: 0.25 }), title: steps, lens: s => hold(s, { exposure: 0.72, roll: 0.05 }) },
  { from: 45, to: 46, cam: s => look({ x: 1.4, y: 0.6, eye: 1.0, zoom: 0.34, sy: 0.25 }), title: steps, lens: s => hold(s, { exposure: 0.72, roll: -0.06 }) },
  { from: 46, to: 47, frame: s => film(13.6 + s.seconds * 2, { x: 0.64, y: 0.5, scale: 1.7 }), title: steps, lens: s => hold(s, { exposure: 1.35 }) },
  { from: 47, to: 48, cam: s => look({ y: 0.35, eye: 3.6, zoom: 0.5, sy: 0.25 }), title: steps, lens: s => hold(s, { roll: mix(-0.2, 0.05, ease(s.u)) }) },
  { from: 48, to: 48.75, frame: s => app(13.41 + s.seconds, { ...WHOLE, scale: 1.05 + 0.1 * s.u }), lens: s => hold(s, { cut: 0.08, whip: 0.12 }) },
  { from: 48.75, to: 49.5, cam: s => look({ y: 0.9, eye: 0.4, zoom: 0.26 }), lens: s => hold(s, { roll: 0.08 }) },
  { from: 49.5, to: 50, frame: s => film(15.35 + s.seconds * 2, { x: 0.6, y: 0.4, scale: 1.5 }), lens: s => hold(s, { exposure: 1.4, whip: -0.12 }) },
  { from: 50, to: 50.75, cam: s => look({ y: 0.6, eye: 0.15, zoom: 0.55 }), lens: s => hold(s, { roll: -0.08 }) },
  { from: 50.75, to: 52, cam: s => look({ y: 0.6, eye: 0.3, zoom: mix(0.6, 0.22, swell(s.u)) }), title: s => ({ sheet: mix(-0.6, 1.15, s.u ** 1.4), light: s.u }), lens: s => hold(s, { roll: 0.1 * s.u, zoom: 1 + 0.15 * s.u ** 2 }) },

  // The name comes out of the sheet.
  { from: 52, to: 58, enter: v => { v.at.x = 2.6; v.event(0, 1.4); v.at.x = -1.6; v.event(0, 1.4); v.at.x = 0.5 },
    cam: s => look({ x: 0.5, y: 0.75, eye: 0.7, zoom: 0.95 - 0.05 * s.u, sy: -0.35 }),
    title: s => [
      { from: 'BLOODRAVE', thin: 0.06 * Math.exp(-s.seconds * 9), turb: 0.008 + 0.30 * Math.exp(-s.seconds * 7), balls: spray(7, s.seconds * 0.7, 1.4), bead: 0.055, light: Math.sin(s.seconds * 1.4 - 0.8) },
      { sheet: 3, sheetTop: mix(-0.55, 1.1, s.k * 1.1), light: 0.5 },
    ].slice(0, s.k < 1.1 ? 2 : 1),
    over: (c, s) => {
      const url = 'umi008.github.io/bloodrave', n = Math.floor(clamp((s.k - 1.5) * 18, 0, url.length))
      c.font = "500 60px 'Martian Mono'"
      c.fontStretch = 'semi-condensed'
      c.textBaseline = 'middle'
      const width = c.measureText(url).width, left = 960 - width / 2
      if (!n) return
      c.shadowColor = '#000'
      c.shadowBlur = 24
      c.fillStyle = '#ece3d6'
      c.fillText(url.slice(0, n), left, 910)
      if (n < url.length || s.b % 1 < 0.5) { c.fillStyle = '#e4515a'; c.fillRect(left + c.measureText(url.slice(0, n)).width + 8, 877, 30, 66) }
      c.shadowBlur = 0
    },
    lens: s => ({ ...hold(s, { cut: 0.15, punch: 0.08, shake: 1.6 }), exposure: 1 - swell((s.k - 5.5) / 0.5) }) },
]
