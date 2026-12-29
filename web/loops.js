// What the page needs to know about a program, read with the parser's line
// rules (engine/lang.blood): a keyword at column 0, `#` only at a word start.
const LOOP = /(?<![^\n])loop[ \t\r]+([^ \t\r\n#][^ \t\r\n]*)/g
const TEMPO = /(?<![^\n])tempo[ \t\r]+([^ \t\r\n#][^ \t\r\n]*)/g
const MAX_LOOPS = 16

export const loopNames = source => Array.from(source.matchAll(LOOP), m => m[1]).slice(0, MAX_LOOPS)

/** The engine's mute mask: bit i is the i-th loop in source order. */
export const muteMask = (names, muted) =>
  names.reduce((mask, name, i) => (muted.has(name) ? (mask | 1 << i) >>> 0 : mask), 0)

export function tempoOf(source) {
  let tempo = 120
  for (const [, word] of source.matchAll(TEMPO)) {
    const [top, bottom = 1] = word.split('/').map(Number)
    const bpm = top / bottom
    if (bpm >= 40 && bpm <= 240) tempo = bpm
  }
  return tempo
}
