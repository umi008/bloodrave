import { createDrafts, createEditor } from './editor.js'
import { examples } from './examples.js'
import { loopNames, muteMask, tempoOf } from './loops.js'

const APPLY_DELAY = 300
const BAR = 8
const $ = id => document.getElementById(id)

const playButton = $('play')
const status = $('status')
const picker = $('examples')
const shareButton = $('share')
const linkPanel = $('link-panel')
const linkField = $('link')
const restoreButton = $('restore')
const recordButton = $('record')
const loopRow = $('loops')
const beats = [...$('beats').children]
const muted = new Set()   // loop names; kept out of the link and the draft
// Reading `localStorage` itself can throw when storage is blocked.
const drafts = createDrafts({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: key => localStorage.removeItem(key),
})

let audio = null
let visuals = null
let logo = null
let share = null
let playing = false
let starting = false
let pending = false
let problem = null      // the rejected program's message, or null
let sent = null         // last source the engine accepted
let sentMask = 0        // and the mute mask that went with it
let recorder = null
let tempo = 120
let beatTimers = []
let request = 0         // newest load wins
let timer = 0

// System problems, kept apart from the transport status. Link notices go away on the next edit.
function notice(message, className = '') {
  const line = document.createElement('p')
  line.className = className
  line.textContent = message
  $('notices').append(line)
}

const dropLinkNotices = () => document.querySelectorAll('#notices .about-link').forEach(n => n.remove())

function show() {
  document.body.classList.toggle('playing', playing)
  playButton.textContent = playing ? 'Stop' : 'Play'
  const state = starting ? 'starting' : problem ? 'error' : pending ? 'pending' : playing ? 'playing' : 'stopped'
  status.dataset.state = state
  const text = {
    starting: 'Starting audio',
    error: problem && `${problem}${playing ? '. Still playing the last good version.' : ''}`,
    pending: 'Changes land on the next bar',
    playing: 'Playing',
    stopped: 'Stopped',
  }[state]
  // Rewriting the same text would make screen readers repeat it.
  if (status.textContent !== text) status.textContent = text
}

function reject({ line, column, message }) {
  pending = false
  problem = line ? `Line ${line}, column ${column}: ${message}` : message
  editor.markError(line || null)
  if (line && document.activeElement !== $('code')) editor.reveal(line)
}

/** Send the editor's program to the engine. Resolves true when it was accepted. */
async function load() {
  clearTimeout(timer)
  const source = editor.value
  const mask = muteMask(loopNames(source), muted)
  const mine = ++request
  const result = await audio.load(source, mask)
  if (mine !== request) return false
  if (result.ok) {
    if (playing && (source !== sent || mask !== sentMask)) pending = true
    sent = source
    sentMask = mask
    problem = null
    editor.markError(null)
  } else reject(result)
  show()
  return result.ok
}

async function play() {
  if (playing || starting) return
  if (!audio) {
    notice('Audio is not available in this browser. You can still edit and share.')
    return
  }
  starting = true
  show()
  try {
    await audio.start()
    if (starting && await load() && starting) {
      audio.play()
      playing = true
      tempo = tempoOf(sent)
      visuals?.setPlaying(true)
      recorder?.prepare()   // so that Record starts at once later
      // A loop was muted or unmuted while starting.
      if (muteMask(loopNames(editor.value), muted) !== sentMask) run()
    }
  } catch (error) {
    console.warn(error)
    problem = `Audio could not start: ${error.message}. Press Play to try again`
  }
  starting = false
  show()
}

function stop() {
  clearTimeout(timer)
  starting = false
  recorder?.stop()
  countBeats(0)
  if (playing) audio.stop()
  playing = pending = false
  visuals?.setPlaying(false)
  show()
}

async function run() {
  if (!playing) return play()
  try {
    await load()
  } catch (error) {
    console.warn(error)
    reject({ message: `The audio engine did not answer: ${error.message}` })
    show()
  }
}

// Fill the four dots from a bar line, one per beat.
function countBeats(filled) {
  beatTimers.forEach(clearTimeout)
  beatTimers = []
  const fill = count => beats.forEach((dot, i) => dot.classList.toggle('on', i < count))
  fill(filled)
  if (!filled) return
  for (let beat = 2; beat <= beats.length; beat++) {
    beatTimers.push(setTimeout(fill, (beat - 1) * 60000 / tempo, beat))
  }
}

function showLoops() {
  const names = [...new Set(loopNames(editor.value))]
  const shown = [...loopRow.children].map(button => button.dataset.loop)
  if (names.join(' ') !== shown.join(' ')) {
    const focused = loopRow.contains(document.activeElement) ? document.activeElement.dataset.loop : null
    loopRow.replaceChildren(...names.map(name => {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.loop = button.textContent = name
      button.setAttribute('aria-label', `Mute ${name}`)
      return button
    }))
    ;[...loopRow.children].find(button => button.dataset.loop === focused)?.focus()
  }
  for (const button of loopRow.children) button.setAttribute('aria-pressed', muted.has(button.dataset.loop))
}

// Apply a mute now, even when the edited program does not parse.
async function remix() {
  if (!playing) return
  await run()
  if (!playing || !problem || !sent) return
  const mask = muteMask(loopNames(sent), muted)
  if ((await audio.load(sent, mask)).ok && mask !== sentMask) {
    sentMask = mask
    pending = true
    show()
  }
}

const showRestore = () => { restoreButton.hidden = drafts.restorable(editor.value) === null }

function touch(x, y, strength) {
  const box = $('visuals').getBoundingClientRect()
  if (box.width && box.height) visuals?.touch?.((x - box.left) / box.width, (y - box.top) / box.height, strength)
}

function changed(source) {
  drafts.save(source)
  showRestore()
  showLoops()
  const { x, y } = editor.caret()
  touch(x, y, 0.4)
  dropLinkNotices()
  // Once edited, the address no longer describes this program, so a reload must take the draft.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  linkPanel.hidden = true
  clearTimeout(timer)
  if (playing) timer = setTimeout(run, APPLY_DELAY)
  else if (problem) {
    problem = null
    editor.markError(null)
    show()
  }
}

const editor = createEditor({
  textarea: $('code'),
  highlight: $('highlight'),
  gutter: $('gutter'),
  onInput: changed,
})

function replaceProgram(source, options) {
  editor.set(source, options)
  muted.clear()
  showLoops()
  showRestore()
  problem = null
  show()
  if (playing) run()
}

async function fromAddress() {
  const fragment = location.hash.slice(1)
  if (!fragment) return null
  const source = await share?.decodeProgram(fragment).catch(() => null)
  if (source == null) {
    notice(share ? 'That link is broken, so your program was left as it was.' : 'Links cannot be read right now.', 'about-link')
  } else drafts.shared(source)
  return source ?? null
}

let labelTimer = 0
function said(announcement, label) {
  clearTimeout(labelTimer)
  shareButton.textContent = label
  $('said').textContent = announcement
  if (announcement) labelTimer = setTimeout(() => said('', 'Share'), 2500)
}

async function copyLink() {
  if (!share) return notice('Sharing is not available right now. Copy the program text instead.')
  const fragment = await share.encodeProgram(editor.value)
  history.replaceState(null, '', '#' + fragment)
  try {
    await navigator.clipboard.writeText(location.href)
    linkPanel.hidden = true
    said('Link copied', 'Copied')
  } catch {
    said('', 'Share')
    linkPanel.hidden = false
    linkField.value = location.href
    linkField.focus()
    linkField.select()
  }
}

playButton.addEventListener('click', () => (playing || starting ? stop() : play()))
shareButton.addEventListener('click', () => copyLink().catch(error => {
  console.warn(error)
  dropLinkNotices()
  notice(error.name === 'RangeError' ? error.message : 'The link could not be made.', 'about-link')
}))
restoreButton.addEventListener('click', () => {
  const source = drafts.restore()
  if (source === null) return
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
  replaceProgram(source, { undoable: matchMedia('(pointer: fine)').matches })
  $('code').focus({ preventScroll: true })
})
loopRow.addEventListener('click', event => {
  const name = event.target.closest('button')?.dataset.loop
  if (!name) return
  if (!muted.delete(name)) muted.add(name)
  showLoops()
  remix().catch(error => console.warn(error))
})
recordButton.addEventListener('click', async () => {
  if (recorder.recording) return recorder.stop()
  dropLinkNotices()
  recordButton.disabled = true
  recordButton.textContent = 'Starting'
  try {
    if (!playing) await play()
    const could = playing
    if (playing) await recorder.prepare()
    if (playing) await recorder.start()
    if (could && !recorder.recording) notice('No clip was made: the music stopped before recording began. Press Record again.', 'about-link')
  } catch (error) {
    console.warn(error)
    notice('The clip could not be recorded.')
  }
  if (!recorder.recording) recordButton.textContent = 'Record'
  recordButton.disabled = false
})
let touched = 0
addEventListener('pointermove', event => {
  if (event.timeStamp - touched < 40) return
  touched = event.timeStamp
  touch(event.clientX, event.clientY, 0.25)
}, { passive: true })
addEventListener('pointerdown', event => touch(event.clientX, event.clientY, 0.8), { passive: true })
$('link-close').addEventListener('click', () => {
  linkPanel.hidden = true
  shareButton.focus()
})

for (const { id, name, group } of examples) {
  let heading = [...picker.children].find(e => e.label === group && e.tagName === 'OPTGROUP')
  if (!heading) {
    heading = document.createElement('optgroup')
    heading.label = group
    picker.append(heading)
  }
  heading.append(new Option(name, id))
}
picker.addEventListener('change', () => {
  const example = examples.find(e => e.id === picker.value)
  picker.value = ''
  if (!example) return
  // Keep undo on keyboard devices; on touch, focusing would pop up the keyboard.
  replaceProgram(example.source, { undoable: matchMedia('(pointer: fine)').matches })
  drafts.save(example.source)
  showRestore()
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
})

addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.repeat) return
  if (event.key === 'Enter') {
    event.preventDefault()
    run()
  } else if (event.key === '.') {
    event.preventDefault()
    stop()
  }
})

addEventListener('hashchange', async () => {
  const source = await fromAddress()
  if (source != null) replaceProgram(source, { undoable: true })
})

// Every module below is optional: a failure turns off one feature, not the page.
async function boot() {
  const optional = (path, message) => import(path).catch(error => {
    console.warn(error)
    if (message) notice(message)
    return null
  })
  const [shareModule, audioModule, visualsModule, logoModule, recorderModule] = await Promise.all([
    optional('./share.js', 'Sharing is not available right now.'),
    optional('./audio/client.js', 'Audio could not load. You can still edit and share.'),
    optional('./visuals/index.js', 'Visuals could not load. Sound and editing still work.'),
    optional('./visuals/logo.js'),
    optional('./recorder.js'),
  ])
  share = shareModule

  try {
    visuals = visualsModule?.createVisuals($('visuals')) ?? null
  } catch (error) {
    console.warn(error)
    notice('Visuals need WebGL2, which is missing or failed here. Sound and editing still work.')
  }
  try {
    logo = logoModule?.createLogo($('logo')) ?? null
  } catch (error) {
    console.warn(error)
  }
  document.body.classList.toggle('no-logo', !logo)

  try {
    if (audioModule) audio = new audioModule.AudioClient()
  } catch (error) {
    console.warn(error)
    notice('Audio is not available here. You can still edit and share.')
  }
  audio?.addEventListener('note', ({ detail: { kind, velocity, midi } }) => {
    visuals?.event(kind, velocity, midi)
    logo?.event(kind, velocity)
  })
  audio?.addEventListener('levels', ({ detail }) => {
    visuals?.levels(detail)
    logo?.levels(detail)
  })
  audio?.addEventListener('fatal', ({ detail }) => {
    playing = pending = false
    recorder?.stop()
    countBeats(0)
    visuals?.setPlaying(false)
    notice(`The audio engine stopped: ${detail.message}. Reload to start it again.`)
    show()
  })
  audio?.addEventListener('bar', ({ detail }) => {
    visuals?.event(BAR, detail.applied ? 1 : 0, 0)
    if (detail.applied) tempo = tempoOf(sent)
    countBeats(1)
    if (!detail.applied) return
    pending = false
    show()
  })

  const linked = await fromAddress()
  editor.set(linked ?? drafts.read() ?? examples[0].source)
  showLoops()
  showRestore()

  recorder = audio && recorderModule?.createRecorder({
    visuals: () => visuals,
    source: $('visuals'),
    audio: () => audio,
    program: () => ({ value: editor.value, firstLine: editor.firstLine }),
    onState({ recording, seconds, extension }) {
      recordButton.textContent = recording ? `Save clip 0:${String(seconds).padStart(2, '0')}` : 'Record'
      recordButton.classList.toggle('recording', recording)
      if (recording && $('said').textContent !== 'Recording') $('said').textContent = 'Recording'
      if (recording && seconds === 0 && extension === 'webm') {
        notice('This browser can only record WebM, which X may not accept.', 'about-link')
      }
    },
    onSaved(name) {
      $('said').textContent = ''
      notice(name ? `Clip saved in your downloads: ${name}` : 'The clip came out empty. Press Record again.', 'about-link')
    },
  })
  recordButton.hidden = !recorder?.supported

  for (const control of [playButton, shareButton, picker, recordButton]) control.disabled = false
  show()
}

boot()
