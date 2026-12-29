// Records the real app playing the song of the cut, as one JPG per frame.
// Usage: pnpm dev, then node video/cut/capture.mjs [http://localhost:5173]
// Opens Chrome full screen for about 25 seconds: leave the machine alone meanwhile.
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const out = fileURLToPath(new URL('../out/cut/', import.meta.url))
const song = `tempo 150
loop kick
  beat kick x...
loop hats
  beat open ..o.
loop clap
  beat clap ....x...
loop bass
  play c2
  sleep 0.5
loop lead
  play c4 eb4 g4
  sleep 0.75
loop melody
  synth pluck
  play g4
  sleep 1`
const browser = await chromium.launch({
  channel: 'chrome', headless: false, ignoreDefaultArgs: ['--enable-automation'],
  args: ['--autoplay-policy=no-user-gesture-required', '--auto-accept-this-tab-capture', '--force-device-scale-factor=1.5'],
})
const context = await browser.newContext({ viewport: null, acceptDownloads: true })
const page = await context.newPage()
// The app announces every bar: note when, and let the script wait for the next one.
await page.addInitScript(() => {
  window.bars = []
  const dispatch = EventTarget.prototype.dispatchEvent
  EventTarget.prototype.dispatchEvent = function (event) {
    if (event.type === 'bar') { window.bars.push(performance.now()); window.nextBar?.(); window.nextBar = null }
    return dispatch.call(this, event)
  }
})
const session = await context.newCDPSession(page)
const { windowId } = await session.send('Browser.getWindowForTarget')
await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } })
await page.goto(process.argv[2] ?? 'http://localhost:5173')
await page.addStyleTag({ content: ':root{--code-size:19px;--code-line:25px}footer,#keys{display:none!important}#code{scrollbar-width:none}' })
const wait = ms => page.waitForTimeout(ms)
const bar = () => page.evaluate(() => new Promise(resolve => { window.nextBar = resolve }))
const marks = {}
const mark = async name => { marks[name] = await page.evaluate(() => (performance.now() - window.started) / 1000) }
const pick = pattern => page.evaluate(text => {
  const code = document.querySelector('#code'), at = code.value.indexOf('beat kick ') + 10
  code.focus()
  code.setSelectionRange(at, at + text)
}, pattern)
const mute = async () => { for (const name of ['kick', 'hats', 'clap', 'bass']) { await page.click(`#loops button:has-text("${name}")`); await wait(60) } }
await page.fill('#code', song)
await page.click('#play')
await wait(3000)
await page.evaluate(async () => {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { width: 1920, height: 1080, frameRate: 60 }, audio: false, preferCurrentTab: true })
  await new Promise(resolve => setTimeout(resolve, 2500))
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 60e6 })
  const chunks = []
  recorder.ondataavailable = event => chunks.push(event.data)
  window.finish = () => new Promise(resolve => {
    recorder.onstop = () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob(chunks))
      link.download = 'take.webm'
      link.click()
      resolve()
    }
    recorder.stop()
  })
  await new Promise(resolve => { recorder.onstart = resolve; recorder.start() })
  window.started = performance.now()
})
await page.mouse.move(700, 300)
await bar(); await mark('plain')
await bar(); await bar(); await mark('typing')
await wait(500); await pick(4); await wait(250); await page.keyboard.type('x..xx.x.', { delay: 65 })
await bar(); await mark('typed')
await bar(); await bar(); await mark('muting')
await wait(500); await mute(); await bar(); await wait(500); await mute()
await bar(); await wait(500); await pick(8); await wait(150); await page.keyboard.type('x.xxx.xx', { delay: 65 })
await bar(); await mark('last')
await wait(3400)
const bars = await page.evaluate(() => window.bars.map(at => (at - window.started) / 1000).filter(at => at > 0))
const download = page.waitForEvent('download')
await page.evaluate(() => window.finish())
await (await download).saveAs(`${out}take.webm`)
await browser.close()
await mkdir(`${out}app`, { recursive: true })
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${out}take.webm`, '-vf', 'fps=60,scale=in_color_matrix=bt709:out_color_matrix=bt601:out_range=pc', '-q:v', '2', `${out}app/%04d.jpg`])
await writeFile(`${out}app.json`, JSON.stringify({ marks, bars }))
console.log(marks, bars.map(at => at.toFixed(2)).join(' '))
