// Runs on every device. Cheap energy trigger first, neural network second. Raw motion never leaves the device.
import { infer, prob } from './net.js';
const HP = (() => { const w = Math.tan(Math.PI * .5 / 50), n = 1 / (1 + Math.SQRT2 * w + w * w);   // 2nd-order Butterworth, 0.5 Hz
  return { b0: n, b1: -2 * n, b2: n, a1: 2 * (w * w - 1) * n, a2: (1 - Math.SQRT2 * w + w * w) * n }; })();
export class Detector {
  constructor(model, { floor = .004, ratio = 2.5, wait = 50, refractory = 100 } = {}) {
    Object.assign(this, { model, floor, ratio, wait, refractory });
    this.z = [[0, 0], [0, 0], [0, 0]]; this.buf = [0, 1, 2].map(() => new Float64Array(128));
    this.n = 0; this.sta = 0; this.lta = 1e-6; this.on = -1; this.quiet = 0; this.last = null; this.first = null; this.track = null;
  }
  push(ax, ay, az) {                              // one 50 Hz sample in g; returns a pick or null
    const a = [ax, ay, az]; let e = 0; this.first ??= a;
    for (let c = 0; c < 3; c++) {
      const x = a[c] - this.first[c], z = this.z[c], y = HP.b0 * x + z[0];
      z[0] = HP.b1 * x - HP.a1 * y + z[1]; z[1] = HP.b2 * x - HP.a2 * y;
      const b = this.buf[c]; b.copyWithin(0, 1); b[127] = y; e += y * y;
    }
    this.n++; this.sta += (e - this.sta) / 10;
    if (this.on < 0) this.lta += (e - this.lta) / Math.min(500, this.n);   // a plain average at first, so a noisy phone knows its own noise from the start
    if (this.track) { const m = Math.sqrt(e); if (m > this.track.max) this.track.max = m; if (this.n - this.track.from > 2000) this.track = null; }
    if (this.n < 150) return null;                // settle
    if (this.on < 0) {
      if (this.quiet > 0) { this.quiet--; return null; }
      if (this.sta > this.ratio * this.lta && Math.sqrt(this.sta) > this.floor) this.on = this.n;
      return null;
    }
    if (this.n - this.on < this.wait) return null;
    const onset = this.on; this.on = -1; this.quiet = this.refractory; this.lta = Math.max(this.lta, this.sta / 4);
    const pk = Math.max(...this.buf.map(b => { let m = 0; for (const v of b) m = Math.max(m, Math.abs(v)); return m; })) || 1e-9;
    const z = infer(this.model, this.buf.map(b => b.map(v => v / pk)));
    this.last = { sample: onset, peak: pk, logit: z, p: prob(z), quake: z > this.model.threshold };
    if (this.last.quake && !this.track) this.track = { from: this.n, max: pk, sent: pk, at: this.n };
    return this.last;
  }
  grow() {                                        // after a quake report: the strongest shaking so far, whenever it has clearly grown (at most twice a second, for 40 s)
    const k = this.track; if (!k || k.max < k.sent * 1.4 || this.n - k.at < 25) return null; k.sent = k.max; k.at = this.n; return k.max;
  }
}
