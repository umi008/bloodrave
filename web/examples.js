// Starter programs. The first is what a new visitor sees, so it teaches the syntax.
export const examples = [
  {
    id: 'first-blood',
    name: 'First blood',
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
]
