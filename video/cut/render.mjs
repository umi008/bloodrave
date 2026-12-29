// Renders the short cut with Chrome, frame by frame, and pipes it to ffmpeg.
// Usage: node video/cut/render.mjs OUT.mp4 [--from BEAT] [--to BEAT] [--width 1920] [--fps 60]
//        node video/cut/render.mjs OUT.png --stills 0,1.2,4 [--columns 3]
// Needs music.mjs and capture.mjs to have written to video/out/cut, and Chrome and ffmpeg installed.
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../../', import.meta.url))
const args = process.argv.slice(2)
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback)
const out = args[0]
const width = Number(option('width', 1920)), height = (width * 9) / 16, fps = Number(option('fps', 60))
const stills = option('stills', '').split(',').filter(Boolean).map(Number)
const from = Number(option('from', 0)), to = Number(option('to', 58))

// The film uses the app's own visuals; these edits let it move the camera and place the splashes.
const patches = {
  'web/visuals/index.js': [
    ['uniform vec2 uCam; // sideways drift, eye height', 'uniform vec2 uCam;\n#define HOR\nuniform float uHor;'],
    ['return vec4((p.x - uCam.x) / uTan.x, ${f(HORIZON)} * d', 'return vec4((p.x - uCam.x) / uTan.x, uHor * d'],
    ['(ndc.y - ${f(HORIZON)}) * d * uTan.y', '(ndc.y - uHor) * d * uTan.y'],
    ['float near = ${f(EYE / (1 + HORIZON))} / uTan.y * 0.72;', 'float near = clamp(uCam.y / max(1.0 + uHor, 0.05) / uTan.y * 0.72, 0.5, 30.0);'],
    ['const HAZE = `', 'const HAZE = `\n#ifndef HOR\nuniform float uHor;\n#endif'],
    ['ndc.y - ${f(HORIZON)}, 0.0)', 'ndc.y - uHor, 0.0)'],
    ['haze(vec2(ndc.x, ${f(HORIZON)}), uTime', 'haze(vec2(ndc.x, uHor), uTime'],
    ["gl.uniform2f(p.u('uTan'), tanX * zoom, tanY * zoom);", "const cam = api.cam;\n    gl.uniform2f(p.u('uTan'), tanX * zoom * cam.zoom, tanY * zoom * cam.zoom);\n    gl.uniform1f(p.u('uHor'), cam.hor);"],
    ["gl.uniform2f(p.u('uCam'), 0.10 * Math.sin(time * 0.23) * drift, EYE + 0.05 * Math.sin(time * 0.31) * drift);", "gl.uniform2f(p.u('uCam'), cam.x, cam.y);"],
    ['const d = between(5.9, 6.5);\n    const x = worldX(between(0.14, 0.34), d);', 'const d = api.at.d;\n    const x = api.at.x;'],
    ['if (frameAvg > 21 && ', 'if (false && '],
    ['  const api = {', '  const api = {\n    cam: { x: 0, y: EYE, hor: HORIZON, zoom: 1 },\n    at: { x: 0.9, d: 6.2 },\n    add, poke,\n    get count() { return count; },\n    clear() { count = 0; threads.length = 0; pokes = []; glow = push = bassHit = bass = 0; res.waves.forEach((t) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.buffer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }); },'],
  ],
  'web/visuals/logo.js': [['function edt(', 'export function edt('], ['function blur(', 'export function blur(']],
}

const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'mjpeg', '-r', String(fps), '-i', '-',
  ...(stills.length
    ? ['-vf', `scale=960:-2,tile=${option('columns', 2)}x${Math.ceil(stills.length / option('columns', 2))}`, '-frames:v', '1']
    : ['-ss', '0', '-i', `${root}video/out/cut/music.wav`, '-filter:a', `atrim=${from * 0.4}:${to * 0.4},asetpts=PTS-STARTPTS,volume=-1dB,alimiter=limit=0.71:level=0:release=60`,
      '-vf', 'scale=in_range=pc:in_color_matrix=bt601:out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'h264_nvenc', '-preset', 'p7', '-rc', 'vbr', '-cq', '20', '-b:v', '0', '-maxrate', '24M', '-bufsize', '36M',
      '-profile:v', 'high', '-g', String(fps), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-movflags', '+faststart', '-shortest']),
  out], { stdio: ['pipe', 'inherit', 'inherit'] })
const encoded = new Promise((resolve, reject) => ffmpeg.on('exit', code => (code ? reject(new Error(`ffmpeg exited with ${code}`)) : resolve())))

const waiting = new Map()
let next = 0
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const server = createServer(async (request, response) => {
  try {
    if (request.method === 'POST') {
      const parts = []
      for await (const part of request) parts.push(part)
      waiting.set(Number(new URL(request.url, 'http://x').searchParams.get('n')), Buffer.concat(parts))
      for (; waiting.has(next); next++) {
        ffmpeg.stdin.write(waiting.get(next))
        waiting.delete(next)
      }
      if (ffmpeg.stdin.writableNeedDrain) await new Promise(resolve => ffmpeg.stdin.once('drain', resolve))
      return response.end()
    }
    const path = new URL(request.url, 'http://x').pathname.slice(1).replace(/^cut\//, 'video/cut/').replace(/^out\//, 'video/out/cut/')
    if (path.includes('..')) throw new Error('outside')
    let body = await readFile(root + path)
    if (patches[path]) {
      let text = body.toString().replaceAll('\r\n', '\n')
      for (const [before, after] of patches[path]) {
        if (!text.includes(before)) throw new Error(`patch does not apply to ${path}: ${before}`)
        text = text.replaceAll(before, () => after)
      }
      body = Buffer.from(text)
    }
    response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream')
    response.end(body)
  } catch (error) {
    console.error(error.message)
    response.statusCode = 404
    response.end()
  }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] })
const page = await browser.newPage({ viewport: { width, height } })
page.on('pageerror', error => { console.error(error); process.exitCode = 1 })
page.on('console', message => console.log(message.text()))
await page.goto(`http://127.0.0.1:${server.address().port}/cut/page.html`)
await page.waitForFunction(() => window.film, null, { polling: 200, timeout: 60000 })
const started = Date.now()
await page.evaluate(options => window.film(options), { width, height, fps, from, to, stills })
console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`)
await browser.close()
server.close()
ffmpeg.stdin.end()
await encoded
