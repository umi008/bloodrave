import { createEditor } from './editor.js'
import { examples } from './examples.js'

const DRAFT = 'bloodrave.draft'
const APPLY_DELAY = 300
const BAR = 8
const $ = id => document.getElementById(id)

const playButton = $('play')
const status = $('status')
const picker = $('examples')
const shareButton = $('share')
const linkPanel = $('link-panel')
const linkField = $('link')

let audio = null
let visuals = null
let logo = null
let share = null
let playing = false
let starting = false
let pending = false
let problem = null      // the rejected program's message, or null
let sent = null         // last source the engine accepted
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
  const mine = ++request
  const result = await audio.load(source)
  if (mine !== request) return false
  if (result.ok) {
    if (playing && source !== sent) pending = true
    sent = source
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
      visuals?.setPlaying(true)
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

function saveDraft(source) {
  try { localStorage.setItem(DRAFT, source) } catch { /* private mode or full: keep going */ }
}

function readDraft() {
  try { return localStorage.getItem(DRAFT) } catch { return null }
}

function changed(source) {
  saveDraft(source)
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
  problem = null
  show()
  if (playing) run()
}

async function fromAddress() {
  const fragment = location.hash.slice(1)
  if (!fragment) return null
  const source = await share?.decodeProgram(fragment).catch(() => null)
  if (source == null) {
    notice(share ? 'That link is broken, so here is the default program.' : 'Links cannot be read right now.', 'about-link')
  }
  return source ?? examples[0].source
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
  notice('The link could not be made.')
}))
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
  saveDraft(example.source)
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
  const [shareModule, audioModule, visualsModule, logoModule] = await Promise.all([
    optional('./share.js', 'Sharing is not available right now.'),
    optional('./audio/client.js', 'Audio could not load. You can still edit and share.'),
    optional('./visuals/index.js', 'Visuals could not load. Sound and editing still work.'),
    optional('./visuals/logo.js'),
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
    visuals?.setPlaying(false)
    notice(`The audio engine stopped: ${detail.message}. Reload to start it again.`)
    show()
  })
  audio?.addEventListener('bar', ({ detail }) => {
    visuals?.event(BAR, detail.applied ? 1 : 0, 0)
    if (!detail.applied) return
    pending = false
    show()
  })

  editor.set(await fromAddress() ?? readDraft() ?? examples[0].source)
  for (const control of [playButton, shareButton, picker]) control.disabled = false
  show()
}

boot()
