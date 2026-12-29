// The blood pool. Analytic liquid surfaces drawn as meshes: a heightfield grid, crown sheets,
// stretching filaments and instanced droplets, all with the same reflective material.
// Rasterizing instead of raymarching keeps silhouettes crisp and fits a laptop iGPU.
import { compile, MATERIAL } from './gl.js';

const EYE = 1.6;          // camera height above the resting surface
const HORIZON = 0.2;      // NDC height of the horizon: the pool fills the lower 60%
const TAN_Y = 0.364;
const NEAR = 0.4;
const FAR = 40;
const MAX_RIPPLES = 20;
const MAX_CROWNS = 6;
const MAX_THREADS = 12;
const MAX_DROPS = 900;
const GRAVITY = 7.5;

const CAMERA = `
uniform vec2 uTan;
vec4 project(vec3 p) {
  float d = -p.z;
  float z = (d - ${NEAR.toFixed(1)}) / ${(FAR - NEAR).toFixed(1)} * 2.0 - 1.0;
  return vec4(p.x / uTan.x, ${HORIZON} * d + (p.y - ${EYE}) / uTan.y, z * d, d);
}
`;

const SURFACE = `
uniform float uTime;
uniform float uBass;
uniform float uPhase;
uniform float uMotion;
uniform vec4 uRip[${MAX_RIPPLES}];  // x, z, age, amplitude
uniform vec4 uRipP[${MAX_RIPPLES}]; // speed, wave number, decay, width
uniform int uRipN;

float surface(vec2 p) {
  float t = uTime;
  // Resting undulation: just enough curvature to catch the lights.
  float h = 0.030 * sin(p.x * 1.3 + p.y * 0.7 + t * 0.6) * sin(p.y * 1.1 - p.x * 0.4 - t * 0.45)
          + 0.016 * sin(p.x * 2.9 - p.y * 1.7 - t * 0.9) + 0.010 * sin(p.y * 3.7 + p.x * 1.9 + t * 0.7);
  if (uBass > 0.001) {
    vec2 c = p - vec2(0.3, -7.6);
    float r = length(c);
    float swell = sin(r * 2.7 - uPhase) * exp(-r * 0.09);
    float roll = sin(p.x * 1.15 + uPhase * 0.55) * sin(p.y * 0.95 - uPhase * 0.4);
    h += uBass * (0.11 * swell + 0.08 * roll + 0.34 * exp(-r * r * 0.22) * (0.75 + 0.25 * sin(uPhase * 1.6)));
  }
  for (int i = 0; i < uRipN; i++) {
    vec4 a = uRip[i];
    vec4 b = uRipP[i];
    float r = length(p - a.xy);
    float x = r - b.x * a.z - 0.12;
    float env = exp(-a.z * b.z);
    h += a.w * env * cos(x * b.y) * exp(-x * x / (b.w * b.w)) / (1.0 + r * 0.35);
    // Cavity at the impact, rebounding into a small central jet.
    h -= a.w * exp(-r * r * 14.0) * cos(a.z * 13.0) * exp(-a.z * 4.5) * 1.6;
  }
  return h * (0.35 + 0.65 * uMotion);
}
`;

const POOL_VS = `${CAMERA}${SURFACE}
in vec2 aUv;
out vec3 vPos;
out vec3 vNormal;
void main() {
  float near = ${(EYE / (1 + HORIZON)).toFixed(4)} / uTan.y * 0.8; // just below the bottom edge
  float d = near * pow(${(FAR - 2).toFixed(1)} / near, aUv.y);
  vec2 p = vec2((aUv.x * 2.0 - 1.0) * (d * uTan.x * 1.12 + 0.3), -d);
  float e = 0.012 + d * 0.003;
  float h = surface(p);
  vPos = vec3(p.x, h, p.y);
  vNormal = vec3(h - surface(p + vec2(e, 0.0)), e, h - surface(p + vec2(0.0, e)));
  gl_Position = project(vPos);
}`;

// Crown and side splash: a flared sheet (mode 0) with a fat rim around its top edge (mode 1).
const CROWN_VS = `${CAMERA}${SURFACE}
in vec2 aUv;
uniform vec4 uC;   // x, z, radius, height
uniform vec4 uC2;  // spikes, direction, arc (radians), lean
uniform float uRim;
uniform float uThick;
out vec3 vPos;
out vec3 vNormal;
out float vThin;

vec3 sheet(float u, float v) {
  float a = uC2.y + (u - 0.5) * uC2.z;
  float edge = uC2.z > 6.0 ? 1.0 : pow(max(sin(u * 3.14159), 0.0), 0.6);
  float spike = pow(abs(cos(a * uC2.x * 0.5 + uC.x * 3.0)), 5.0);
  float uneven = 0.82 + 0.18 * sin(a * 3.0 + uC.y * 7.0) + 0.1 * sin(a * 7.0 + uC.x);
  float top = uC.w * (0.38 + 0.62 * spike) * uneven * edge;
  float r = uC.z * (1.0 + uC2.w * v * v) + 0.30 * uC.z * pow(1.0 - v, 4.0);
  r *= 1.0 + 0.045 * sin(a * uC2.x * 1.3 + v * 9.0) * v;
  r *= 1.0 + 0.05 * spike * v;
  r *= 1.0 + 0.05 * sin(v * 5.0 + a * 2.0 + uC.x * 5.0) * v; // slow bulges catch the lights
  vec2 p = uC.xy + vec2(cos(a), sin(a)) * r;
  return vec3(p.x, v * top - 0.015, p.y);
}

void main() {
  vec3 pos, n;
  if (uRim < 0.5) {
    pos = sheet(aUv.x, aUv.y);
    vec3 du = sheet(aUv.x + 0.002, aUv.y) - pos;
    vec3 dv = sheet(aUv.x, aUv.y + 0.01) - pos;
    n = cross(dv, du);
    vThin = aUv.y;
  } else {
    vec3 c = sheet(aUv.x, 1.0);
    vec3 t = normalize(sheet(aUv.x + 0.002, 1.0) - c);
    vec3 b = normalize(cross(t, vec3(0.0, 1.0, 0.0)));
    vec3 m = cross(b, t);
    float a = aUv.y * 6.28318;
    n = b * cos(a) + m * sin(a);
    float a0 = uC2.y + (aUv.x - 0.5) * uC2.z;
    float spike = pow(abs(cos(a0 * uC2.x * 0.5 + uC.x * 3.0)), 14.0);
    float taper = uC2.z > 6.0 ? 1.0 : sin(aUv.x * 3.14159);
    pos = c + n * uThick * (0.7 + 1.5 * spike) * taper;
    vThin = 0.35;
  }
  pos.y += surface(pos.xz);
  vPos = pos;
  vNormal = n;
  gl_Position = project(pos);
}`;

// A filament pulled out of the pool: wide meniscus at the foot, thin waist, bead at the tip.
const THREAD_VS = `${CAMERA}${SURFACE}
in vec2 aUv;
uniform vec4 uT;   // x, z, height, radius
uniform vec3 uT2;  // waist (1 = thick, 0 = about to snap), sway, seed
out vec3 vPos;
out vec3 vNormal;
out float vThin;

vec3 centre(float v) {
  float bend = sin(v * 3.14159) * uT2.y;
  return vec3(uT.x + bend * sin(uT2.z + v * 2.0), v * uT.z, uT.y + bend * 0.5 * cos(uT2.z * 1.7 + v * 3.0));
}
float radius(float v) {
  float tip = clamp((v - 0.86) / 0.14, 0.0, 1.0);
  float bead = 1.9 * sqrt(max(1.0 - pow(2.0 * tip - 1.0, 2.0), 0.0)) * step(0.86, v);
  float foot = 7.0 * exp(-v * 16.0) + 1.3 * exp(-v * 5.0);
  float waist = mix(0.22, 0.85, uT2.x);
  float body = (waist + 0.25 * (1.0 - sin(v * 3.14159))) * (1.0 - smoothstep(0.985, 1.0, v));
  float beads = 1.0 + 0.22 * sin(v * 26.0 + uT2.z) * (1.0 - uT2.x);
  return uT.w * max(foot + body * beads, bead);
}
vec3 surf(float u, float v) {
  float a = u * 6.28318;
  return centre(v) + vec3(cos(a), 0.0, sin(a)) * radius(v);
}
void main() {
  float v = aUv.y;
  vec3 pos = surf(aUv.x, v);
  float r = radius(v);
  float slope = (radius(min(v + 0.004, 1.0)) - radius(max(v - 0.004, 0.0))) / (0.008 * max(uT.z, 0.01));
  float a = aUv.x * 6.28318;
  vec3 n = normalize(vec3(cos(a), -slope, sin(a)));
  if (v > 0.998) n = vec3(0.0, 1.0, 0.0);
  pos.y += surface(centre(0.0).xz) * (1.0 - v * 0.5) - 0.02;
  vPos = pos;
  vNormal = n;
  vThin = clamp(1.0 - r / (uT.w * 1.6), 0.0, 1.0);
  gl_Position = project(pos);
}`;

const DROP_VS = `${CAMERA}
in vec3 aPos;
in vec4 aCentre; // xyz, radius
in vec3 aVel;
out vec3 vPos;
out vec3 vNormal;
out float vThin;
void main() {
  float speed = length(aVel);
  vec3 dir = speed > 0.001 ? aVel / speed : vec3(0.0, 1.0, 0.0);
  float s = 1.0 + min(speed * 0.3, 2.4);
  float along = dot(aPos, dir);
  float shrink = 1.0 / sqrt(sqrt(s));
  vec3 p = (aPos + dir * along * (s - 1.0)) * aCentre.w * shrink;
  vNormal = aPos - dir * along * (1.0 - 1.0 / s);
  vPos = aCentre.xyz + p;
  vThin = 0.3;
  gl_Position = project(vPos);
}`;

const FS = (thin) => `${MATERIAL}
in vec3 vPos;
in vec3 vNormal;
${thin ? 'in float vThin;' : 'const float vThin = 0.0;'}
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vec3(0.0, ${EYE}, 0.0) - vPos);
  if (dot(n, v) < 0.0) n = normalize(n - 2.0 * dot(n, v) * v); // sheets are two-sided
  if (uCoag > 0.01) {
    // A wrinkled skin forms as it sets.
    vec2 q = vPos.xz * 3.2;
    float a = noise(q), b = noise(q + vec2(0.35, 0.0)), c = noise(q + vec2(0.0, 0.35));
    n = normalize(n + vec3(a - b, 0.0, a - c) * 0.45 * uCoag * smoothstep(14.0, 5.0, -vPos.z));
  }
  vec3 col = bloodShade(n, v, vThin);
  float d = -vPos.z;
  col *= smoothstep(30.0, 7.0, d);
  float side = vPos.x / (d * 0.65);
  col *= 1.0 - 0.45 * smoothstep(0.0, -1.0, side) * smoothstep(6.0, 13.0, d); // calm upper left
  col *= 1.0 - 0.35 * uCoag;
  vec3 s = toScreen(col);
  s += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(s, 1.0);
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

function sphere(nu, nv) {
  const { uv, index } = grid(nu, nv);
  const pos = new Float32Array((uv.length / 2) * 3);
  for (let i = 0; i < uv.length / 2; i++) {
    const a = uv[i * 2] * Math.PI * 2;
    const b = (uv[i * 2 + 1] - 0.5) * Math.PI;
    pos.set([Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)], i * 3);
  }
  return { pos, index };
}

function createResources(gl) {
  const programs = {
    pool: compile(gl, POOL_VS, FS(false)),
    crown: compile(gl, CROWN_VS, FS(true)),
    thread: compile(gl, THREAD_VS, FS(true)),
    drop: compile(gl, DROP_VS, FS(true)),
  };
  const buffers = [];
  const vaos = [];
  const buffer = (target, data, usage = gl.STATIC_DRAW) => {
    const b = gl.createBuffer();
    buffers.push(b);
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, usage);
    return b;
  };
  const attribute = (program, name, size, stride = 0, offset = 0, divisor = 0) => {
    const loc = gl.getAttribLocation(program.program, name);
    if (loc < 0) return;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(loc, divisor);
  };
  const vao = (setup) => {
    const v = gl.createVertexArray();
    vaos.push(v);
    gl.bindVertexArray(v);
    setup();
    gl.bindVertexArray(null);
    return v;
  };
  const gridMesh = (program, nu, nv) => {
    const g = grid(nu, nv);
    return {
      count: g.index.length,
      vao: vao(() => {
        buffer(gl.ARRAY_BUFFER, g.uv);
        attribute(program, 'aUv', 2);
        buffer(gl.ELEMENT_ARRAY_BUFFER, g.index);
      }),
    };
  };
  const s = sphere(14, 10);
  let instances;
  const drop = {
    count: s.index.length,
    vao: vao(() => {
      buffer(gl.ARRAY_BUFFER, s.pos);
      attribute(programs.drop, 'aPos', 3);
      instances = buffer(gl.ARRAY_BUFFER, MAX_DROPS * 28, gl.DYNAMIC_DRAW);
      attribute(programs.drop, 'aCentre', 4, 28, 0, 1);
      attribute(programs.drop, 'aVel', 3, 28, 16, 1);
      buffer(gl.ELEMENT_ARRAY_BUFFER, s.index);
    }),
  };
  return {
    programs,
    pool: gridMesh(programs.pool, 360, 300),
    crown: gridMesh(programs.crown, 220, 14),
    rim: gridMesh(programs.crown, 220, 10),
    thread: gridMesh(programs.thread, 18, 90),
    drop,
    instances,
    dispose() {
      for (const p of Object.values(programs)) gl.deleteProgram(p.program);
      for (const b of buffers) gl.deleteBuffer(b);
      for (const v of vaos) gl.deleteVertexArray(v);
    },
  };
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function createVisuals(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available');
  let res = createResources(gl);

  let seed = 1234567;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const between = (a, b) => a + (b - a) * random();

  const ripples = [];
  const crowns = [];
  const threads = [];
  const drops = [];
  const instanceData = new Float32Array(MAX_DROPS * 7);
  const ripA = new Float32Array(MAX_RIPPLES * 4);
  const ripB = new Float32Array(MAX_RIPPLES * 4);

  let time = 0;
  let phase = 0;
  let playing = false;
  let quiet = 10;          // seconds since the last sound
  let coag = 1;
  let bass = 0;
  let bassHit = 0;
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

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = () => (reduced.matches ? 0.3 : 1);

  // World position for a horizontal screen coordinate (-1..1) at distance d.
  const worldX = (ndc, d) => ndc * d * Math.min(tanX, TAN_Y * 1.9);

  const addRipple = (x, z, amp, speed = 2.6, k = 11, decay = 2.6, width = 0.45) => {
    ripples.push({ x, z, amp, speed, k, decay, width, age: 0 });
    if (ripples.length > MAX_RIPPLES) ripples.shift();
  };
  const addCrown = (c) => {
    crowns.push({ age: 0, ...c });
    if (crowns.length > MAX_CROWNS) crowns.shift();
  };
  const addDrop = (x, y, z, vx, vy, vz, r, delay = 0) => {
    if (drops.length >= MAX_DROPS) drops.shift();
    drops.push({ x, y, z, vx, vy, vz, r, delay, age: 0 });
  };

  function kick(v) {
    const d = between(6.6, 7.2);
    const x = worldX(between(0.14, 0.32), d);
    const power = (0.65 + 0.35 * v) * (0.4 + 0.6 * motion());
    addRipple(x, -d, 0.17 * power, 2.9, 10, 2.2, 0.55);
    addCrown({ x, z: -d, r0: 0.28, r1: 1.05, h: 0.82 * power, spikes: 13, dir: 0, arc: Math.PI * 2, lean: 0.34, life: 0.56, thick: 0.034 });
    // The drop that landed, and its rebound jet.
    addDrop(x, 0.55, -d, 0, -4.5, 0, 0.13 * power);
    addDrop(x, 0.2, -d, 0, 3.6 * power, 0, 0.095 * power, 0.14);
    addDrop(x, 0.1, -d, 0, 2.6 * power, 0, 0.06 * power, 0.17);
    const beads = reduced.matches ? 8 : 24;
    for (let i = 0; i < beads; i++) {
      const a = (i / beads) * Math.PI * 2 + between(-0.1, 0.1);
      const out = between(0.9, 1.8) * power;
      addDrop(x + Math.cos(a) * 0.55, 0.5 * power, -d + Math.sin(a) * 0.55,
        Math.cos(a) * out, between(1.3, 3.0) * power, Math.sin(a) * out, between(0.028, 0.068) * power, 0.07);
    }
  }

  function snare(v) {
    side = -side;
    const d = between(5.6, 6.4);
    const x = worldX(0.22 + side * 0.34, d);
    const power = (0.65 + 0.35 * v) * (0.4 + 0.6 * motion());
    const dir = side > 0 ? -0.15 : Math.PI + 0.15;
    addCrown({ x, z: -d, r0: 0.12, r1: 0.8, h: 0.66 * power, spikes: 21, dir, arc: 2.6, lean: 0.35, life: 0.34, thick: 0.034 });
    addRipple(x, -d, 0.07 * power, 4.2, 20, 5, 0.3);
    const n = reduced.matches ? 10 : 60;
    for (let i = 0; i < n; i++) {
      const a = dir + between(-0.55, 0.55);
      const out = between(1.0, 6.0) * power;
      const reach = between(0.1, 0.8);
      addDrop(x + Math.cos(a) * reach, between(0.06, 0.4), -d + Math.sin(a) * reach * 0.5,
        Math.cos(a) * out, between(0.6, 3.4) * power, Math.sin(a) * out * 0.45, 0.02 + 0.055 * random() ** 2);
    }
  }

  function hat(v, open) {
    const spots = reduced.matches ? 2 : open ? 14 : 9;
    for (let s = 0; s < spots; s++) {
      const d = between(4.6, 9.5);
      const x = worldX(between(-0.55, 0.95), d);
      const n = reduced.matches ? 4 : 16;
      for (let i = 0; i < n; i++) {
        const a = between(0, Math.PI * 2);
        const out = between(0.1, 0.85);
        addDrop(x, 0.04, -d, Math.cos(a) * out, between(1.0, open ? 3.3 : 2.6) * (0.6 + 0.4 * v), Math.sin(a) * out,
          between(0.017, 0.036));
      }
      addRipple(x, -d, 0.016, 1.6, 34, 7, 0.16);
    }
  }

  function thread(kind, v, midi) {
    const u = clamp((midi - 48) / 36);
    const d = between(6.2, 7.8);
    const x = worldX(clamp(-0.42 + u * 1.22 + between(-0.05, 0.05), -0.5, 0.85), d);
    const height = (0.8 + u * 1.2) * (0.75 + 0.25 * v) * (0.45 + 0.55 * motion());
    threads.push({
      x, z: -d, height, age: 0, seed: between(0, 6.28),
      radius: kind === 7 ? 0.058 : 0.078,
      snap: kind === 7 ? 0.34 : 0.54,
      snapped: false,
    });
    if (threads.length > MAX_THREADS) threads.shift();
    addRipple(x, -d, 0.05, 1.8, 16, 3, 0.35);
  }

  function simulate(dt) {
    quiet += dt;
    const sounding = playing && quiet < 1.4;
    const target = sounding ? 0 : 1;
    coag += (target - coag) * Math.min(1, dt * (target ? 0.9 : 6));
    const slow = dt * (1 - 0.82 * coag);
    time += slow;

    bassHit *= Math.exp(-dt * 2.2);
    const want = playing ? Math.max(levels[1], bassHit) : 0;
    bass += (want - bass) * Math.min(1, dt * (want > bass ? 7 : 2.2));
    phase += slow * (2.6 + bass * 1.6) * (0.35 + 0.65 * motion());

    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.age += slow;
      if (r.age * r.decay > 4.5) ripples.splice(i, 1);
    }
    for (let i = crowns.length - 1; i >= 0; i--) {
      crowns[i].age += slow;
      if (crowns[i].age >= crowns[i].life) crowns.splice(i, 1);
    }
    for (let i = threads.length - 1; i >= 0; i--) {
      const t = threads[i];
      t.age += slow;
      if (!t.snapped && t.age >= t.snap) {
        t.snapped = true;
        // The bead tears off and the neck breaks into droplets.
        addDrop(t.x, t.height, t.z, between(-0.2, 0.2), 0.9, 0, t.radius * 1.9);
        for (let k = 0; k < 5; k++) {
          addDrop(t.x, t.height * (0.45 + k * 0.1), t.z, between(-0.3, 0.3), between(-0.2, 0.7), between(-0.2, 0.2), t.radius * between(0.3, 0.65));
        }
      }
      if (t.age > t.snap + 0.3) threads.splice(i, 1);
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      const p = drops[i];
      if (p.delay > 0) { p.delay -= slow; continue; }
      p.age += slow;
      p.vy -= GRAVITY * slow;
      p.x += p.vx * slow;
      p.y += p.vy * slow;
      p.z += p.vz * slow;
      if (p.y < -0.02 && p.vy < 0) {
        if (p.r > 0.07) addRipple(p.x, p.z, p.r * 0.5, 2, 16, 3.2, 0.3);
        drops.splice(i, 1);
      }
    }
  }

  function setSurface(p) {
    gl.useProgram(p.program);
    gl.uniform2f(p.u('uTan'), tanX, tanY);
    gl.uniform1f(p.u('uCoag'), coag);
    gl.uniform1f(p.u('uTime'), time);
    gl.uniform1f(p.u('uBass'), bass);
    gl.uniform1f(p.u('uPhase'), phase);
    gl.uniform1f(p.u('uMotion'), motion());
    gl.uniform4fv(p.u('uRip'), ripA);
    gl.uniform4fv(p.u('uRipP'), ripB);
    gl.uniform1i(p.u('uRipN'), ripples.length);
  }

  function draw(mesh) {
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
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

  function render() {
    resize();
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0.012, 0.002, 0.003, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i];
      ripA.set([r.x, r.z, r.age, r.amp], i * 4);
      ripB.set([r.speed, r.k, r.decay, r.width], i * 4);
    }

    const { programs } = res;
    // Splashes first so the pool behind them is rejected by depth.
    if (crowns.length) {
      const p = programs.crown;
      setSurface(p);
      for (const c of crowns) {
        const t = c.age / c.life;
        const radius = c.r0 + (c.r1 - c.r0) * (1 - (1 - t) * (1 - t));
        const height = c.h * Math.pow(Math.sin(Math.PI * clamp(0.1 + t * 0.9)), 0.8);
        gl.uniform4f(p.u('uC'), c.x, c.z, radius, height);
        gl.uniform4f(p.u('uC2'), c.spikes, c.dir, c.arc, c.lean);
        gl.uniform1f(p.u('uThick'), c.thick * (1 - 0.6 * t * t));
        gl.uniform1f(p.u('uRim'), 0);
        draw(res.crown);
        gl.uniform1f(p.u('uRim'), 1);
        draw(res.rim);
      }
    }
    if (threads.length) {
      const p = programs.thread;
      setSurface(p);
      for (const t of threads) {
        const grow = clamp(t.age / t.snap);
        let height = t.height * (1 - Math.pow(1 - grow, 2.4));
        let waist = 1 - grow * grow;
        let radius = t.radius;
        if (t.snapped) {
          const back = clamp((t.age - t.snap) / 0.3);
          height = t.height * 0.42 * (1 - back);
          waist = 0.5 + 0.5 * back;
          radius *= 1 - back * back;
        }
        gl.uniform4f(p.u('uT'), t.x, t.z, Math.max(height, 0.02), radius);
        gl.uniform3f(p.u('uT2'), waist, 0.09 * grow * motion(), t.seed);
        draw(res.thread);
      }
    }

    let n = 0;
    for (const p of drops) {
      if (p.delay > 0) continue;
      instanceData.set([p.x, p.y, p.z, p.r, p.vx, p.vy, p.vz], n * 7);
      n++;
    }
    if (n) {
      const p = programs.drop;
      gl.useProgram(p.program);
      gl.uniform2f(p.u('uTan'), tanX, tanY);
      gl.uniform1f(p.u('uCoag'), coag);
      gl.bindVertexArray(res.drop.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, res.instances);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instanceData, 0, n * 7);
      gl.drawElementsInstanced(gl.TRIANGLES, res.drop.count, gl.UNSIGNED_INT, 0, n);
    }

    setSurface(programs.pool);
    draw(res.pool);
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
  start();

  return {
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
        addRipple(worldX(0.05, 7.8), -7.8, 0.11 * v, 1.7, 4.5, 1.4, 1.1);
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
}
