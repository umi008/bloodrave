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

// Studio environment + material. `coag` (0..1) turns the surface dull, dark and matte.
export const MATERIAL = `
uniform float uCoag;

// A soft rectangular light seen in direction r: centre azimuth/elevation and half sizes, radians.
float softbox(vec3 r, float az, float el, float w, float h, float soft) {
  float a = atan(r.x, -r.z) - az;
  a = atan(sin(a), cos(a));
  float e = asin(clamp(r.y, -1.0, 1.0)) - el;
  return smoothstep(w + soft, w - soft, abs(a)) * smoothstep(h + soft, h - soft, abs(e));
}

vec3 environment(vec3 r, float rough) {
  float s = 0.07 + rough * 0.55;
  float dim = 1.0 - rough * 0.55;
  vec3 c = vec3(0.008, 0.002, 0.002);
  c += vec3(2.25, 2.05, 1.95) * softbox(r,  0.75, 0.66, 0.50, 0.11, s);       // key, upper right
  c += vec3(1.5, 1.35, 1.35) * softbox(r, -0.20, 0.95, 1.10, 0.09, s);       // long top strip
  c += vec3(1.9, 1.5, 1.4)   * softbox(r,  1.75, 0.30, 0.10, 0.55, s);       // right rim bar
  c += vec3(0.85, 0.5, 0.45) * softbox(r, -1.55, 0.38, 0.13, 0.40, s);       // left fill bar
  c += vec3(0.9, 0.75, 0.72) * softbox(r, -0.55, 0.50, 0.16, 0.055, s);      // small accent
  c += vec3(0.7, 0.55, 0.5)  * softbox(r,  0.10, 0.40, 0.75, 0.025, s);      // thin horizon line
  c += vec3(1.2, 1.1, 1.1)   * softbox(r,  3.14, 0.75, 1.40, 0.35, s * 3.0); // behind the camera
  c += vec3(0.075, 0.009, 0.008) * smoothstep(0.75, -0.1, r.y) * smoothstep(-0.6, 0.0, r.y); // warm room
  c += vec3(0.10, 0.008, 0.006) * max(-r.y, 0.0);
  return c * dim;
}

// thin: 0 for deep liquid, 1 for thin sheets and filaments that let warm light through.
vec3 bloodShade(vec3 n, vec3 v, float thin) {
  float nv = clamp(dot(n, v), 0.0, 1.0);
  vec3 r = reflect(-v, n);
  float rough = uCoag * 0.75;
  vec3 env = environment(r, rough);
  float fres = pow(1.0 - nv, 5.0);
  vec3 tint = mix(vec3(0.52, 0.006, 0.010), vec3(0.20, 0.008, 0.008), uCoag);
  vec3 col = env * tint * 1.25;                                    // coloured metallic reflection
  col += env * env * (0.045 + 0.55 * fres) * (1.0 - 0.85 * uCoag); // clear wet coat
  float wrap = clamp(dot(n, normalize(vec3(0.5, 0.8, 0.3))) * 0.5 + 0.5, 0.0, 1.0);
  col += vec3(0.022, 0.0006, 0.0008) * wrap * wrap;                // deep body colour
  col += vec3(0.30, 0.012, 0.004) * thin * (0.05 + 0.9 * pow(1.0 - nv, 2.0)) * (1.0 - 0.7 * uCoag);
  return col;
}

vec3 toScreen(vec3 c) {
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;
