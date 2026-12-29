// Small WebGL2 helpers and the shared "red chrome" material used by the pool and the logo.

export function compile(gl, vs, fs) {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${src}`);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const logs = gl.getAttachedShaders(program).map((s) => gl.getShaderInfoLog(s)).join('\n');
    throw new Error(`Shader error: ${gl.getProgramInfoLog(program)}\n${logs}`);
  }
  const cache = new Map();
  const u = (name) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(program, name));
    return cache.get(name);
  };
  return { program, u };
}

// Room lighting + blood material. `coag` (0..1) turns the surface dull, dark and matte.
// Light values are linear and may exceed 1: `toScreen` rolls them off.
export const MATERIAL = `
uniform float uCoag;
uniform float uGlow; // 0..1, lifts the back light on each kick

// A soft light seen in direction r. Gaussian falloff: a hard edge would read as a neon outline.
float lamp(vec3 r, float az, float el, float w, float h, float soft) {
  float a = atan(r.x, -r.z) - az;
  a = atan(sin(a), cos(a));
  float e = asin(clamp(r.y, -1.0, 1.0)) - el;
  vec2 q = vec2(max(abs(a) - w, 0.0), max(abs(e) - h, 0.0)) / soft;
  return exp(-dot(q, q));
}

// Luminance of the room. The blood gives it its colour.
float environment(vec3 r, float rough) {
  float s = 0.055 + rough * 0.5;
  float c = 0.006;
  c += (1.5 + 1.1 * uGlow) * lamp(r, 0.24, 0.15, 0.0, 0.10, s * 0.75); // low back light: the glitter path
  c += 0.10 * lamp(r, 0.20, 0.02, 0.3, 0.0, 0.16);                    // haze over the horizon
  c += 4.2 * lamp(r, 0.60, 0.74, 0.30, 0.02, s * 1.1);                // key strip, upper right
  c += 1.3 * lamp(r, -0.70, 0.95, 0.50, 0.03, s * 1.6);               // top strip, left
  c += 2.2 * lamp(r, 1.75, 0.35, 0.03, 0.40, s * 1.6);                // right rim
  c += 1.2 * lamp(r, -1.55, 0.35, 0.03, 0.36, s * 1.8);               // left rim
  c += 0.5 * lamp(r, 3.14, 0.85, 0.80, 0.10, 0.30);                   // behind the camera
  return c * (1.0 - rough * 0.6);
}

// Reflected light goes deep red, then red, and only the hottest core turns warm white.
vec3 redLight(float l) {
  float hot = max(l - 0.55, 0.0);
  return l * vec3(0.78, 0.014, 0.017) + hot * hot * vec3(0.45, 0.30, 0.23);
}

// thin: 0 for deep liquid, 1 for thin sheets and filaments that let the back light through.
// spray: 0 for the pool, 1 for airborne liquid, which catches more light and scatters it inside.
vec3 bloodShade(vec3 n, vec3 v, float thin, float spray) {
  float nv = clamp(dot(n, v), 0.0, 1.0);
  float fres = mix(0.20, 0.42, spray) + 0.6 * pow(1.0 - nv, 5.0);
  vec3 col = redLight(environment(reflect(-v, n), max(uCoag * 0.16, spray * 0.05)) * (1.0 + 1.5 * spray) * fres * (1.0 - 0.6 * uCoag));
  float wrap = clamp(dot(n, normalize(vec3(0.5, 0.8, 0.3))) * 0.5 + 0.5, 0.0, 1.0);
  col += mix(vec3(0.010, 0.0002, 0.0004), vec3(0.075, 0.0006, 0.0012), spray) * wrap * wrap * wrap;
  float back = clamp(dot(-v, normalize(vec3(0.24, 0.25, -1.0))), 0.0, 1.0);
  col += vec3(0.20, 0.003, 0.003) * thin * (0.25 + 0.75 * back * back) * (1.0 + 0.5 * uGlow) * (1.0 - 0.8 * uCoag);
  return col;
}

vec3 toScreen(vec3 c) {
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;
