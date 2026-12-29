// Program sharing through the URL fragment. No server involved.
// Format: "v1." + base64url(deflate-raw(UTF-8 source)).

const PREFIX = 'v1.'
const MAX_BYTES = 64 * 1024
const BASE64URL = /^[A-Za-z0-9_-]+$/
const CHUNK = 0x8000

export async function encodeProgram(source) {
  const bytes = new TextEncoder().encode(String(source))
  if (bytes.length > MAX_BYTES) throw new RangeError('This program is over 64 KiB, too long to share as a link.')
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  return PREFIX + toBase64Url(compressed)
}

// Returns the program text, or null for anything that is not a valid share.
export async function decodeProgram(fragment) {
  if (typeof fragment !== 'string' || !fragment.startsWith(PREFIX)) return null
  const body = fragment.slice(PREFIX.length)
  if (!BASE64URL.test(body) || body.length % 4 === 1) return null

  let compressed
  try {
    compressed = fromBase64Url(body)
  } catch {
    return null
  }

  const bytes = await inflateLimited(compressed)
  if (!bytes) return null

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

async function inflateLimited(compressed) {
  const input = new Blob([compressed]).stream()
  const reader = input.pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } catch {
    return null
  }
  return concat(chunks, total)
}

function concat(chunks, total) {
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

function toBase64Url(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(body) {
  const padded = body.replaceAll('-', '+').replaceAll('_', '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
