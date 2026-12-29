// The blood pool. Three layers, all lit by the same room:
//  - the pool: a mesh displaced by a small wave simulation that every landing drop disturbs;
//  - the splashes: thousands of ballistic particles whose fields are summed on screen, so
//    neighbours fuse into sheets, stretch into ligaments and break into beads like a liquid;
//  - the lens: bloom, depth blur, haze, vignette and grain.
import { compile, MATERIAL } from './gl.js';

const HORIZON = 0.2;      // NDC height of the horizon: the pool fills the lower 60%
const EYE = 1.6;          // camera height above the resting surface
const TAN_Y = 0.364;
const NEAR = 0.4;
const FAR = 40;
const GRAVITY = 7.5;
const MAX_PARTICLES = 12000;
const STRIDE = 7;         // x y z radius vx vy vz
const MAX_THREADS = 10;
const THREAD_BEADS = 56;
const MAX_POKES = 32;     // disturbances per wave step
const MAX_TOUCHES = 4;    // touch points kept per frame
const TOUCH_GAP = 0.12;   // seconds between two splashes thrown by touch
const BLOOMS = 6;

// Patch of pool covered by the wave simulation, in world units.
const WAVE = { w: 448, h: 336, x: 18, z: 13.5, near: 1.5 };
const WAVE_STEP = 1 / 120;

const f = (x) => x.toFixed(4);

const CAMERA = `
uniform vec2 uTan;
uniform vec2 uCam; // sideways drift, eye height
vec4 project(vec3 p) {
  float d = max(-p.z, 0.01);
  float z = (d - ${f(NEAR)}) / ${f(FAR - NEAR)} * 2.0 - 1.0;
  return vec4((p.x - uCam.x) / uTan.x, ${f(HORIZON)} * d + (p.y - uCam.y) / uTan.y, z * d, d);
}
vec3 unproject(vec2 ndc, float d) {
  return vec3(ndc.x * d * uTan.x + uCam.x, (ndc.y - ${f(HORIZON)}) * d * uTan.y + uCam.y, -d);
}
`;

const NOISE = `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

const FULL_VS = `
out vec2 vUv;
void main() {
  vUv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

// Damped wave equation. x: height, y: velocity.
const WAVE_FS = `
in vec2 vUv;
uniform sampler2D uWave;
uniform vec4 uPoke[${MAX_POKES}]; // x, z, radius, impulse
uniform int uPokes;
out vec4 outColor;
void main() {
  vec2 e = vec2(${f(1 / WAVE.w)}, 0.0), g = vec2(0.0, ${f(1 / WAVE.h)});
  vec2 c = texture(uWave, vUv).xy;
  vec2 around = 0.2 * (texture(uWave, vUv + e).xy + texture(uWave, vUv - e).xy
                     + texture(uWave, vUv + g).xy + texture(uWave, vUv - g).xy)
              + 0.05 * (texture(uWave, vUv + e + g).xy + texture(uWave, vUv - e - g).xy
                      + texture(uWave, vUv + e - g).xy + texture(uWave, vUv - e + g).xy);
  vec2 lap = around - c;
  float vel = c.y + lap.x * 150.0;     // tension
  vel += lap.y * 0.16;                 // viscosity: fine ripples die first
  vel *= 0.990;
  vec2 p = vec2((vUv.x - 0.5) * ${f(WAVE.x)}, -(vUv.y * ${f(WAVE.z)} + ${f(WAVE.near)}));
  for (int i = 0; i < uPokes; i++) {
    vec2 q = (p - uPoke[i].xy) / uPoke[i].z;
    float r = dot(q, q);
    vel += uPoke[i].w * (1.0 - r) * exp(-r); // moves liquid aside, adds none
  }
  float h = (c.x + vel * ${f(WAVE_STEP)}) * 0.9985;
  vec2 b = smoothstep(vec2(0.0), vec2(0.07), min(vUv, 1.0 - vUv));
  float keep = mix(0.93, 1.0, b.x * b.y); // absorb at the border instead of bouncing
  outColor = vec4(clamp(h, -0.9, 0.9) * keep, vel * keep, 0.0, 1.0);
}`;

const SURFACE = `
uniform sampler2D uWave;
uniform float uTime;
uniform float uBass;
uniform float uPhase;
float surface(vec2 p) {
  float t = uTime;
  float h = 0.020 * sin(p.x * 0.9 + p.y * 0.6 + t * 0.5) * sin(p.y * 0.8 - p.x * 0.3 - t * 0.35)
          + 0.005 * sin(p.x * 2.3 - p.y * 1.5 - t * 0.8)
          + 0.0016 * sin(p.y * 7.0 + 1.6 * sin(p.x * 1.3 + t * 0.3) + t * 1.1) * sin(p.x * 3.1 - t * 0.5);
  if (uBass > 0.001) {
    vec2 c = p - vec2(0.9, -6.6);
    float r = length(c * vec2(0.8, 1.0));
    float body = exp(-r * r * 0.30);
    h += uBass * (0.52 * body * (0.85 + 0.15 * sin(uPhase * 1.7))
      + 0.085 * sin(r * 2.2 - uPhase) * exp(-r * 0.12) * (1.0 - body)
      + 0.05 * body * sin(p.x * 3.0 + uPhase) * sin(p.y * 2.6 - uPhase * 0.7));
  }
  vec2 uv = vec2(p.x / ${f(WAVE.x)} + 0.5, (-p.y - ${f(WAVE.near)}) / ${f(WAVE.z)});
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) h += textureLod(uWave, uv, 0.0).x;
  return h;
}
`;

const POOL_VS = `${CAMERA}${SURFACE}
in vec2 aUv;
out vec3 vPos;
void main() {
  float near = ${f(EYE / (1 + HORIZON))} / uTan.y * 0.72; // just below the bottom edge
  float d = near * pow(${f(FAR - 2)} / near, aUv.y);
  vec2 p = vec2((aUv.x * 2.0 - 1.0) * (d * uTan.x * 1.12 + 0.5), -d);
  vPos = vec3(p.x, surface(p), p.y);
  gl_Position = project(vPos);
}`;

// Fields of the splash, summed: weight, front-biased weight, and depth and radius under that bias.
const FIELD_VS = `${CAMERA}
in vec4 aCentre;
in vec3 aVel;
uniform float uMirror; // -1 draws the image seen in the pool
uniform float uLevel;  // height of the mirror plane
out vec2 vQ;
out float vR;
out float vD;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec3 c = aCentre.xyz;
  vec2 vel = aVel.xy;
  if (uMirror < 0.0) { c.y = 2.0 * uLevel - c.y; vel.y = -vel.y; }
  float speed = length(vel);
  vec2 dir = speed > 0.01 ? vel / speed : vec2(0.0, 1.0);
  float s = 1.0 + min(speed * 0.10, 0.9);
  float R = aCentre.w * 2.3;
  vec2 o = dir * q.y * R * s + vec2(dir.y, -dir.x) * q.x * R / sqrt(s);
  vQ = q;
  vR = aCentre.w;
  vD = -c.z;
  gl_Position = aCentre.w > 0.0005 ? project(c + vec3(o, 0.0)) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FIELD_FS = `
in vec2 vQ;
in float vR;
in float vD;
out vec4 outColor;
void main() {
  float k = 1.0 - dot(vQ, vQ);
  if (k <= 0.0) discard;
  float w = k * k;
  float front = w * exp(clamp(7.0 - vD, -4.0, 4.0) * 1.8);
  outColor = vec4(w, front, front * (vD - 7.0), front * vR);
}`;

const FIELD = `
const float EDGE = 0.50;
// Rounds the summed field into a bead profile: vertical at the silhouette, flatter inside.
float profile(float w) {
  float s = max((sqrt(max(w, 0.0)) - sqrt(EDGE)) / (1.0 - sqrt(EDGE)), 0.0);
  return 1.6 * sqrt(1.0 - exp(-0.38 * s));
}
`;

const HAZE = `
// Light hanging in the air above the pool.
vec3 haze(vec2 ndc, float time, float glow) {
  float up = max(ndc.y - ${f(HORIZON)}, 0.0);
  float drift = 0.65 + 0.7 * noise(vec2(ndc.x * 1.6 - time * 0.05, up * 3.0 - time * 0.035))
              * noise(vec2(ndc.x * 3.1 + time * 0.04, up * 5.0 + 7.0));
  float side = exp(-pow((ndc.x - 0.36) / 0.75, 2.0));
  return vec3(0.034, 0.0008, 0.0016) * (0.55 + 0.75 * glow) * side * drift * exp(-up * 4.6);
}
`;

const POOL_FS = `${MATERIAL}${CAMERA}${SURFACE}${NOISE}${FIELD}${HAZE}
in vec3 vPos;
// Folds in the drying skin: sharp ridges between smooth cells.
float crease(vec2 p) { return 1.0 - abs(noise(p) * 2.0 - 1.0) + 0.35 * noise(p * 2.7); }
uniform sampler2D uMirrorField;
uniform vec2 uSize;
out vec4 outColor;
void main() {
  float d = -vPos.z;
  vec2 p = vPos.xz;
  float e = 0.016 + d * d * 0.0006;
  vec3 n = normalize(vec3(surface(p - vec2(e, 0.0)) - surface(p + vec2(e, 0.0)), 2.0 * e,
                          surface(p - vec2(0.0, e)) - surface(p + vec2(0.0, e))));
  if (uCoag > 0.01) {
    // A wrinkled skin forms as it sets.
    vec2 q = p * vec2(3.2, 2.4);
    q += 1.1 * vec2(noise(p * 1.7), noise(p * 1.7 + 9.0));
    float a = crease(q), b = crease(q + vec2(0.12, 0.0)), c = crease(q + vec2(0.0, 0.12));
    n = normalize(n + vec3(a - b, 0.0, a - c) * 0.75 * uCoag * smoothstep(14.0, 4.0, d));
  }
  vec3 v = normalize(vec3(uCam.x, uCam.y, 0.0) - vPos);
  // Crests are thinner than the pool, so a little light passes through them.
  float thin = 0.30 * smoothstep(0.06, 0.45, vPos.y) * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.0);
  vec3 col = bloodShade(n, v, thin, 0.0);

  // The splash seen in the pool.
  vec2 uv = gl_FragCoord.xy / uSize + n.xz * vec2(0.16, 0.10);
  vec4 m = texture(uMirrorField, uv);
  float cover = smoothstep(EDGE - 0.12, EDGE + 0.25, m.x) * (1.0 - 0.7 * uCoag);
  if (cover > 0.0) {
    vec2 px = 1.5 / vec2(textureSize(uMirrorField, 0));
    vec2 g = vec2(profile(texture(uMirrorField, uv - vec2(px.x, 0.0)).x) - profile(texture(uMirrorField, uv + vec2(px.x, 0.0)).x),
                  profile(texture(uMirrorField, uv - vec2(0.0, px.y)).x) - profile(texture(uMirrorField, uv + vec2(0.0, px.y)).x));
    vec3 image = bloodShade(normalize(vec3(g.x, -g.y, 0.5)), normalize(vec3(0.0, 0.2, 1.0)), exp(-m.x * 0.9), 1.0);
    float grazing = 0.35 + 0.65 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.0);
    col = mix(col, image * 0.75, cover * grazing);
  }

  vec2 ndc = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  col *= 1.0 - 0.4 * uCoag;
  col = mix(haze(vec2(ndc.x, ${f(HORIZON)}), uTime, uGlow), col, exp(-max(d - 5.0, 0.0) * 0.13));
  outColor = vec4(col, d);
}`;

const SKY_FS = `${CAMERA}${NOISE}${HAZE}
in vec2 vUv;
uniform float uTime;
uniform float uGlow;
out vec4 outColor;
void main() {
  outColor = vec4(vec3(0.0016, 0.0003, 0.0004) + haze(vUv * 2.0 - 1.0, uTime, uGlow), ${f(FAR)});
}`;

// Evens out depth and radius across neighbours, so a sheet is smooth. The weight keeps its detail.
const SMOOTH_FS = `
in vec2 vUv;
uniform sampler2D uField;
uniform vec2 uDir;
out vec4 outColor;
void main() {
  vec4 m = texture(uField, vUv);
  vec3 sum = m.yzw;
  float n = 1.0;
  for (int i = 1; i <= 6; i++) {
    float g = exp(-float(i * i) / 14.0);
    sum += g * (texture(uField, vUv + uDir * float(i)).yzw + texture(uField, vUv - uDir * float(i)).yzw);
    n += 2.0 * g;
  }
  outColor = vec4(m.x, sum / n);
}`;

// Turns the summed field into a lit liquid surface over the pool.
const SPLASH_FS = `${MATERIAL}${CAMERA}${SURFACE}${FIELD}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uField;
out vec4 outColor;
vec3 at(vec2 uv) {
  vec4 m = texture(uField, uv);
  float k = 1.0 / max(m.y, 1e-4);
  return unproject(uv * 2.0 - 1.0, 7.0 + m.z * k - m.w * k * 1.25 * profile(m.x));
}
void main() {
  vec4 scene = texture(uScene, vUv);
  outColor = scene;
  float w = texture(uField, vUv).x;
  float aa = max(fwidth(w), 0.02);
  float cover = clamp((w - EDGE) / aa + 0.5, 0.0, 1.0);
  if (cover <= 0.0) return;
  vec4 m = texture(uField, vUv);
  vec3 p = at(vUv);
  if (-p.z > scene.a + 0.10) return;
  vec2 px = 1.0 / vec2(textureSize(uField, 0));
  vec3 l = at(vUv - vec2(px.x, 0.0)), r = at(vUv + vec2(px.x, 0.0));
  vec3 b = at(vUv - vec2(0.0, px.y)), t = at(vUv + vec2(0.0, px.y));
  // The smaller difference stays on one surface where two overlap.
  vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l;
  vec3 dy = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b;
  vec3 n = normalize(cross(dx, dy) + vec3(0.0, 0.0, 1e-7));
  vec3 v = normalize(vec3(uCam.x, uCam.y, 0.0) - p);
  if (dot(n, v) < 0.0) n = normalize(n - 2.0 * dot(n, v) * v);

  // Melt into the pool instead of cutting through it.
  cover *= smoothstep(-0.05, 0.10, p.y - surface(p.xz));

  float thick = m.w / max(m.y, 1e-4) * min(m.x, 3.0) * 1.3;
  vec3 pass = exp(-thick * vec3(5.0, 48.0, 52.0));
  vec3 col = bloodShade(n, v, exp(-thick * 11.0), 1.0);
  vec3 behind = texture(uScene, vUv - n.xy * 0.03).rgb;
  col += behind * pass * 0.55 * (1.0 - uCoag);
  col *= exp(-max(-p.z - 6.0, 0.0) * 0.06);
  outColor = vec4(mix(scene.rgb, col, cover), mix(scene.a, -p.z, cover));
}`;

const DOWN_FS = `
in vec2 vUv;
uniform sampler2D uScene;
uniform float uFirst;
out vec4 outColor;
void main() {
  vec2 e = 1.0 / vec2(textureSize(uScene, 0));
  vec3 a = texture(uScene, vUv + e * vec2(-1.0, -1.0)).rgb, b = texture(uScene, vUv + e * vec2(1.0, -1.0)).rgb;
  vec3 c = texture(uScene, vUv + e * vec2(-1.0, 1.0)).rgb, d = texture(uScene, vUv + e).rgb;
  if (uFirst > 0.5) { // tame single hot pixels so they do not flicker
    a /= 1.0 + a.r; b /= 1.0 + b.r; c /= 1.0 + c.r; d /= 1.0 + d.r;
  }
  outColor = vec4((a + b + c + d) * 0.25, 1.0);
}`;

const UP_FS = `
in vec2 vUv;
uniform sampler2D uScene;
out vec4 outColor;
void main() {
  vec2 e = 1.0 / vec2(textureSize(uScene, 0));
  vec3 c = texture(uScene, vUv).rgb * 4.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    c += texture(uScene, vUv + o * e).rgb + texture(uScene, vUv + (i < 2 ? vec2(o.x, 0.0) : vec2(0.0, o.x)) * e).rgb * 2.0;
  }
  outColor = vec4(c / 16.0, 1.0);
}`;

const LENS_FS = `${MATERIAL}${NOISE}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uSoft;
uniform sampler2D uBloom;
uniform float uTime;
out vec4 outColor;
void main() {
  vec4 s = texture(uScene, vUv);
  vec3 col = s.rgb;
  // Focus sits on the splashes; the near edge and the far pool fall off softly.
  float blur = 0.9 * smoothstep(4.6, 3.2, s.a) + 0.35 * smoothstep(9.0, 18.0, s.a);
  vec3 soft = texture(uSoft, vUv).rgb;
  col = mix(col, soft / max(1.0 - soft.r, 0.12), clamp(blur, 0.0, 0.85));
  col += texture(uBloom, vUv).rgb * vec3(0.10, 0.07, 0.065);
  vec2 q = (vUv - vec2(0.56, 0.42)) * vec2(1.0, 1.05);
  col *= 1.0 - 0.75 * smoothstep(0.30, 0.85, length(q));
  vec3 c = toScreen(col);
  c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * (0.010 + 0.02 * c.r);
  outColor = vec4(c, 1.0);
}`;

function grid(nu, nv) {
  const uv = new Float32Array((nu + 1) * (nv + 1) * 2);
  const index = new Uint32Array(nu * nv * 6);
  let k = 0;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      uv[k++] = i / nu;
      uv[k++] = j / nv;
    }
  }
  k = 0;
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      index.set([a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1], k);
      k += 6;
    }
  }
  return { uv, index };
}

function createResources(gl) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
    throw new Error('Floating-point render targets are not available');
  }
  const programs = {
    wave: compile(gl, FULL_VS, WAVE_FS),
    pool: compile(gl, POOL_VS, POOL_FS),
    sky: compile(gl, FULL_VS, SKY_FS),
    field: compile(gl, FIELD_VS, FIELD_FS),
    smooth: compile(gl, FULL_VS, SMOOTH_FS),
    splash: compile(gl, FULL_VS, SPLASH_FS),
    down: compile(gl, FULL_VS, DOWN_FS),
    up: compile(gl, FULL_VS, UP_FS),
    lens: compile(gl, FULL_VS, LENS_FS),
  };
  // Half floats leave visible grain in the reconstructed depth, so use full floats where they blend.
  const fine = gl.getExtension('EXT_color_buffer_float') && gl.getExtension('EXT_float_blend') && gl.getExtension('OES_texture_float_linear');
  const target = (w, h, format = gl.RGBA16F) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) {
      gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
    }
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, buffer, w, h };
  };
  const freeTarget = (t) => {
    gl.deleteTexture(t.texture);
    gl.deleteFramebuffer(t.buffer);
  };
  const attribute = (program, name, size, stride = 0, offset = 0, divisor = 0) => {
    const loc = gl.getAttribLocation(program.program, name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(loc, divisor);
  };

  const mesh = grid(320, 280);
  const pool = gl.createVertexArray();
  gl.bindVertexArray(pool);
  const uv = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uv);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.uv, gl.STATIC_DRAW);
  attribute(programs.pool, 'aUv', 2);
  const index = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);

  const field = gl.createVertexArray();
  gl.bindVertexArray(field);
  const instances = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  gl.bufferData(gl.ARRAY_BUFFER, MAX_PARTICLES * STRIDE * 4, gl.DYNAMIC_DRAW);
  attribute(programs.field, 'aCentre', 4, STRIDE * 4, 0, 1);
  attribute(programs.field, 'aVel', 3, STRIDE * 4, 16, 1);
  const empty = gl.createVertexArray();
  gl.bindVertexArray(null);

  let screen = null;
  const freeScreen = () => {
    if (!screen) return;
    [screen.scene, screen.lit, screen.field, screen.spare, screen.mirror, ...screen.down, ...screen.up].forEach(freeTarget);
    gl.deleteFramebuffer(screen.msaa);
    gl.deleteRenderbuffer(screen.colour);
    gl.deleteRenderbuffer(screen.depth);
    screen = null;
  };
  const samples = Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)?.[0] ?? 0);

  return {
    programs,
    pool,
    poolCount: mesh.index.length,
    field,
    instances,
    empty,
    waves: [target(WAVE.w, WAVE.h), target(WAVE.w, WAVE.h)],
    screen(w, h) {
      if (screen && screen.w === w && screen.h === h) return screen;
      freeScreen();
      const part = (n) => [Math.max(2, Math.round(w * n)), Math.max(2, Math.round(h * n))];
      const levels = Array.from({ length: BLOOMS }, (_, i) => part(0.5 ** (i + 1)));
      screen = {
        w, h,
        scene: target(w, h),
        lit: target(w, h),
        field: target(...part(0.75), fine ? gl.RGBA32F : gl.RGBA16F),
        spare: target(...part(0.75), fine ? gl.RGBA32F : gl.RGBA16F),
        mirror: target(...part(0.4)),
        down: levels.map((l) => target(...l)),
        up: levels.slice(0, -1).map((l) => target(...l)),
        msaa: gl.createFramebuffer(),
        colour: gl.createRenderbuffer(),
        depth: gl.createRenderbuffer(),
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, screen.msaa);
      gl.bindRenderbuffer(gl.RENDERBUFFER, screen.colour);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, screen.colour);
      gl.bindRenderbuffer(gl.RENDERBUFFER, screen.depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, screen.depth);
      return screen;
    },
    dispose() {
      freeScreen();
      this.waves.forEach(freeTarget);
      for (const p of Object.values(programs)) gl.deleteProgram(p.program);
      for (const b of [uv, index, instances]) gl.deleteBuffer(b);
      for (const v of [pool, field, empty]) gl.deleteVertexArray(v);
    },
  };
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function createVisuals(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available');
  let res = createResources(gl);

  let seed = 1234567;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const between = (a, b) => a + (b - a) * random();

  // Particles, packed at the front: x y z r vx vy vz, plus delay, thinning and poke strength.
  const body = new Float32Array(MAX_PARTICLES * STRIDE);
  const extra = new Float32Array(MAX_PARTICLES * 3);
  const packed = new Float32Array(MAX_PARTICLES * STRIDE);
  let count = 0;
  const threads = [];
  let pokes = [];
  const pokeData = new Float32Array(MAX_POKES * 4);

  let time = 0;
  let phase = 0;
  let waveDebt = 0;
  let playing = false;
  let quiet = 10;          // seconds since the last sound
  let coag = 1;
  let bass = 0;
  let bassHit = 0;
  let glow = 0;
  let push = 0;            // camera push-in on kicks
  let levels = [0, 0, 0, 0];
  let tanX = TAN_Y * 16 / 9;
  let tanY = TAN_Y;
  let scale = 1;
  let frameAvg = 16.7;
  let sinceScale = 0;
  let last = 0;
  let raf = 0;
  let dead = false;
  let side = 1;
  let touches = [];        // [x, y, strength], gathered until the next frame
  let stir = 0;            // 1 right after a touch: keeps the pool liquid without music
  let thrown = 0;          // seconds left before touch may throw drops again

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = () => (reduced.matches ? 0.3 : 1);

  // World position for a horizontal screen coordinate (-1..1) at distance d.
  const worldX = (ndc, d) => ndc * d * Math.min(tanX, TAN_Y * 1.9);

  const poke = (x, z, radius, impulse) => {
    if (pokes.length < MAX_POKES * 4) pokes.push([x, z, radius, impulse]);
  };

  function add(x, y, z, vx, vy, vz, r, delay = 0, thinning = 0, dent = 0) {
    if (count >= MAX_PARTICLES) return;
    body.set([x, y, z, r, vx, vy, vz], count * STRIDE);
    extra.set([delay, thinning, dent], count * 3);
    count++;
  }

  // A sheet thrown up by an impact. Every launch angle and moment varies smoothly, so the
  // particles start as one skin; gravity and stretching tear it into ligaments, then beads.
  function crown({ x, z, dir, arc, n, tips, out, up, start, spread, r }) {
    const whole = arc > 6;
    const fingers = [];
    for (let i = 0; i < tips; i++) {
      fingers.push({ a: ((i + between(0.2, 0.8)) / tips - 0.5) * arc, h: between(0.35, 1), w: between(0.055, 0.10) * (13 / tips) * (arc / 6.283) });
    }
    const wobble = between(0, 6.28);
    for (let i = 0; i < n; i++) {
      const u = ((i * 0.61803399) % 1) - 0.5;
      const q = ((i + random()) / n) ** 0.85;  // 0: rim, 1: last liquid to leave
      const a = u * arc;
      let finger = 0;
      for (const g of fingers) {
        let da = Math.abs(a - g.a);
        if (whole) da = Math.min(da, arc - da);
        finger = Math.max(finger, g.h * Math.exp(-((da / g.w) ** 2)));
      }
      const edge = whole ? 1 : Math.cos(u * Math.PI) ** 0.7;
      const lump = 1 + 0.10 * Math.sin(a * 3 + wobble) + 0.05 * Math.sin(a * 5 - wobble);
      const early = (1 - q) ** 1.6;
      const vy = up * edge * lump * ((1 - q) * 0.78 + 0.10 + finger * early * 0.62);
      const vr = out * lump * (1 - 0.55 * q) * (0.9 + 0.22 * finger * early);
      const t = dir + a;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const jitter = 0.018;
      add(x + c * start, 0, z + s * start,
        c * vr + between(-jitter, jitter), vy + between(-jitter, jitter), s * vr + between(-jitter, jitter),
        r * (0.62 + 0.50 * early + 0.45 * finger * early), q * spread, 0.55, i % 24 ? 0 : 1);
    }
  }

  function kick(v) {
    const d = between(5.9, 6.5);
    const x = worldX(between(0.14, 0.34), d);
    const power = (0.7 + 0.3 * v) * (0.45 + 0.55 * motion());
    crown({ x, z: -d, dir: 0, arc: Math.PI * 2, n: reduced.matches ? 700 : 2300, tips: 15, out: 1.55 * power, up: 4.1 * power, start: 0.26, spread: 0.10, r: 0.052 });
    // The rebound: a thick column that pinches off a bead.
    for (let i = 0; i < 90; i++) {
      const q = i / 90;
      add(x + between(-0.02, 0.02), -0.05, -d + between(-0.02, 0.02), between(-0.03, 0.03), 3.7 * power * (1 - q * 0.8), between(-0.03, 0.03),
        (i < 14 ? 0.095 : 0.050 + 0.03 * q), 0.20 + q * 0.07, 0.35, i < 4 ? 2 : 0);
    }
    poke(x, -d, 0.42, -9.5 * power);
    glow = Math.min(1, glow + 0.75 * v);
    push = motion() * v;
  }

  function snare(v) {
    side = -side;
    const d = between(5.2, 6.2);
    const x = worldX(0.24 + side * 0.36, d);
    const power = (0.7 + 0.3 * v) * (0.45 + 0.55 * motion());
    const dir = side > 0 ? -0.1 : Math.PI + 0.1;
    crown({ x, z: -d, dir, arc: 2.3, n: reduced.matches ? 350 : 1200, tips: 9, out: 3.5 * power, up: 3.1 * power, start: 0.10, spread: 0.075, r: 0.046 });
    const n = reduced.matches ? 10 : 90;
    for (let i = 0; i < n; i++) {
      const a = dir + between(-0.6, 0.6);
      const out = between(1.6, 6.2) * power;
      add(x, 0.05, -d, Math.cos(a) * out, between(1.2, 3.8) * power, Math.sin(a) * out * 0.5, 0.016 + 0.042 * random() ** 3, 0.01, 0, i % 6 ? 0 : 1);
    }
    poke(x, -d, 0.26, -6 * power);
  }

  function hat(v, open) {
    const spots = reduced.matches ? 2 : open ? 12 : 7;
    for (let s = 0; s < spots; s++) {
      const d = between(4.6, 8.8);
      const x = worldX(between(-0.45, 0.95), d);
      const n = reduced.matches ? 5 : 22;
      const up = between(1.3, open ? 3.1 : 2.4) * (0.6 + 0.4 * v);
      for (let i = 0; i < n; i++) {
        const a = between(0, Math.PI * 2);
        const out = between(0.1, 0.75);
        add(x + Math.cos(a) * 0.04, 0, -d + Math.sin(a) * 0.04, Math.cos(a) * out, up * between(0.45, 1), Math.sin(a) * out,
          between(0.013, 0.027), between(0, 0.02), 0, i % 8 ? 0 : 0.5);
      }
      poke(x, -d, 0.11, -2.4);
    }
  }

  function thread(kind, v, midi) {
    const u = clamp((midi - 48) / 36);
    const d = between(5.5, 7.0);
    const x = worldX(clamp(-0.36 + u * 1.18 + between(-0.05, 0.05), -0.45, 0.88), d);
    threads.push({
      x, z: -d, age: 0, seed: between(0, 6.28),
      height: (1.0 + u * 1.15) * (0.75 + 0.25 * v) * (0.45 + 0.55 * motion()),
      radius: kind === 7 ? 0.050 : 0.066,
      life: kind === 7 ? 0.32 : 0.50,
    });
    if (threads.length > MAX_THREADS) threads.shift();
  }

  // Bead k of a filament: a wide foot, a waist that narrows, and a heavy tip.
  function threadBead(t, k) {
    const s = k / (THREAD_BEADS - 1);
    const g = clamp(t.age / t.life);
    const rise = 1 - (1 - g) ** 2.6;
    const y = t.height * rise * s;
    const sway = 0.13 * g * motion() * Math.sin(s * 3.1);
    const waist = 1 - 0.72 * g * Math.sin(Math.min(1, s * 1.08) * Math.PI) ** 0.8;
    const necks = 1 + 0.30 * g * g * Math.sin(s * 21 + t.seed);
    const tip = Math.exp(-(((s - 0.97) / 0.035) ** 2));
    const foot = 0.9 * Math.exp(-s * 9);
    return [
      t.x + sway * Math.sin(t.seed + s * 2.2), y, t.z + sway * 0.5 * Math.cos(t.seed * 1.7 + s * 3),
      t.radius * Math.max(waist * necks * 0.8 + foot, tip * 1.75),
      0, t.height * 2.6 * (1 - g) ** 1.6 / t.life * s, 0,
    ];
  }

  // A ripple under the finger; a strong touch also throws a few drops that merge in flight.
  function feel(x, y, s) {
    // The point of the pool behind the touch. Above the horizon it lands on the far water.
    const rise = HORIZON - (1 - y * 2);
    const d = rise > 0 ? clamp(EYE / (rise * tanY), 3.6, 11) : 11;
    const wx = (x * 2 - 1) * d * tanX;
    poke(wx, -d, 0.12 + 0.20 * s, -5 * s * motion());
    if (s < 0.6 || thrown > 0 || count > MAX_PARTICLES * 0.8) return;
    thrown = TOUCH_GAP;
    // Touching the air drips from that height, touching the pool splashes out of it.
    const air = rise <= 0.05;
    const dd = air ? 6 : d;
    const ax = (x * 2 - 1) * dd * tanX;
    const ay = air ? Math.max(0, EYE + (1 - y * 2 - HORIZON) * dd * tanY) : 0;
    const power = (0.5 + 0.5 * s) * (0.45 + 0.55 * motion());
    const beads = reduced.matches ? 4 : 12;
    for (let k = 0; k < 4; k++) {
      const a = between(0, Math.PI * 2);
      const vx = Math.cos(a) * between(0.2, 0.8) * power;
      const vz = Math.sin(a) * between(0.2, 0.5) * power;
      const vy = (air ? between(-0.2, 0.9) : between(1.4, 2.6)) * power;
      for (let i = 0; i < beads; i++) {
        add(ax + between(-0.03, 0.03), ay + between(-0.02, 0.04), -dd + between(-0.03, 0.03),
          vx + between(-0.08, 0.08), vy + between(-0.15, 0.15), vz + between(-0.08, 0.08),
          between(0.022, 0.046), 0, 0.15, i ? 0 : 0.8);
      }
    }
  }

  function simulate(dt) {
    quiet += dt;
    thrown -= dt;
    stir = Math.max(0, stir - dt / 1.6);
    for (const t of touches) feel(t[0], t[1], t[2]);
    if (touches.length) coag = Math.min(coag, 0.3);
    touches = [];
    const sounding = playing && quiet < 1.4;
    const target = sounding ? 0 : 1 - 0.8 * stir;
    coag += (target - coag) * Math.min(1, dt * (target > coag ? 0.9 : 6));
    const slow = dt * (1 - 0.82 * coag);
    time += slow;
    glow *= Math.exp(-dt * 4.5);
    push *= Math.exp(-dt * 5);

    bassHit *= Math.exp(-dt * 1.9);
    const want = playing ? Math.max(levels[1], bassHit) : 0;
    bass += (want - bass) * Math.min(1, dt * (want > bass ? 7 : 2.0));
    phase += slow * (2.4 + bass * 1.4) * (0.35 + 0.65 * motion());

    for (let i = threads.length - 1; i >= 0; i--) {
      const t = threads[i];
      t.age += slow;
      poke(t.x, t.z, 0.20, 55 * slow);
      if (t.age < t.life) continue;
      // It lets go: the tip flies on, the rest falls back as a string of beads.
      for (let k = 1; k < THREAD_BEADS; k++) {
        const b = threadBead(t, k);
        const s = k / THREAD_BEADS;
        add(b[0], b[1], b[2], between(-0.06, 0.06), s > 0.9 ? 1.1 : between(-0.9, -0.5) * (1 - s), between(-0.06, 0.06), b[3], 0, 0.3, k % 14 ? 0 : 1);
      }
      threads.splice(i, 1);
    }

    for (let i = count - 1; i >= 0; i--) {
      const o = i * STRIDE;
      const e = i * 3;
      if (extra[e] > 0) { extra[e] -= slow; continue; }
      body[o + 5] -= GRAVITY * slow;
      body[o] += body[o + 4] * slow;
      body[o + 1] += body[o + 5] * slow;
      body[o + 2] += body[o + 6] * slow;
      body[o + 3] *= 1 - extra[e + 1] * slow;
      if (body[o + 1] < -0.09 && body[o + 5] < 0) {
        if (extra[e + 2]) poke(body[o], body[o + 2], 0.07 + body[o + 3], -1.5 * extra[e + 2]);
        count--;
        body.copyWithin(o, count * STRIDE, (count + 1) * STRIDE);
        extra.copyWithin(e, count * 3, (count + 1) * 3);
      }
    }
    waveDebt = Math.min(waveDebt + slow, WAVE_STEP * 7);
  }

  const bind = (unit, texture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  };
  const into = (t) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.buffer : null);
    gl.viewport(0, 0, t ? t.w : gl.drawingBufferWidth, t ? t.h : gl.drawingBufferHeight);
  };
  const fullscreen = () => {
    gl.bindVertexArray(res.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  function use(p) {
    gl.useProgram(p.program);
    const drift = motion() * (1 - 0.8 * coag);
    const zoom = 1 - 0.022 * push;
    gl.uniform2f(p.u('uTan'), tanX * zoom, tanY * zoom);
    gl.uniform2f(p.u('uCam'), 0.10 * Math.sin(time * 0.23) * drift, EYE + 0.05 * Math.sin(time * 0.31) * drift);
    gl.uniform1f(p.u('uCoag'), coag);
    gl.uniform1f(p.u('uGlow'), glow);
    gl.uniform1f(p.u('uTime'), time);
    gl.uniform1f(p.u('uBass'), bass * motion());
    gl.uniform1f(p.u('uPhase'), phase);
    gl.uniform1i(p.u('uWave'), 1);
    return p;
  }

  function stepWaves() {
    const p = res.programs.wave;
    gl.useProgram(p.program);
    gl.uniform1i(p.u('uWave'), 0);
    while (waveDebt >= WAVE_STEP) {
      waveDebt -= WAVE_STEP;
      const now = pokes.splice(0, MAX_POKES);
      now.forEach((k, i) => pokeData.set(k, i * 4));
      gl.uniform4fv(p.u('uPoke'), pokeData);
      gl.uniform1i(p.u('uPokes'), now.length);
      into(res.waves[1]);
      bind(0, res.waves[0].texture);
      fullscreen();
      res.waves.reverse();
    }
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const cw = canvas.clientWidth || canvas.width || 1;
    const ch = canvas.clientHeight || canvas.height || 1;
    // Never exceed about 1080p worth of pixels before adaptive scaling.
    const cap = Math.min(1, Math.sqrt(2.3e6 / (cw * ch * dpr * dpr)));
    const w = Math.max(2, Math.round(cw * dpr * cap * scale));
    const h = Math.max(2, Math.round(ch * dpr * cap * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const aspect = cw / ch;
    tanX = Math.max(TAN_Y * aspect, TAN_Y * 1.25);
    tanY = tanX / aspect;
  }

  function drawField(t, mirror, n) {
    into(t);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!n) return;
    const p = use(res.programs.field);
    gl.uniform1f(p.u('uMirror'), mirror ? -1 : 1);
    gl.uniform1f(p.u('uLevel'), 0.12 * bass);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(res.field);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
  }

  function pack() {
    let n = 0;
    for (const t of threads) {
      for (let k = 0; k < THREAD_BEADS; k++) packed.set(threadBead(t, k), n++ * STRIDE);
    }
    for (let i = 0; i < count && n < MAX_PARTICLES; i++) {
      if (extra[i * 3] > 0) continue;
      const o = i * STRIDE;
      for (let k = 0, q = n * STRIDE; k < STRIDE; k++) packed[q + k] = body[o + k];
      n++;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, res.instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed, 0, n * STRIDE);
    return n;
  }

  function render() {
    resize();
    const s = res.screen(gl.drawingBufferWidth, gl.drawingBufferHeight);
    const { programs } = res;
    gl.disable(gl.DEPTH_TEST);
    stepWaves();
    bind(1, res.waves[0].texture);
    const n = pack();
    drawField(s.field, false, n);
    drawField(s.mirror, true, n);
    if (n) {
      const m = programs.smooth;
      gl.useProgram(m.program);
      gl.uniform1i(m.u('uField'), 0);
      const step = 0.0022;
      for (const [a, b, x, y] of [[s.field, s.spare, step * s.h / s.w, 0], [s.spare, s.field, 0, step]]) {
        into(b);
        bind(0, a.texture);
        gl.uniform2f(m.u('uDir'), x, y);
        fullscreen();
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, s.msaa);
    gl.viewport(0, 0, s.w, s.h);
    use(programs.sky);
    fullscreen();
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const p = use(programs.pool);
    bind(2, s.mirror.texture);
    gl.uniform1i(p.u('uMirrorField'), 2);
    gl.uniform2f(p.u('uSize'), s.w, s.h);
    gl.bindVertexArray(res.pool);
    gl.drawElements(gl.TRIANGLES, res.poolCount, gl.UNSIGNED_INT, 0);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.msaa);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.scene.buffer);
    gl.blitFramebuffer(0, 0, s.w, s.h, 0, 0, s.w, s.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    into(s.lit);
    const l = use(programs.splash);
    bind(0, s.scene.texture);
    bind(2, s.field.texture);
    gl.uniform1i(l.u('uScene'), 0);
    gl.uniform1i(l.u('uField'), 2);
    fullscreen();

    gl.useProgram(programs.down.program);
    gl.uniform1i(programs.down.u('uScene'), 0);
    let from = s.lit;
    s.down.forEach((t, i) => {
      into(t);
      gl.uniform1f(programs.down.u('uFirst'), i ? 0 : 1);
      bind(0, from.texture);
      fullscreen();
      from = t;
    });
    gl.useProgram(programs.up.program);
    gl.uniform1i(programs.up.u('uScene'), 0);
    gl.enable(gl.BLEND);
    for (let i = s.up.length - 1; i >= 0; i--) {
      into(s.up[i]);
      gl.blendFunc(gl.ONE, gl.ZERO);
      bind(0, from.texture);
      fullscreen();
      gl.blendFunc(gl.ONE, gl.ONE);
      bind(0, s.down[i].texture);
      fullscreen();
      from = s.up[i];
    }
    gl.disable(gl.BLEND);

    into(null);
    const e = use(programs.lens);
    bind(0, s.lit.texture);
    bind(2, s.down[1].texture);
    bind(3, from.texture);
    gl.uniform1i(e.u('uScene'), 0);
    gl.uniform1i(e.u('uSoft'), 2);
    gl.uniform1i(e.u('uBloom'), 3);
    fullscreen();
    gl.bindVertexArray(null);
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const ms = last ? now - last : 16.7;
    last = now;
    // Adaptive resolution: back off when frames are slow, recover carefully.
    if (ms < 100) frameAvg += (ms - frameAvg) * 0.05;
    sinceScale += ms;
    if (frameAvg > 21 && scale > 0.5 && sinceScale > 1000) {
      scale = Math.max(0.5, scale * 0.85);
      sinceScale = 0;
    } else if (frameAvg < 17.5 && scale < 1 && sinceScale > 5000) {
      scale = Math.min(1, scale * 1.1);
      sinceScale = 0;
    }
    simulate(Math.min(ms / 1000, 1 / 20));
    render();
    api.onFrame?.();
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
    res = createResources(gl);
    start();
  };
  document.addEventListener('visibilitychange', onVisibility);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  const api = {
    onFrame: null, // called right after each draw, while the WebGL canvas can still be copied
    // x, y: 0..1 from the canvas top left. Cheap: the work happens once, in the next frame.
    touch(x, y, strength = 0.5) {
      if (dead || document.hidden || !Number.isFinite(x + y + strength) || strength <= 0) return;
      const u = clamp(x);
      const v = clamp(y);
      const s = clamp(strength);
      const near = touches.find((t) => Math.abs(t[0] - u) < 0.05 && Math.abs(t[1] - v) < 0.05)
        ?? (touches.length < MAX_TOUCHES ? null : touches[MAX_TOUCHES - 1]);
      if (near) {
        near[0] = u;
        near[1] = v;
        near[2] = Math.max(near[2], s);
      } else touches.push([u, v, s]);
      stir = 1;
      start();
    },
    event(kind, velocity = 1, midi = 60) {
      if (dead || kind === 8 || document.hidden) return;
      quiet = 0;
      if (playing) coag = Math.min(coag, 0.25);
      const v = clamp(velocity, 0, 1.5);
      if (kind === 0) kick(v);
      else if (kind === 1 || kind === 4) snare(v);
      else if (kind === 2 || kind === 3) hat(v, kind === 3);
      else if (kind === 5) {
        bassHit = Math.min(1, 0.55 + 0.45 * v);
        poke(worldX(0.2, 6.6), -6.6, 1.1, 2.6 * v);
      } else if (kind === 6 || kind === 7) thread(kind, v, midi);
    },
    levels(values) {
      levels = [values[0] || 0, values[1] || 0, values[2] || 0, values[3] || 0];
      if (Math.max(...levels) > 0.02) quiet = 0;
    },
    setPlaying(value) {
      playing = Boolean(value);
      if (playing) quiet = 0;
      else {
        levels = [0, 0, 0, 0];
        bassHit = 0;
      }
    },
    destroy() {
      if (dead) return;
      dead = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      res.dispose();
    },
  };
  start();
  return api;
}
