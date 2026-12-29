// Last pass over the composed frame: camera punch, roll, whip and zoom blur, colour split and grain.
import { compile } from '/web/visuals/gl.js'

const VS = `
out vec2 vUv;
void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`
const FS = `
uniform sampler2D uImage;
uniform float uZoom, uRoll, uRush, uSplit, uTime, uExposure;
uniform vec2 uShift, uWhip;
in vec2 vUv;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 mirror(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }
void main() {
  vec2 a = vec2(16.0 / 9.0, 1.0);
  vec2 p = (vUv - 0.5) * a;
  float c = cos(uRoll), s = sin(uRoll);
  p = mat2(c, -s, s, c) * p / uZoom;
  float r2 = dot(p, p);
  vec3 sum = vec3(0.0);
  float jitter = hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5;
  bool moving = uRush > 0.001 || dot(uWhip, uWhip) > 1e-6;
  int n = moving ? 40 : 1;
  for (int i = 0; i < n; i++) {
    float t = n == 1 ? 0.0 : (float(i) + 0.5 + jitter) / float(n) - 0.5;
    vec2 q = p * (1.0 + uRush * t);
    for (int k = 0; k < 3; k++) {
      vec2 w = q * (1.0 + uSplit * float(k - 1) * (0.4 + 2.0 * r2));
      sum[k] += texture(uImage, mirror(w / a + 0.5 + uShift + uWhip * t))[k];
    }
  }
  vec3 col = sum / float(n) * uExposure;
  col += (hash(gl_FragCoord.xy * 0.71 + fract(uTime * 7.0) * 57.0) - 0.5) * 0.028 * (0.3 + col.r);
  outColor = vec4(col, 1.0);
}`

export function createLens(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true })
  const program = compile(gl, VS, FS)
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v])
  gl.bindVertexArray(gl.createVertexArray())
  return {
    canvas,
    draw(image, { zoom = 1, roll = 0, rush = 0, split = 0, x = 0, y = 0, whipX = 0, whipY = 0, exposure = 1, time = 0 }) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.useProgram(program.program)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      for (const [name, value] of Object.entries({ uZoom: zoom, uRoll: roll, uRush: rush, uSplit: split, uTime: time, uExposure: exposure })) gl.uniform1f(program.u(name), value)
      gl.uniform2f(program.u('uShift'), x, y)
      gl.uniform2f(program.u('uWhip'), whipX, whipY)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
  }
}
