// "BLOODRAVE" in thick liquid letters: heavy type drawn on a 2D canvas, turned into a signed
// distance field, then shaded as a rounded bead of the same blood material.
import { compile, MATERIAL } from './gl.js';

const WORD = 'BLOODRAVE';
const INF = 1e20;

const VS = `
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = vec2(p.x, 1.0 - p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS = `${MATERIAL}
uniform sampler2D uSdf;   // signed distance in units of texture height, negative inside
uniform vec2 uSize;       // texture size
uniform float uTime;
uniform float uPulse;
uniform float uMotion;
uniform float uBead;      // rounded edge width, same units as the distance
uniform vec4 uDrip[5];    // x, y (uv), length (uv), phase
in vec2 vUv;
out vec4 outColor;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float field(vec2 uv) {
  float aspect = uSize.x / uSize.y;
  vec2 q = uv;
  // Slow viscous wobble plus a bulge from the centre on each kick.
  q.x += uMotion * 0.010 / aspect * (sin(uv.y * 17.0 + uTime * 1.3) + sin(uv.y * 7.0 - uTime * 0.8));
  q.y += uMotion * 0.010 * sin(uv.x * aspect * 6.0 - uTime * 1.7);
  q = (q - 0.5) / (1.0 + 0.045 * uPulse) + 0.5;
  float d = texture(uSdf, q).r;
  d -= uPulse * 0.022 * (0.6 + 0.4 * sin(uv.x * aspect * 5.0 - uTime * 6.0));
  for (int i = 0; i < 5; i++) {
    vec4 dr = uDrip[i];
    float t = fract(uTime * 0.16 + dr.w);
    float fall = t * t * dr.z;
    vec2 c = vec2(dr.x, dr.y + fall);
    float r = 0.026 * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.82, 1.0, t));
    vec2 rel = (uv - c) * vec2(aspect, 1.0);
    d = smin(d, length(rel) - r, 0.045);
  }
  return d;
}

float height(vec2 uv) {
  float x = clamp(-field(uv) / uBead, 0.0, 1.0);
  float aspect = uSize.x / uSize.y;
  float ripple = 0.10 * sin(uv.x * aspect * 9.0 + uTime * 1.6 + sin(uv.y * 8.0)) * sin(uv.y * 11.0 - uTime * 1.1);
  return uBead * (sqrt(x * (2.0 - x)) * (1.0 + 0.45 * uPulse) + ripple * x * uMotion);
}

void main() {
  float d = field(vUv);
  float aa = max(fwidth(d), 1e-4);
  float alpha = smoothstep(aa * 0.75, -aa * 0.75, d);
  if (alpha <= 0.0) { outColor = vec4(0.0); return; }
  float aspect = uSize.x / uSize.y;
  vec2 px = max(fwidth(vUv), 1.0 / uSize);
  float e = max(px.y, 1.5 / uSize.y);
  float hx = height(vUv + vec2(e / aspect, 0.0)) - height(vUv - vec2(e / aspect, 0.0));
  float hy = height(vUv + vec2(0.0, e)) - height(vUv - vec2(0.0, e));
  vec3 n = normalize(vec3(-hx, hy, 2.0 * e * 0.55));
  // Tilt the view slightly so the flat faces pick up the studio lights.
  vec3 v = normalize(vec3((0.5 - vUv.x) * 0.5, -0.12, 1.0));
  float lean = 0.28 + 0.16 * sin(vUv.x * 7.0 - uTime * 0.5);
  vec3 m = normalize(n + vec3(0.0, lean, 0.0));
  vec3 col = bloodShade(m, v, 0.25 * (1.0 - clamp(-d / uBead, 0.0, 1.0)), 1.0);
  // Base red so the word reads at small sizes, and two glints on the bead.
  col = col * 1.1 + vec3(0.11, 0.002, 0.004) * (0.6 + 0.6 * n.y);
  vec3 r = reflect(-v, n);
  col += vec3(1.4, 1.0, 0.95) * pow(max(dot(r, normalize(vec3(-0.45, 0.65, 0.6))), 0.0), 40.0);
  col += vec3(0.8, 0.15, 0.12) * pow(max(dot(r, normalize(vec3(0.8, -0.3, 0.45))), 0.0), 18.0);
  outColor = vec4(toScreen(col) * alpha, alpha);
}`;

// Exact Euclidean distance transform (Felzenszwalb and Huttenlocher), squared distances.
function edt1d(f, n, out, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      if (s > z[k]) break;
      k--;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

function edt(grid, w, h) {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const out = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, out, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = out[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    edt1d(f, w, out, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = out[x];
  }
}

// Sliding box blur along lines of `length` samples spaced by `step`; `stride` separates the lines.
function blur(data, length, lines, radius, step, stride) {
  const line = new Float32Array(length);
  const at = (i) => line[Math.min(length - 1, Math.max(0, i))];
  for (let l = 0; l < lines; l++) {
    for (let i = 0; i < length; i++) line[i] = data[l * stride + i * step];
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += at(i);
    for (let i = 0; i < length; i++) {
      data[l * stride + i * step] = sum / (2 * radius + 1);
      sum += at(i + radius + 1) - at(i - radius);
    }
  }
}

// Draws the word with a few drips and returns its signed distance field and drip anchors.
function buildField(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  const font = (px) => `900 ${px}px "Arial Black", "Archivo Black", "Helvetica Neue", Impact, sans-serif`;
  c.font = font(100);
  const size = Math.min((100 * w * 0.93) / c.measureText(WORD).width, h * 0.78);
  c.font = font(size);
  c.textBaseline = 'alphabetic';
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const cap = c.measureText('H').actualBoundingBoxAscent;
  const base = h * 0.43 + cap / 2;
  const left = (w - c.measureText(WORD).width) / 2;
  c.fillStyle = c.strokeStyle = '#fff';
  c.lineWidth = size * 0.045;
  c.fillText(WORD, left, base);
  c.strokeText(WORD, left, base);

  // Drips hang from the lowest ink found near a few chosen columns.
  const pixels = c.getImageData(0, 0, w, h).data;
  const bottom = (x) => {
    for (let y = Math.min(h - 1, Math.ceil(base + size * 0.06)); y > base - cap * 0.4; y--) {
      if (pixels[(y * w + x) * 4 + 3] > 128) return y;
    }
    return 0;
  };
  const drips = [];
  const plan = [[0, 0.2, 0.16], [2, 0.5, 0.26], [4, 0.2, 0.11], [6, 0.93, 0.2], [8, 0.2, 0.14]];
  for (const [letter, at, length] of plan) {
    const before = c.measureText(WORD.slice(0, letter)).width;
    const width = c.measureText(WORD[letter]).width;
    const x = Math.round(left + before + width * at);
    const y = bottom(x);
    if (!y) continue;
    const len = Math.min(length * cap, h - y - size * 0.1);
    const r = size * 0.036;
    c.lineWidth = r * 1.25;
    c.beginPath();
    c.moveTo(x, y - r);
    c.lineTo(x, y + len);
    c.stroke();
    c.beginPath();
    c.arc(x, y + len, r, 0, Math.PI * 2);
    c.fill();
    // Meniscus where the drip leaves the letter.
    c.beginPath();
    c.moveTo(x - r * 2.2, y - 1);
    c.quadraticCurveTo(x - r * 0.6, y, x - r * 0.5, y + r * 2.2);
    c.lineTo(x + r * 0.5, y + r * 2.2);
    c.quadraticCurveTo(x + r * 0.6, y, x + r * 2.2, y - 1);
    c.fill();
    drips.push(x / w, (y + len) / h, Math.max(0.05, 0.96 - (y + len) / h), drips.length * 0.0533 + letter * 0.17);
  }
  while (drips.length < 20) drips.push(-1, -1, 0, 0);

  const alpha = c.getImageData(0, 0, w, h).data;
  const outer = new Float64Array(w * h);
  const inner = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i * 4 + 3] / 255;
    outer[i] = a >= 0.5 ? 0 : INF;
    inner[i] = a >= 0.5 ? INF : 0;
  }
  edt(outer, w, h);
  edt(inner, w, h);
  const sdf = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i * 4 + 3] / 255;
    let d = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
    d += d > 0 ? -0.5 : 0.5;
    if (a > 0.02 && a < 0.98) d = 0.5 - a; // keep sub-pixel edges from antialiasing
    sdf[i] = d / h;
  }
  const radius = Math.max(1, Math.round(size * 0.022));
  for (let pass = 0; pass < 2; pass++) {
    blur(sdf, w, h, radius, 1, w);
    blur(sdf, h, w, radius, w, 1);
  }
  return { sdf, drips: new Float32Array(drips), bead: (size * 0.135) / h };
}

export function createLogo(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) throw new Error('WebGL2 is not available');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let program;
  let vao;
  let texture;
  let field = null;
  let key = '';
  let raf = 0;
  let dead = false;
  let last = 0;
  let time = 0;
  let pulse = 0;
  let level = 0;

  function init() {
    program = compile(gl, VS, FS);
    vao = gl.createVertexArray();
    texture = gl.createTexture();
    key = '';
  }

  // False while the canvas has no layout size: sizing from canvas.width would grow it every frame.
  function resize() {
    if (!canvas.clientWidth || !canvas.clientHeight) return false;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const tw = Math.min(1280, Math.max(512, w));
    const th = Math.max(64, Math.round((tw * h) / w));
    if (`${tw}x${th}` === key) return true;
    key = `${tw}x${th}`;
    field = { w: tw, h: th, ...buildField(tw, th) };
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, tw, th, 0, gl.RED, gl.FLOAT, field.sdf);
    for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, p, v);
    }
    return true;
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 1 / 60;
    last = now;
    time += dt * (reduced.matches ? 0.25 : 1);
    pulse *= Math.exp(-dt * 7);
    if (!resize()) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program.program);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.u('uSdf'), 0);
    gl.uniform2f(program.u('uSize'), field.w, field.h);
    gl.uniform1f(program.u('uTime'), time);
    gl.uniform1f(program.u('uCoag'), 0);
    gl.uniform1f(program.u('uMotion'), reduced.matches ? 0.3 : 1);
    gl.uniform1f(program.u('uPulse'), Math.max(pulse, level * 0.6) * (reduced.matches ? 0.3 : 1));
    gl.uniform1f(program.u('uBead'), field.bead);
    gl.uniform4fv(program.u('uDrip'), field.drips);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const start = () => {
    if (!raf && !dead && !document.hidden && !gl.isContextLost()) {
      last = 0;
      raf = requestAnimationFrame(frame);
    }
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const onVisibility = () => (document.hidden ? stop() : start());
  const onLost = (e) => {
    e.preventDefault();
    stop();
  };
  const onRestored = () => {
    init();
    start();
  };

  init();
  document.addEventListener('visibilitychange', onVisibility);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  // Web fonts may arrive after the first field was built.
  document.fonts?.ready.then(() => { key = ''; });
  start();

  return {
    levels(values) {
      level = values[0] || 0;
    },
    event(kind, velocity = 1) {
      if (kind === 0) pulse = Math.min(1, 0.6 + 0.4 * velocity);
    },
    destroy() {
      if (dead) return;
      dead = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      gl.deleteProgram(program.program);
      gl.deleteVertexArray(vao);
      gl.deleteTexture(texture);
    },
  };
}
