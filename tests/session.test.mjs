import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSession } from '../web/session.js'

const OLD = 'loop a\n  sleep 1\nloop b\n  sleep 1'
const NEW = 'loop b\n  sleep 1'
const settled = () => new Promise(resolve => setImmediate(resolve))

/** An engine that keeps the last good program and answers in order, when told to. */
function engine() {
  const waiting = []
  const fake = {
    playing: null,
    sends: 0,
    send(source, mask) {
      fake.sends++
      const ok = !source.includes('broken')
      if (ok) fake.playing = [source, mask]
      return new Promise(resolve => waiting.push(() => resolve(ok ? { ok } : { ok, line: 1, column: 1, message: 'broken' })))
    },
    async answer() {
      while (waiting.length) {
        waiting.shift()()
        await settled()
      }
    },
  }
  return fake
}

async function playingOld() {
  const fake = engine()
  const session = createSession(fake.send)
  const first = session.submit(OLD, new Set())
  await fake.answer()
  assert.deepEqual(await first, { ok: true, changed: true })
  return { fake, session }
}

test('sending the same program again changes nothing', async () => {
  const { fake, session } = await playingOld()
  const again = session.submit(OLD, new Set())
  await fake.answer()
  assert.deepEqual(await again, { ok: true, changed: false })
})

test('a mute reaches the playing program while the edited one is broken', async () => {
  const { fake, session } = await playingOld()
  const mute = session.submit('broken', new Set(['b']))
  await fake.answer()
  assert.deepEqual(await mute, { ok: false, line: 1, column: 1, message: 'broken', changed: true })
  assert.deepEqual(fake.playing, [OLD, 0b10])
  assert.deepEqual([session.sent, session.mask], [OLD, 0b10])
})

test('a broken program is not followed by a second load when no mute changed', async () => {
  const { fake, session } = await playingOld()
  const before = fake.sends
  const bad = session.submit('broken', new Set())
  await fake.answer()
  assert.equal((await bad).changed, false)
  assert.equal(fake.sends, before + 1)
})

test('a mute during an error never brings the old program back over a newer one', async () => {
  const { fake, session } = await playingOld()
  const muted = new Set(['b'])
  const mute = session.submit('broken', muted)
  const fixed = session.submit(NEW, muted)
  await fake.answer()
  assert.equal(await mute, null)
  assert.equal((await fixed).ok, true)
  assert.deepEqual(fake.playing, [NEW, 0b1])
  assert.deepEqual([session.sent, session.mask], [NEW, 0b1])
})

test('a program accepted just before a broken edit is the one a later mute applies to', async () => {
  const { fake, session } = await playingOld()
  const good = session.submit(NEW, new Set())
  const bad = session.submit('broken', new Set())
  await fake.answer()
  await Promise.all([good, bad])
  const mute = session.submit('broken', new Set(['b']))
  await fake.answer()
  await mute
  assert.deepEqual(fake.playing, [NEW, 0b1])
})

test('a change is still announced when the same program is sent twice before the answer', async () => {
  const { fake, session } = await playingOld()
  const first = session.submit(NEW, new Set())
  const second = session.submit(NEW, new Set())
  await fake.answer()
  assert.equal(await first, null)
  assert.deepEqual(await second, { ok: true, changed: true })
})

test('nothing is sent for a rejected program unless it is wanted', async () => {
  const { fake, session } = await playingOld()
  const before = fake.sends
  const bad = session.submit('broken', new Set(['b']), () => false)
  await fake.answer()
  assert.equal((await bad).ok, false)
  assert.equal(fake.sends, before + 1)
})
