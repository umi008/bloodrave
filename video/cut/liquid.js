// Words made of the app's blood: any text as a distance field, shaded with the pool's material.
// Letters can grow out of the liquid, morph into other words, melt, and a sheet of blood can wipe the frame.
import { compile, MATERIAL } from '/web/visuals/gl.js'
import { edt, blur } from '/web/visuals/logo.js'

const W = 1280, H = 720

const VS = `
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const FS = `${MATERIAL}
uniform sampler2D uFrom, uTo;
uniform float uTime, uPulse, uBead, uMorph, uThin, uTurb, uMelt, uSheet, uSheetTop, uLight, uLift;
uniform vec3 uView; // centre and scale of the part of the word shown
uniform vec4 uDrops[24]; // x, y, radius in frame heights, unused
in vec2 vUv;
out vec4 outColor;
const float ASPECT = 16.0 / 9.0;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// How far each column has run down: a few long fingers between short ones.
float column(float x) { return 0.25 * noise(vec2(x * 9.0, 3.0)) + pow(noise(vec2(x * 15.0, 7.0)), 2.0) * 0.8; }

float field(vec2 at) {
  vec2 uv = (at - 0.5) / uView.z + uView.xy;
  vec2 q = uv;
  q.x += 0.0035 * (sin(uv.y * 13.0 + uTime * 2.1) + sin(uv.y * 6.0 - uTime * 1.4));
  q.y += 0.0050 * sin(uv.x * 9.0 - uTime * 2.4);
  vec2 n = vec2(noise(uv * vec2(ASPECT, 1.0) * 5.0 + uTime * 0.7), noise(uv * vec2(ASPECT, 1.0) * 5.0 + 19.0 - uTime * 0.6)) - 0.5;
  q += n * uTurb;
  q = (q - 0.5) / (1.0 + 0.03 * uPulse) + 0.5;
  float run = uMelt * column(uv.x);
  q.y = q.y > 0.2 ? 0.2 + (q.y - 0.2) / (1.0 + run * 1.6) : q.y;
  float d = mix(texture(uFrom, q).r, texture(uTo, q).r, uMorph);
  // Half way through a morph both words are mush, so pull the liquid together there.
  d += uThin + (noise(uv * vec2(ASPECT, 1.0) * 9.0 + uTime) - 0.5) * (uTurb * 0.5 + uThin * 0.6) + uMelt * 0.02;
  d -= 0.010 * uPulse;
  for (int i = 0; i < 24; i++) {
    vec4 b = uDrops[i];
    if (b.z > 0.0) d = smin(d, length((uv - b.xy) * vec2(ASPECT, 1.0)) - b.z, 0.05);
  }
  if (uSheet > -1.0) {
    float edge = uSheet + 0.55 * column(uv.x + 0.37) + 0.02 * sin(uv.x * 20.0 + uTime * 3.0);
    float top = uSheetTop + 0.40 * column(uv.x + 0.71);
    d = smin(d, max(uv.y - edge, top - uv.y) * 0.7, 0.03);
  }
  return d * uView.z;
}

float height(vec2 uv) {
  float x = clamp(-field(uv) / uBead, 0.0, 1.0);
  vec2 p = uv * vec2(ASPECT, 1.0);
  float ripple = 0.16 * (noise(p * 7.0 + vec2(uTime * 0.9, -uTime * 1.5)) - 0.5) + 0.07 * sin(p.x * 9.0 + uTime * 2.6 + sin(p.y * 8.0)) * sin(p.y * 11.0 - uTime * 2.0);
  return uBead * (sqrt(x * (2.0 - x)) * (1.0 + 0.35 * uPulse) + ripple * x);
}

void main() {
  float d = field(vUv);
  float aa = max(fwidth(d), 1e-4);
  float alpha = smoothstep(aa * 0.75, -aa * 0.75, d);
  float shade = mix(0.72, 0.92, uLift) * exp(-max(d, 0.0) * mix(22.0, 9.0, uLift)); // separates the word from the splash behind it
  if (alpha <= 0.0) { outColor = vec4(0.0, 0.0, 0.0, shade); return; }
  vec2 e = vec2(1.5 / ${H.toFixed(1)});
  float hx = height(vUv + vec2(e.x / ASPECT, 0.0)) - height(vUv - vec2(e.x / ASPECT, 0.0));
  float hy = height(vUv + vec2(0.0, e.y)) - height(vUv - vec2(0.0, e.y));
  vec3 n = normalize(vec3(-hx, hy, 2.0 * e.y * 0.62));
  // Deep inside a letter the bead is flat: slow swells there bend the reflections like the pool's.
  vec2 p = vUv * vec2(ASPECT, 1.0);
  float deep = clamp(-d / uBead, 0.0, 1.0);
  float open = smoothstep(1.2, 3.0, -d / uBead); // the middle of a sheet: calmer and darker than a letter
  vec2 swell = vec2(cos(p.x * 7.0 + p.y * 4.0 + uTime * 2.3) + 0.6 * cos(p.x * 15.0 - p.y * 9.0 - uTime * 3.1),
                    cos(p.y * 8.0 - p.x * 3.0 - uTime * 2.7) + 0.6 * cos(p.y * 17.0 + p.x * 8.0 + uTime * 2.2));
  n = normalize(n + vec3(swell * 0.20 * deep * (1.0 - 0.45 * open), 0.0));
  vec3 v = normalize(vec3((0.5 - vUv.x) * 0.7, (vUv.y - 0.5) * 0.5 - 0.12, 1.0));
  // The lights sweep across the word.
  vec3 m = normalize(n + vec3(uLight * 0.5, 0.16 + 0.22 * sin(vUv.x * 5.0 - uTime * 1.6), 0.0));
  vec3 col = bloodShade(m, v, 0.25 * (1.0 - deep), 0.8) * (0.95 - 0.55 * open);
  col += uLift * vec3(0.30, 0.004, 0.005) * deep;
  col += vec3(0.050, 0.0008, 0.0012) * (0.5 + 0.7 * n.y);
  vec3 r = reflect(-v, n);
  float sweep = uLight * 0.9;
  col += (1.0 - 0.9 * open) * vec3(1.9, 1.25, 1.15) * pow(max(dot(r, normalize(vec3(-0.45 + sweep, 0.65, 0.6))), 0.0), 36.0);
  col += (1.0 - 0.6 * open) * vec3(1.0, 0.10, 0.08) * pow(max(dot(r, normalize(vec3(0.8 - sweep, -0.3, 0.45))), 0.0), 12.0);
  outColor = vec4(toScreen(col) * alpha, alpha + shade * (1.0 - alpha));
}`

/** Lines of text fitted to a box, as a signed distance field in frame heights. */
function textField(lines, { width = 0.94, height = 0.86, y = 0.5, font = "900 100px 'Big Shoulders'", shown = Infinity, fat = -1, weight = 2.6, stretch = 1.5 }) {
  const canvas = new OffscreenCanvas(W, H)
  const c = canvas.getContext('2d', { willReadFrequently: true })
  c.fillStyle = c.strokeStyle = '#fff'
  c.lineJoin = 'round'
  c.textBaseline = 'alphabetic'
  const gap = 0.05 * H
  const row = (H * height - gap * (lines.length - 1)) / Math.max(1, lines.length)
  let count = 0
  lines.forEach((text, i) => {
    c.font = font
    const m = c.measureText(text)
    const cap = c.measureText('H').actualBoundingBoxAscent
    // Fill the box in both directions, within a limit that keeps the letters credible.
    let sx = (W * width) / m.width, sy = row / cap
    sx = Math.min(sx, sy * stretch); sy = Math.min(sy, sx * 1.6)
    const total = lines.length * cap * sy + gap * (lines.length - 1)
    c.setTransform(sx, 0, 0, sy, (W - m.width * sx) / 2, H * y - total / 2 + (i + 1) * cap * sy + i * gap)
    // Characters keep their place in the full line, so code can be typed and a step can swell.
    const part = text.slice(0, Math.max(0, shown - count))
    c.lineWidth = weight
    c.fillText(part, 0, 0)
    c.strokeText(part, 0, 0)
    if (fat >= count && fat < count + part.length) {
      c.lineWidth = weight + 12
      c.strokeText(text[fat - count], c.measureText(text.slice(0, fat - count)).width, 0)
    }
    count += text.length
  })
  const alpha = c.getImageData(0, 0, W, H).data
  const outer = new Float64Array(W * H), inner = new Float64Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const inside = alpha[i * 4 + 3] > 127
    outer[i] = inside ? 0 : 1e20
    inner[i] = inside ? 1e20 : 0
  }
  edt(outer, W, H)
  edt(inner, W, H)
  const sdf = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const a = alpha[i * 4 + 3] / 255
    let d = Math.sqrt(Math.min(outer[i], 1e8)) - Math.sqrt(Math.min(inner[i], 1e8))
    d += d > 0 ? -0.5 : 0.5
    sdf[i] = (a > 0.02 && a < 0.98 ? 0.5 - a : d) / H
  }
  for (let pass = 0; pass < 2; pass++) {
    blur(sdf, W, H, 4, 1, W)
    blur(sdf, H, W, 4, W, 1)
  }
  return sdf
}

export function createLiquid(width, height) {
  const canvas = new OffscreenCanvas(width, height)
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true })
  gl.getExtension('OES_texture_float_linear')
  const program = compile(gl, VS, FS)
  const vao = gl.createVertexArray()
  const words = new Map()
  const upload = sdf => {
    const made = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, made)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, W, H, 0, gl.RED, gl.FLOAT, sdf)
    for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v])
    return made
  }
  words.set('', upload(new Float32Array(W * H).fill(0.5)))
  // Fields are slow to build, so each one waits until it is drawn.
  const texture = key => {
    if (typeof words.get(key) === 'function') words.set(key, words.get(key)())
    return words.get(key)
  }
  const drops = new Float32Array(96)
  return {
    canvas,
    word(name, lines, options = {}) { words.set(name, () => upload(textField(lines, options))) },
    /** Every value is optional; see the uniforms. */
    draw({ from = '', to = from, morph = 0, time = 0, pulse = 0, bead = 0.08, thin = 0, turb = 0, melt = 0, sheet = -2, sheetTop = -1, light = 0, lift = 0, glow = 0, balls = [], view = [0.5, 0.5, 1] }) {
      gl.viewport(0, 0, width, height)
      gl.useProgram(program.program)
      gl.bindVertexArray(vao)
      for (const [unit, name, field] of [[0, 'uFrom', texture(from)], [1, 'uTo', texture(to)]]) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, field)
        gl.uniform1i(program.u(name), unit)
      }
      gl.uniform3fv(program.u('uView'), view)
      drops.fill(0)
      balls.slice(0, 24).forEach((b, i) => drops.set(b, i * 4))
      gl.uniform4fv(program.u('uDrops'), drops)
      for (const [name, value] of Object.entries({ uTime: time, uPulse: pulse, uBead: bead, uMorph: morph, uThin: thin, uTurb: turb, uMelt: melt, uSheet: sheet, uSheetTop: sheetTop, uLight: light, uLift: lift, uGlow: glow, uCoag: 0 })) gl.uniform1f(program.u(name), value)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      return canvas
    },
  }
}
