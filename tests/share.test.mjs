import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeProgram, decodeProgram } from '../web/share.js'

const MAX_BYTES = 64 * 1024

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

const base64url = (bytes) => Buffer.from(bytes).toString('base64url')

test('round trips a program with Unicode', async () => {
  const source = 'tempo 120\nloop drums  # ñ, 日本語, 🩸\n  sample kick\n  sleep 0.5\n'
  const fragment = await encodeProgram(source)
  assert.equal(await decodeProgram(fragment), source)
})

test('encoded fragment is v1 prefixed base64url without padding', async () => {
  const fragment = await encodeProgram('loop bass\n  play c2\n  sleep 1\n')
  assert.match(fragment, /^v1\.[A-Za-z0-9_-]+$/)
})

test('round trips an empty program', async () => {
  const fragment = await encodeProgram('')
  assert.equal(await decodeProgram(fragment), '')
})

test('round trips a long program under the size limit', async () => {
  const source = 'loop bass\n  play c2\n  sleep 1\n'.repeat(2000)
  assert.ok(new TextEncoder().encode(source).length < MAX_BYTES)
  assert.equal(await decodeProgram(await encodeProgram(source)), source)
})

test('accepts output of exactly 64 KiB and rejects one byte more', async () => {
  const exact = 'a'.repeat(MAX_BYTES)
  assert.equal(await decodeProgram(await encodeProgram(exact)), exact)
  const over = await deflate(new TextEncoder().encode('a'.repeat(MAX_BYTES + 1)))
  assert.equal(await decodeProgram(`v1.${base64url(over)}`), null)
})

test('sharing refuses a program over 64 KiB, counted in bytes', async () => {
  await assert.rejects(encodeProgram('a'.repeat(MAX_BYTES + 1)), { name: 'RangeError', message: /64 KiB/ })
  await assert.rejects(encodeProgram('ñ'.repeat(MAX_BYTES / 2 + 1)), /64 KiB/)
})

test('rejects non-string input', async () => {
  for (const value of [undefined, null, 42, {}, ['v1.AwA']]) {
    assert.equal(await decodeProgram(value), null)
  }
})

test('rejects a missing or wrong prefix', async () => {
  const fragment = await encodeProgram('loop drums\n')
  const body = fragment.slice(3)
  assert.equal(await decodeProgram(body), null)
  assert.equal(await decodeProgram(`v2.${body}`), null)
  assert.equal(await decodeProgram(`V1.${body}`), null)
})

test('rejects an empty body', async () => {
  assert.equal(await decodeProgram('v1.'), null)
})

test('rejects characters outside base64url', async () => {
  const body = (await encodeProgram('loop drums\n')).slice(3)
  assert.equal(await decodeProgram(`v1.${body}!`), null)
  assert.equal(await decodeProgram(`v1.${body}+`), null)
  assert.equal(await decodeProgram(`v1.${body}/`), null)
  assert.equal(await decodeProgram(`v1.${body}=`), null)
  assert.equal(await decodeProgram(`v1.${body} `), null)
})

test('rejects a body whose length cannot be base64 (length % 4 === 1)', async () => {
  assert.equal(await decodeProgram('v1.A'), null)
  assert.equal(await decodeProgram('v1.AwAwA'), null)
})

test('rejects bytes that are not deflate data', async () => {
  const fragment = `v1.${base64url(Uint8Array.from([0xff, 0xff, 0xff, 0xff, 0xff]))}`
  assert.equal(await decodeProgram(fragment), null)
})

test('rejects a truncated deflate stream', async () => {
  const compressed = await deflate(new TextEncoder().encode('loop drums\n  sample kick\n'.repeat(50)))
  const truncated = compressed.slice(0, Math.floor(compressed.length / 2))
  assert.equal(await decodeProgram(`v1.${base64url(truncated)}`), null)
})

test('rejects compressed bytes that are not valid UTF-8', async () => {
  const compressed = await deflate(Uint8Array.from([0x6c, 0xff, 0xfe, 0x41]))
  assert.equal(await decodeProgram(`v1.${base64url(compressed)}`), null)
})

test('rejects a decompression bomb without expanding it fully', async () => {
  const oneMiB = new Uint8Array(1024 * 1024)
  const compressed = await deflate(oneMiB)
  assert.ok(compressed.length < 4096, `bomb should be small, got ${compressed.length} bytes`)
  assert.equal(await decodeProgram(`v1.${base64url(compressed)}`), null)
})
