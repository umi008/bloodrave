// Records a clip to share: blood, program, title and sound, composed on a
// 16:9 canvas and saved by MediaRecorder.
import { tokenize } from './editor.js'

const WIDTH = 1280
const HEIGHT = 720
const FPS = 30
const MAX_MS = 60000
const WARM_UP_MS = 1500
const GIVE_UP_MS = 3000   // some drivers may never finish the warm-up
const FORMATS = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]
// Big enough to read on a phone, where the frame is about 390 px wide.
const CODE = { size: 31, line: 44, left: 56, top: 168 }
const COLOURS = {
  keyword: '#e4515a', name: '#fff', sound: '#ece3d6', note: '#fff', number: '#e0ab8d',
  comment: '#a0958b', hit: '#fff', soft: '#e0ab8d', rest: '#a0958b', text: '#ece3d6',
}
const TITLE_FONT = "900 76px 'Big Shoulders', 'Arial Narrow', Impact, sans-serif"
const codeFont = weight => `${weight} ${CODE.size}px 'Martian Mono', ui-monospace, Menlo, monospace`

export function pickFormat(isSupported) {
  const mimeType = FORMATS.find(type => isSupported(type))
  return mimeType ? { mimeType, extension: mimeType.startsWith('video/mp4') ? 'mp4' : 'webm' } : null
}

/** The centred part of a w x h source that has the target's shape: [x, y, width, height]. */
export function coverCrop(w, h, targetW, targetH) {
  const scale = Math.max(targetW / w, targetH / h)
  const width = targetW / scale
  const height = targetH / scale
  return [(w - width) / 2, (h - height) / 2, width, height]
}

const browser = () => ({
  MediaRecorder: globalThis.MediaRecorder,
  createCanvas: () => document.createElement('canvas'),
  now: () => performance.now(),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: id => globalThis.clearInterval(id),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  createURL: blob => URL.createObjectURL(blob),
  revokeURL: url => URL.revokeObjectURL(url),
  download(url, name) {
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
  },
  fonts: globalThis.document?.fonts,
})

/**
 * visuals() and audio() return the current modules (visuals may be null),
 * source is the blood canvas, program() gives {value, firstLine}.
 * onState gets {recording, seconds, extension}; onSaved gets the file name, or null if nothing was captured.
 */
export function createRecorder({ visuals, source, audio, program, onState, onSaved, env = browser() }) {
  const format = env.MediaRecorder && env.createCanvas().captureStream
    ? pickFormat(type => env.MediaRecorder.isTypeSupported(type))
    : null
  let clip = null
  let wanted = false
  let lines = []
  let text = null

  function canvas() {
    const element = env.createCanvas()
    element.width = WIDTH
    element.height = HEIGHT
    return [element, element.getContext('2d')]
  }

  function draw(ctx, blood) {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    ctx.drawImage(blood, 0, 0)
    // Darkness behind the code that leaves the right side clear.
    const shade = ctx.createLinearGradient(0, 0, WIDTH, 0)
    shade.addColorStop(0, 'rgba(0,0,0,.8)')
    shade.addColorStop(0.4, 'rgba(0,0,0,.55)')
    shade.addColorStop(0.8, 'rgba(0,0,0,0)')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, WIDTH, HEIGHT)

    ctx.textBaseline = 'alphabetic'
    ctx.font = TITLE_FONT
    ctx.fontStretch = 'normal'
    ctx.fillStyle = '#fff'
    ctx.fillText('BLOODRAVE', CODE.left, 104)

    const { value, firstLine } = program()
    if (value !== text) lines = (text = value).split('\n')
    ctx.fontStretch = 'semi-condensed'
    const end = Math.min(lines.length, firstLine + Math.floor((HEIGHT - CODE.top) / CODE.line) + 1)
    for (let i = firstLine; i < end; i++) {
      const y = CODE.top + (i - firstLine) * CODE.line
      let x = CODE.left
      for (const { type, text: word } of tokenize(lines[i])) {
        ctx.font = codeFont(400)
        const width = ctx.measureText(word).width
        if (type !== 'space') {
          ctx.fillStyle = COLOURS[type]
          ctx.fillText(word, x, y)
          if (type === 'name') {
            ctx.fillStyle = '#8a0712'
            ctx.fillRect(x, y + 8, width, 4)
          }
        }
        x += width
        if (x > WIDTH) break
      }
    }
  }

  let warm = null
  /** The first use of the video encoder stalls for about a second, so spend that on a clip nobody keeps. */
  function prepare() {
    if (!format) return Promise.resolve()
    return warm ??= new Promise(resolve => {
      const [out, ctx] = canvas()
      const stream = out.captureStream(FPS)
      const timer = env.setInterval(() => ctx.fillRect(0, 0, WIDTH, HEIGHT), 1000 / FPS)
      const release = () => {
        env.clearInterval(timer)
        for (const track of stream.getTracks()) track.stop()
        resolve()
      }
      try {
        const recorder = new env.MediaRecorder(stream, { mimeType: format.mimeType })
        recorder.ondataavailable = () => {}
        recorder.onstop = release
        recorder.start()
        env.setTimeout(() => (recorder.state === 'inactive' ? release() : recorder.stop()), WARM_UP_MS)
        env.setTimeout(release, GIVE_UP_MS)
      } catch {
        release()
      }
    }).catch(() => {})
  }

  async function start() {
    if (!format || clip || wanted) return false
    wanted = true
    await Promise.all([TITLE_FONT, codeFont(400)].map(font => env.fonts?.load(font))).catch(() => {})
    if (!wanted) return false

    const [out, ctx] = canvas()
    const [blood, bloodContext] = canvas()
    const view = visuals()
    const previous = view?.onFrame ?? null
    let copied = -Infinity
    // The WebGL buffer is only readable right after the visuals have drawn.
    const copy = () => {
      previous?.()
      if (env.now() - copied < 1000 / FPS - 4 || !source.width || !source.height) return
      copied = env.now()
      bloodContext.drawImage(source, ...coverCrop(source.width, source.height, WIDTH, HEIGHT), 0, 0, WIDTH, HEIGHT)
    }

    let stream = null
    let recorder = null
    try {
      draw(ctx, blood)
      stream = out.captureStream(FPS)
      // Clones: ending a track of the engine's own stream would mute later clips.
      for (const track of audio()?.captureStream()?.getAudioTracks() ?? []) stream.addTrack(track.clone())
      recorder = new env.MediaRecorder(stream, {
        mimeType: format.mimeType, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000,
      })
      const chunks = []
      recorder.ondataavailable = event => chunks.push(event.data)
      recorder.onstop = () => {
        for (const track of stream.getTracks()) track.stop()
        const blob = new Blob(chunks, { type: format.mimeType })
        if (!blob.size) return onSaved(null)
        const url = env.createURL(blob)
        const stamp = new Date().toISOString().slice(0, 19).replace(/\D/g, '')
        const name = `bloodrave-${stamp}.${format.extension}`
        env.download(url, name)
        env.setTimeout(() => env.revokeURL(url), 10000)
        onSaved(name)
      }
      recorder.onerror = () => stop()
      recorder.start()
    } catch (error) {
      wanted = false
      for (const track of stream?.getTracks() ?? []) track.stop()
      throw error
    }

    if (view) view.onFrame = copy
    const started = env.now()
    let seconds = 0
    const timer = env.setInterval(() => {
      const elapsed = env.now() - started
      if (elapsed >= MAX_MS) return stop()
      draw(ctx, blood)
      if (Math.floor(elapsed / 1000) !== seconds) {
        seconds = Math.floor(elapsed / 1000)
        onState({ recording: true, seconds, extension: format.extension })
      }
    }, 1000 / FPS)
    clip = { recorder, timer, view, previous }
    onState({ recording: true, seconds, extension: format.extension })
    return true
  }

  function stop() {
    wanted = false
    if (!clip) return
    const { recorder, timer, view, previous } = clip
    clip = null
    env.clearInterval(timer)
    if (view) view.onFrame = previous
    if (recorder.state !== 'inactive') recorder.stop()
    onState({ recording: false, seconds: 0, extension: format.extension })
  }

  return {
    get supported() { return format !== null },
    get recording() { return clip !== null },
    prepare,
    start,
    stop,
  }
}
