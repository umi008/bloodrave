class P extends AudioWorkletProcessor {
  constructor({ processorOptions: { module } }) {
    super()
    const e = this.e = new WebAssembly.Instance(module, {}).exports
    e.__wasm_call_ctors?.()
    this.h = e.br_new()
    this.l = e.blood_alloc(512, 16) >>> 0
    this.r = e.blood_alloc(512, 16) >>> 0
    this.peak = 0; this.kicks = 0; this.last = 0; this.bad = 0
    this.port.onmessage = () => this.port.postMessage({ peak: this.peak, kicks: this.kicks, bad: this.bad, frames: currentFrame, bytes: e.memory.buffer.byteLength })
  }
  process(_, [out]) {
    const n = out[0].length
    this.e.br_render(this.h, this.l, n, this.r, n)
    out[0].set(new Float32Array(this.e.memory.buffer, this.l, n))
    out[1].set(new Float32Array(this.e.memory.buffer, this.r, n))
    let p = 0
    for (const x of out[0]) { if (!Number.isFinite(x)) this.bad++; p = Math.max(p, Math.abs(x)) }
    if (p > 0.1 && this.last < 0.02) this.kicks++
    this.last = Math.max(p, this.last * 0.97)
    this.peak = Math.max(this.peak, p)
    return true
  }
}
registerProcessor('spike', P)
