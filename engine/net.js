// SekundaNet inference: 4 strided conv layers, mean+max pooling, one output. No dependencies.
export function infer(m, x) {                     // x: [3][128], already peak-normalised
  let h = x;
  for (const { w, b, stride, pad } of m.layers) {
    const L = h[0].length, K = w[0][0].length, n = Math.floor((L + 2 * pad - K) / stride) + 1;
    h = w.map((wo, o) => {
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let s = b[o]; const at = i * stride - pad;
        for (let c = 0; c < wo.length; c++) { const wc = wo[c], hc = h[c];
          for (let k = Math.max(0, -at), e = Math.min(K, L - at); k < e; k++) s += wc[k] * hc[at + k]; }
        out[i] = s > 0 ? s : 0;
      }
      return out;
    });
  }
  let z = m.out.b; const C = h.length;
  h.forEach((c, i) => { let s = 0, mx = -Infinity; for (const v of c) { s += v; if (v > mx) mx = v; }
    z += m.out.w[i] * s / c.length + m.out.w[C + i] * mx; });
  return z;
}
export const prob = z => 1 / (1 + Math.exp(-z));
