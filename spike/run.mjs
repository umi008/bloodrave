import { chromium } from 'playwright-core'
import { serve } from '../scripts/serve.mjs'
import { readFile } from 'node:fs/promises'
// Per-block cost outside the browser.
const { instance: { exports: e } } = await WebAssembly.instantiate(await readFile('spike/spike.wasm'), {})
e.__wasm_call_ctors?.()
const h = e.br_new(), l = e.blood_alloc(512, 16) >>> 0, r = e.blood_alloc(512, 16) >>> 0
const times = []
for (let i = 0; i < 22500; i++) { const t = performance.now(); e.br_render(h, l, 128, r, 128); times.push(performance.now() - t) }
const total = times.reduce((a, b) => a + b); times.sort((a, b) => a - b)
console.log('node: 60 s audio in', total.toFixed(0), 'ms; block p99', times[22275].toFixed(4), 'max', times.at(-1).toFixed(3), 'budget 2.667 ms')
const server = await serve('spike')
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
const page = await browser.newPage()
await page.goto(`http://127.0.0.1:${server.address().port}/`)
console.log('chrome:', JSON.stringify(await page.evaluate(async seconds => {
  const ctx = new AudioContext({ sampleRate: 48000 })
  await ctx.audioWorklet.addModule('processor.js')
  const module = await WebAssembly.compileStreaming(fetch('spike.wasm'))
  const node = new AudioWorkletNode(ctx, 'spike', { outputChannelCount: [2], processorOptions: { module } })
  node.connect(ctx.destination); await ctx.resume()
  await new Promise(r => setTimeout(r, 1000))
  const w0 = performance.now(), a0 = ctx.currentTime
  await new Promise(r => setTimeout(r, seconds * 1000))
  const wall = (performance.now() - w0) / 1000, audio = ctx.currentTime - a0
  const stats = await new Promise(r => { node.port.onmessage = m => r(m.data); node.port.postMessage(0) })
  const p = ctx.playbackStats ?? ctx.playoutStats
  return { wall, audio, driftMs: (wall - audio) * 1000, ...stats, playback: p ? (p.toJSON?.() ?? { ...p }) : 'unsupported' }
}, 60)))
await browser.close(); server.close()
