// Steps the app's visuals on a clock of its own, so every frame is rendered however long it takes.
let now = 1000
let queue = []
performance.now = () => now
window.requestAnimationFrame = callback => queue.push(callback)
window.cancelAnimationFrame = () => {}

const { createVisuals } = await import('/web/visuals/index.js')
const { createLiquid } = await import('./liquid.js')
const { createLens } = await import('./lens.js')
const { shots, words } = await import('./shots.js')

const BEAT = 0.4
const events = await (await fetch('/out/events.json')).json()
await Promise.all(['900 100px "Big Shoulders"', '800 100px "Martian Mono"', '500 100px "Martian Mono"'].map(font => document.fonts.load(font)))

window.film = async ({ width, height, fps, from, to, stills }) => {
  const canvas = document.body.appendChild(Object.assign(document.createElement('canvas'), { width, height }))
  canvas.style.cssText = `width:${width}px;height:${height}px`
  const visuals = createVisuals(canvas)
  visuals.setPlaying(true)
  const debug = canvas.getContext('webgl2').getExtension('WEBGL_debug_renderer_info')
  console.log(canvas.getContext('webgl2').getParameter(debug.UNMASKED_RENDERER_WEBGL))
  const liquid = createLiquid(width, height)
  words(liquid)
  const stage = new OffscreenCanvas(width, height)
  const c = stage.getContext('2d', { alpha: false })
  const lens = createLens(new OffscreenCanvas(width, height))
  const load = path => fetch(`/out/${path}.jpg`).then(response => response.blob()).then(createImageBitmap)
  const ahead = new Map()
  // Recorded frames come one after another: the next few are requested early.
  const image = path => {
    const [, folder, number] = path.match(/(.+\/)(\d+)$/)
    for (let i = 0; i < 6; i++) {
      const next = folder + String(Number(number) + i).padStart(4, '0')
      if (!ahead.has(next)) ahead.set(next, load(next).catch(() => null))
    }
    const wanted = ahead.get(path)
    for (const [key, picture] of ahead) {
      if (key >= path && key.startsWith(folder)) continue
      ahead.delete(key)
      picture.then(p => p?.close())
    }
    return wanted
  }
  const sending = []
  let sent = 0
  const send = async n => (await fetch(`/frame?n=${n}`, { method: 'POST', body: await lens.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.98 }) })).arrayBuffer()

  const step = (dt) => {
    now += dt * 1000
    const due = queue
    queue = []
    for (const callback of due) callback(now)
  }
  const last = (t, kinds) => events.findLast(e => e[0] <= t + 1e-6 && kinds.includes(e[1]))
  const hit = (t, kinds, rate) => { const e = last(t, kinds); return e ? Math.min(1.2, e[2]) * Math.exp((e[0] - t) * rate) : 0 }

  let current = null
  let marks = []
  const dt = 1 / fps
  const first = Math.round(from * BEAT * fps), end = Math.round(to * BEAT * fps)
  const wanted = stills.map(b => Math.round(b * BEAT * fps))
  const lastFrame = wanted.length ? Math.max(...wanted) : end - 1
  for (let frame = wanted.length ? 0 : first; frame <= lastFrame; frame++) {
    const t = frame / fps, b = t / BEAT + 1e-6
    const shot = shots.find(s => b >= s.from && b < s.to)
    const needed = !wanted.length || wanted.includes(frame)
    // Stills skip the shots nobody asked to see.
    if (wanted.length && !wanted.some(w => w / fps / BEAT + 1e-6 >= shot.from && w / fps / BEAT + 1e-6 < shot.to)) { current = shot; current.skipped = true; continue }
    const k = b - shot.from
    const state = { visuals, b, k, u: k / (shot.to - shot.from), t, seconds: k * BEAT, kick: hit(t, [0], 9), clap: hit(t, [1, 4], 9), lead: hit(t, [6, 7], 6) }
    if (shot !== current) {
      const cold = !current || current.skipped
      current = shot
      if (shot.scene || cold) {
        visuals.clear()
        marks = []
      }
      // Run the music that leads into the shot, so the pool is already alive.
      if (!shot.scene && cold) {
        for (let q = Math.max(0, frame - fps * 0.8); q < frame; q++) {
          for (const e of events) if (e[0] >= q / fps - 1e-6 && e[0] < (q + 1) / fps - 1e-6) visuals.event(e[1], e[2], e[3])
          step(dt)
        }
      }
      shot.enter?.(visuals)
      if (shot.scene) {
        marks = shot.scene.map(m => [...m])
        const start = Math.min(0, ...marks.map(m => m[0]))
        shot.clock = start
        while (shot.clock < -1e-6) advance(shot, 1 / 240)
      }
    }
    const rate = typeof shot.rate === 'function' ? shot.rate(state) : shot.rate ?? 1
    if (!shot.scene) for (const e of events) if (e[0] >= t - 1e-6 && e[0] < t + dt - 1e-6 && (!shot.mute?.includes(e[1]))) visuals.event(e[1], e[2], e[3])
    Object.assign(visuals.cam, { x: 0, y: 1.6, hor: 0.2, zoom: 1 }, shot.cam?.(state))
    advance(shot, dt * rate)
    if (!needed) continue
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalAlpha = 1
    c.scale(width / 1920, height / 1080)
    if (shot.frame) {
      const f = shot.frame(state)
      const picture = await image(f.path)
      // x, y: centre of the part shown; scale 1 fills the frame.
      const w = picture.width, h = (picture.width * 9) / 16, s = f.scale ?? 1
      const sw = w / s, sh = h / s
      c.fillStyle = '#000'
      c.fillRect(0, 0, 1920, 1080)
      const sx = Math.min(w - sw, Math.max(0, (f.x ?? 0.5) * w - sw / 2)), sy = (f.y ?? 0.5) * picture.height - sh / 2
      c.drawImage(picture, sx, sy, sw, sh, 0, 0, 1920, 1080)
    } else c.drawImage(canvas, 0, 0, 1920, 1080)
    if (shot.dim) { c.fillStyle = `rgba(0,0,0,${typeof shot.dim === 'function' ? shot.dim(state) : shot.dim})`; c.fillRect(0, 0, 1920, 1080) }
    for (const layer of [shot.title?.(state) ?? []].flat()) c.drawImage(liquid.draw({ time: t, pulse: state.kick, ...layer }), 0, 0, 1920, 1080)
    shot.over?.(c, state)
    lens.draw(stage, { time: t, ...shot.lens?.(state) })
    // Encoding and sending overlap with the next frames; the server puts them back in order.
    if (sending.length > 5) await sending.shift()
    sending.push(send(sent++))
    if (frame % 240 === 0) console.log(`beat ${b.toFixed(1)}`)
  }

  await Promise.all(sending)

  function advance(shot, amount) {
    if (shot.scene) {
      for (const m of marks) if (!m.done && m[0] <= shot.clock + 1e-6) { m[1](visuals); m.done = true }
      shot.clock += amount
    }
    // The app never steps more than 1/20 s at a time.
    step(Math.max(amount, 1e-5))
  }
}
