// Starter programs. The first is what a new visitor sees, so it teaches the syntax.
// `group` is the heading in the picker.

// Expands 'c4:0.5 -:1 c4+e4:2' to play and sleep lines. A dash is a rest.
const notes = line => line.trim().split(/\s+/).map(step => {
  const [pitch, beats] = step.split(':')
  return `${pitch === '-' ? '' : `  play ${pitch.replaceAll('+', ' ')}\n`}  sleep ${beats}`
}).join('\n')

const FOUR = `loop kick
  sample kick
  sleep 1

loop clap
  sleep 1
  sample clap 0.7
  sleep 1

loop hats
  sleep 0.5
  sample open 0.5
  sleep 0.5`

export const examples = [
  {
    id: 'first-blood',
    name: 'First blood',
    group: 'Originals',
    source: `# Press Ctrl+Enter, then change anything.
tempo 128            # beats per minute

loop drums           # each loop repeats on its own
  sample kick
  sleep 0.5
  sample hat 0.6
  sleep 0.5

loop bass
  synth bass
  play c2
  sleep 0.75         # beats
  play c2
  sleep 0.75
  play eb2
  sleep 0.5

loop melody
  synth pluck
  play g4
  sleep 1.5
  play f4
  sleep 0.5
  play eb4 c5        # two notes make a chord
  sleep 2
`,
  },
  {
    id: 'arterial',
    name: 'Arterial',
    group: 'Originals',
    source: `# Four on the floor with a rolling low end.
tempo 140

loop kick
  sample kick 1.2
  sleep 1

loop backbeat
  sleep 1
  sample clap 0.8
  sleep 1

loop hats
  sample hat 0.35
  sleep 0.25
  sample hat 0.25
  sleep 0.25
  sample open 0.6
  sleep 0.25
  sample hat 0.25
  sleep 0.25

loop roll            # silent on the kick, loud between
  synth bass
  sleep 0.25
  play f1
  sleep 0.25
  play f1
  sleep 0.25
  play f2
  sleep 0.25

loop acid            # six beats against the four above
  synth lead
  play f3
  sleep 0.75
  play ab3
  sleep 0.75
  play c4
  sleep 0.5
  play f3
  sleep 0.75
  play eb4
  sleep 0.75
  play b3
  sleep 0.5
  sleep 2
`,
  },
  {
    id: 'coagulate',
    name: 'Coagulate',
    group: 'Originals',
    source: `# Slow and thick.
tempo 118

loop drums
  sample kick 1.3
  sleep 0.75
  sample kick 0.7
  sleep 0.25
  sample snare
  sleep 1
  sample rim 0.5
  sleep 0.5
  sample kick
  sleep 0.5
  sample snare
  sleep 1

loop drip            # three beats, so it drifts
  sample hat 0.4
  sleep 0.75
  sample rim 0.3
  sleep 2.25

loop floor
  synth bass
  play d1
  sleep 2.5
  play d1
  sleep 0.5
  play f1
  sleep 1
  play bb0
  sleep 3
  play c1
  sleep 1

loop choir
  synth lead
  play d3 f3 a3
  sleep 4
  play bb2 d3 f3
  sleep 4
`,
  },
  {
    id: 'red-line',
    name: 'Red line',
    group: 'Originals',
    source: `# Peak time.
tempo 150

loop kick
  sample kick 1.4
  sleep 1

loop clap
  sleep 1
  sample clap
  sleep 0.75
  sample snare 0.4
  sleep 0.25

loop hats
  sleep 0.5
  sample open 0.7
  sleep 0.5

loop grind           # one and a half beats, three against two
  synth bass
  play e1
  sleep 0.5
  play e2
  sleep 0.25
  play e1
  sleep 0.5
  play g1
  sleep 0.25

loop siren
  synth lead
  play e4
  sleep 0.75
  play f4
  sleep 0.75
  play e4
  sleep 0.5
  play b3
  sleep 2

loop sparks
  synth pluck
  play e5
  sleep 0.75
  play b4
  sleep 0.75
  play g4
  sleep 0.75
  play f5
  sleep 0.75
`,
  },
  {
    id: 'transfusion',
    name: 'Transfusion',
    group: 'Originals',
    source: `# Drum and bass.
tempo 172

loop break
  sample kick 1.2
  sleep 1
  sample snare
  sleep 0.75
  sample snare 0.3
  sleep 0.75
  sample kick
  sleep 0.5
  sample snare
  sleep 0.75
  sample rim 0.4
  sleep 0.25

loop hats
  sample hat 0.4
  sleep 0.5

loop reese
  synth bass
  play f1
  sleep 3
  play ab1
  sleep 1
  play eb1
  sleep 3
  play c1
  sleep 1

loop drops
  synth pluck
  play c5
  sleep 0.75
  play ab4
  sleep 0.75
  play f4
  sleep 1.5
  play eb5
  sleep 3
`,
  },
  {
    id: 'slow-pulse',
    name: 'Slow pulse',
    group: 'Originals',
    source: `# Almost still. Watch the threads.
tempo 84

loop heart
  sample kick
  sleep 0.5
  sample kick 0.5
  sleep 3.5

loop floor
  synth bass
  play a1
  sleep 8
  play f1
  sleep 8

loop air
  synth lead
  play a3 c4 e4
  sleep 8
  play f3 a3 c4
  sleep 8

loop drip            # five beats against four
  synth pluck
  play e5
  sleep 1.5
  play b4
  sleep 1
  play c5
  sleep 2.5
`,
  },
  {
    id: 'step-by-step',
    name: 'Step by step',
    group: 'Originals',
    source: `# x hits, o hits softly, . waits. Each step is 1/4 beat.
tempo 132

loop kick
  beat kick x...x...x...x.o.

loop clap
  beat clap ....x.......x..o

loop hats
  beat hat o.xoo.xoo.xoo.xo

loop rim
  beat rim ...o..o. 1/2     # steps can be longer

loop bass
  synth bass
  sleep 0.5
  play a1
  sleep 0.5
  play a1
  sleep 0.25
  play c2
  sleep 0.75
  play g1
  sleep 2

loop lead
  synth pluck
  play a4 e5
  sleep 1.5
  play g4
  sleep 1.5
  play c5
  sleep 1
  play e4 b4
  sleep 4
`,
  },
  {
    id: 'mountain-king',
    name: 'In the Hall of the Mountain King',
    group: 'Classics',
    source: `# In the Hall of the Mountain King
# Edvard Grieg, 1875. Public domain.
tempo 140            # raise it, little by little

${FOUR}

loop bass
  synth bass
${notes(`${'b1:1 f#2:1 '.repeat(6)} d2:1 a2:1 d2:1 a2:1`)}

loop king
  synth pluck
${notes(`b3:0.5 c#4:0.5 d4:0.5 e4:0.5 f#4:0.5 d4:0.5 f#4:1
  f4:0.5 c#4:0.5 f4:1 e4:0.5 c4:0.5 e4:1
  b3:0.5 c#4:0.5 d4:0.5 e4:0.5 f#4:0.5 d4:0.5 f#4:0.5 b4:0.5
  a4:0.5 f#4:0.5 d4:0.5 f#4:0.5 a4:2`)}
`,
  },
  {
    id: 'toccata',
    name: 'Toccata in D minor',
    group: 'Classics',
    source: `# Toccata and Fugue in D minor
# Attributed to J. S. Bach, early 1700s. Public domain.
tempo 126

${FOUR}

loop pedal
  synth bass
  sleep 0.5
  play d1
  sleep 0.5

loop organ
  synth lead
${notes(`a4+a5:0.25 g4+g5:0.25 a4+a5:3
  g4+g5:0.25 f4+f5:0.25 e4+e5:0.25 d4+d5:0.25 c#4+c#5:0.5 d4+d5:3
  a3+a4:0.25 g3+g4:0.25 a3+a4:2 e3+e4:0.5 f3+f4:0.5 c#3+c#4:0.5 d3+d4:4
  a3:0.25 g3:0.25 a3:3 g3:0.25 f3:0.25 e3:0.25 d3:0.25 c#3:0.5 d3:3
  c#3+e3+g3+bb3+c#4:4 d3+f#3+a3+d4:4`)}
`,
  },
  {
    id: 'dies-irae',
    name: 'Dies irae',
    group: 'Classics',
    source: `# Dies irae
# Gregorian chant, 1200s. Public domain.
tempo 132

${FOUR}

loop bass
  synth bass
  sleep 0.5
  play d1
  sleep 0.25
  play d1
  sleep 0.25

loop chant
  synth lead
${notes(`f3+f4:1 e3+e4:1 f3+f4:1 d3+d4:1 e3+e4:1 c3+c4:1 d3+d4:2
  f3+f4:1 f3+f4:1 g3+g4:1 f3+f4:1 e3+e4:1 d3+d4:1 c3+c4:1 e3+e4:1
  f3+f4:1 e3+e4:1 d3+d4:2 -:4`)}
`,
  },
  {
    id: 'korobeiniki',
    name: 'Korobeiniki',
    group: 'Classics',
    source: `# Korobeiniki
# Russian folk song, 1800s. Public domain.
tempo 148

${FOUR}

loop bass
  synth bass
${notes(['e1 e2', 'a1 a2', 'e1 e2', 'a1 a2', 'd1 d2', 'c1 c2', 'e1 e2', 'a1 a2'].map(bar => {
    const [low, high] = bar.split(' ')
    return `${low}:0.5 ${high}:0.5 `.repeat(4)
  }).join(''))}

loop peddler
  synth pluck
${notes(`e5:1 b4:0.5 c5:0.5 d5:1 c5:0.5 b4:0.5 a4:1 a4:0.5 c5:0.5 e5:1 d5:0.5 c5:0.5
  b4:1.5 c5:0.5 d5:1 e5:1 c5:1 a4:1 a4:2
  -:0.5 d5:1 f5:0.5 a5:1 g5:0.5 f5:0.5 e5:1.5 c5:0.5 e5:1 d5:0.5 c5:0.5
  b4:1 b4:0.5 c5:0.5 d5:1 e5:1 c5:1 a4:1 a4:2`)}
`,
  },
  {
    id: 'fur-elise',
    name: 'Für Elise',
    group: 'Classics',
    source: `# Für Elise
# Ludwig van Beethoven, 1810. Public domain.
tempo 124

${FOUR}

loop bass            # three bars long
  synth bass
${notes('-:1 a1:3 a1:3 e1:3 a1:2')}

loop elise
  synth pluck
${notes(`e5:0.5 d#5:0.5 e5:0.5 d#5:0.5 e5:0.5 b4:0.5 d5:0.5 c5:0.5
  a4:1.5 c4:0.5 e4:0.5 a4:0.5 b4:1.5 e4:0.5 g#4:0.5 b4:0.5 c5:1.5 e4:0.5`)}
`,
  },
  {
    id: 'swan-lake',
    name: 'Swan Lake',
    group: 'Classics',
    source: `# Swan Lake, the swan theme
# Pyotr Ilyich Tchaikovsky, 1876. Public domain.
tempo 120

${FOUR}

loop bass
  synth bass
${notes('b1:4 b1:4 g1:4 b1:4')}

loop water
  synth pluck
${notes('b3:0.5 d4:0.5 f#4:0.5 d4:0.5')}

loop swan
  synth lead
${notes(`f#5:2 b4:0.5 c#5:0.5 d5:0.5 e5:0.5 f#5:1.5 d5:0.5 f#5:1.5 d5:0.5
  f#5:1.5 b4:0.5 d5:0.5 b4:0.5 g4:0.5 d5:0.5 b4:4`)}
`,
  },
  {
    id: 'fate',
    name: 'Fifth Symphony',
    group: 'Classics',
    source: `# Symphony No. 5
# Ludwig van Beethoven, 1808. Public domain.
tempo 136

${FOUR}

loop bass
  synth bass
${notes('-:4 c1:4 -:4 g1:4 c1:8 g1:8')}

loop fate
  synth lead
${notes(`-:2.5 g3+g4:0.5 g3+g4:0.5 g3+g4:0.5 eb3+eb4:4
  -:2.5 f3+f4:0.5 f3+f4:0.5 f3+f4:0.5 d3+d4:4
  -:0.5 g4:0.5 g4:0.5 g4:0.5 eb4:0.5 ab4:0.5 ab4:0.5 ab4:0.5 g4:0.5 eb5:0.5 eb5:0.5 eb5:0.5 c5:2
  -:0.5 g4:0.5 g4:0.5 g4:0.5 d4:0.5 ab4:0.5 ab4:0.5 ab4:0.5 g4:0.5 f5:0.5 f5:0.5 f5:0.5 d5:2`)}
`,
  },
]
