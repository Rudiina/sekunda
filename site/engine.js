const SK=(()=>{// SekundaNet inference: 4 strided conv layers, mean+max pooling, one output. No dependencies.
function infer(m, x) {                     // x: [3][128], already peak-normalised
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
const prob = z => 1 / (1 + Math.exp(-z));

// Travel times and shaking. Simple on purpose: one crust layer, point source.
const VP = 6.1, VS = 3.5, DEPTH = 10, P_FRACTION = .2;    // P_FRACTION: early P peak as a share of the S peak (assumption)
const RAD = Math.PI / 180;
function dist(a, b, c, d) { const s = Math.sin((c - a) * RAD / 2) ** 2 + Math.cos(a * RAD) * Math.cos(c * RAD) * Math.sin((d - b) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(s))); }
const tP = (km, z = DEPTH) => Math.hypot(km, z) / VP, tS = (km, z = DEPTH) => Math.hypot(km, z) / VS;
// Atkinson & Wald (2007) intensity prediction, California coefficients
function mmi(M, km, z = DEPTH) { const R = Math.hypot(km, z, 14), l = Math.log10(R), B = R > 30 ? Math.log10(R / 30) : 0;
  return Math.min(10, 12.27 + 2.27 * (M - 6) + .1304 * (M - 6) ** 2 - 1.3 * l - .000707 * R + 1.95 * B - .577 * M * l); }
// Worden et al. (2012) intensity <-> peak ground acceleration (returned in g)
const pga = I => 10 ** (I < 4.22 ? (I - 1.78) / 1.55 : (I + 1.6) / 3.7) / 981;
const mmiFromPga = g => { const l = Math.log10(Math.max(g * 981, 1e-6)); return l <= 1.57 ? 1.78 + 1.55 * l : -1.6 + 3.7 * l; };
// the same formula turned around: which magnitude gives this intensity here (a quadratic in M - 6)
function magFrom(I, km, z = DEPTH) { const R = Math.sqrt(km * km + z * z + 196), l = Math.log10(R), B = R > 30 ? Math.log10(R / 30) : 0, b = 2.27 - .577 * l, c = 12.27 - 1.3 * l - .000707 * R + 1.95 * B - 3.462 * l - I;
  return Math.max(2, Math.min(9, 6 + (Math.sqrt(Math.max(0, b * b - .5216 * c)) - b) / .2608)); }

// Runs on every device. Cheap energy trigger first, neural network second. Raw motion never leaves the device.

const HP = (() => { const w = Math.tan(Math.PI * .5 / 50), n = 1 / (1 + Math.SQRT2 * w + w * w);   // 2nd-order Butterworth, 0.5 Hz
  return { b0: n, b1: -2 * n, b2: n, a1: 2 * (w * w - 1) * n, a2: (1 - Math.SQRT2 * w + w * w) * n }; })();
class Detector {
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

// The network brain: turns many unreliable reports into one trustworthy earthquake, or stays silent.
// To declare a quake, all of this must hold at once:
//   1. enough separate places report, spread over enough ground (a stadium or an explosion is too small)
//   2. arrival times fit a real P wave closely (a phone-wide notification does not)
//   3. neighbours are hit almost together (thunder is far too slow)
//   4. enough of the devices that are online near the source agree (fake reports are outvoted)
// Far quakes are different: some phones feel only the first wave, others only the second, many nothing at all. For those there is a second,
// slower path that fits both waves together. If fewer phones agree than for a loud alarm, it gives a quiet notice (loud: false), never a siren.
// Then it keeps listening: the shaking measured so far corrects the magnitude, and nearby measurements warn neighbours directly.

const med = (a, p = .5) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }, KM = 111.195;
const cell = (la, lo) => Math.round(la * 50) + ':' + Math.round(lo * 50 * Math.cos(la * Math.PI / 180));
const DEPTHS = [5, 10, 18, 30, 48];
// for devices that hang on a wall for years, such as one old phone in every school: they can learn what is normal there
const FIXED = { silence: .1, habits: true, trial: 7 };      // the first 7 days a device only listens and learns
class Associator {
  constructor({ minCells = 6, tol = .5, agree = .3, sure = 1.3, window = 40, hold = 120, alertMMI = 4, offlineAfter = 900, shuffles = 0, luck = .05, silence = 0, habits = false, trial = 0 } = {}) {
    Object.assign(this, { minCells, tol, agree, sure, window, hold, alertMMI, offlineAfter, shuffles, luck, silence, habits, trial }); this.devices = new Map(); this.picks = new Map(); this.event = null; this.rejected = null; this.tried = -Infinity; this.dirty = false; }
  register(id, lat, lon, seen = Infinity, { born, diary, fixed } = {}) { this.devices.set(id, { lat, lon, seen, cell: cell(lat, lon), born, fixed, diary: diary && new Map(diary) }); }
  // how many of n phones must agree: the share asked for, plus a margin so that a few lucky phones in a small sample are not enough
  enough(n) { return this.agree * n + this.sure * Math.sqrt(n * this.agree * (1 - this.agree)); }
  beat(id, now) { const d = this.devices.get(id); if (d) d.seen = now; }              // "still here": silent devices must not count as disagreeing
  heard(p, now = p.t) {                           // p: {id, t, peak}, now: arrival time at the server; position comes from registration, never from the report
    const d = this.devices.get(p.id); if (!d || !isFinite(p.t) || !(p.peak > 0)) return null;
    if (d.seen < now) d.seen = now;
    if (this.event && now - this.event.t0 > this.hold) { this.event = null; this.obs = null; for (const [k, q] of this.picks) if (now - q.t > 6) this.picks.delete(k); }
    if (now - (this.swept ?? -1e9) > .5) { this.swept = now; for (const [k, q] of this.picks) if (now - q.t > (this.event ? 120 : this.window)) this.picks.delete(k); }
    if (this.habits || d.fixed) this.learn(d, p.t);
    if (this.onTrial(d, now)) return null;
    const old = this.picks.get(p.id); if (old && this.event && old.t > this.event.t0) return this.event;      // during a quake the first report counts, echoes do not
    this.picks.set(p.id, { id: p.id, t: p.t, peak: p.peak, lat: d.lat, lon: d.lon, cell: d.cell }); this.dirty = true;
    return this.tick(now);
  }
  grow(id, max, now) {                            // strongest shaking a device has measured since its report
    const p = this.picks.get(id); if (!p || !(max > 0)) return null; p.max = Math.max(p.max || 0, max); p.maxAt = now;
    if (!this.event) return null; if (now - (this.sized ?? -1) > .25) { this.sized = now; this.size(now); } return this.event;
  }
  tick(now) {                                     // call often: solves at most 5 times a second, and never forgets the last report
    if (!this.dirty || now - this.tried < (this.devices.size < 200 ? .02 : .2)) return null;
    if (this.event && now - this.event.declared > 12) return this.event;              // late reports are mostly echoes: stop moving the source
    this.tried = now; this.dirty = false; return this.solve(now);
  }
  solve(now) {
    const all = [...this.picks.values()]; if (all.length < 4) return null;
    if (this.event?.loud && this.event.cells >= 15) {                       // already found: only sharpen it with reports its own first wave can explain, so the second wave cannot drag it away
      const e = this.event, k = KM * Math.cos(e.lat * Math.PI / 180), own = all.filter(p => { const h = Math.hypot((p.lat - e.lat) * KM, (p.lon - e.lon) * k, e.depth); return h < 250 && Math.abs(p.t - e.t0 - h / VP) < 2.5 + .02 * h && p.t < e.t0 + h / VS - .3; }), old = { ...e };
      const f = own.length >= 4 && this.first(now, own, e.t0 + 1.5); if (f && (f.cells < old.cells * .8 || Math.abs(f.t0 - old.t0) > 4 || dist(f.lat, f.lon, old.lat, old.lon) > 40)) { this.event = { ...old, updated: now }; this.size(now); } return this.event; }
    // the hot spot: the report with the most company nearby in space and time. Only reports a wave from there could cause are kept,
    // so false reports from the other end of the country do not count for or against
    const recent = all.length > 60 ? all.slice(-60) : all; let hot = null, hn = 0;
    for (const a of recent) { const k = KM * Math.cos(a.lat * Math.PI / 180); let n = 0; for (const b of all) if (Math.abs(b.t - a.t) < 3 && Math.abs(b.lat - a.lat) < .4 && ((b.lat - a.lat) * KM) ** 2 + ((b.lon - a.lon) * k) ** 2 < 1600) n++; if (n > hn) { hn = n; hot = a; } }
    const kh = KM * Math.cos(hot.lat * Math.PI / 180), b0 = hot.t, close = all.filter(p => { const d = Math.hypot((p.lat - hot.lat) * KM, (p.lon - hot.lon) * kh); return d < 300 && Math.abs(p.t - b0) < 4 + d / 3.2; });
    return this.first(now, close, b0) || (this.event?.loud ? null : this.both(now, close));
  }
  first(now, all, b0) {                           // the fast path: a first wave that nearly everybody near the source felt
    const by = new Map(); for (const p of all) { const c = by.get(p.cell); c ? c.push(p) : by.set(p.cell, [p]); }
    let P = []; for (const v of by.values()) { let q = v[0], qs = -1e9; if (v.length > 1) for (const a of v) { let n = 0; for (const c of v) if (Math.abs(c.t - a.t) < .6) n++; const s = n - Math.abs(a.t - b0) * .05; if (s > qs) { qs = s; q = a; } } P.push({ id: q.id, lat: q.lat, lon: q.lon, t: q.t, d: Math.abs(q.t - b0) }); }
    if (P.length < 4 || P.filter(p => p.d < 3).length < 4) return null; if (P.length > 80) P = P.sort((a, b) => a.d - b.d).slice(0, 80); P.sort((a, b) => a.t - b.t);
    const best = this.place(P);
    const { t0, z } = best; let nP = 0, nS = 0, after = 0, far = 0; const inl = [], rs = [];
    for (const p of P) { const km = dist(best.lat, best.lon, p.lat, p.lon), r = p.t - t0 - tP(km, z); if (p.t < t0 + z / VP - 1) continue; after++; if (Math.abs(r) < this.tol + .008 * km) { nP++; inl.push([p, km]); rs.push(Math.abs(r)); } else if (Math.abs(p.t - t0 - tS(km, z)) < 1.2 + .01 * km) nS++; }
    for (const [a] of inl) for (const [b] of inl) far = Math.max(far, Math.hypot((a.lat - b.lat) * KM, (a.lon - b.lon) * KM * Math.cos(a.lat * Math.PI / 180)));
    const no = why => { this.rejected = { why, places: nP, fit: nP / after }; return null; };
    if (nP < 4 || far < 6) return no('too few places'); if (nP / after < .56 || (nP + nS) / after < .65) return no('times do not fit a wave');
    const near = P.filter(p => p.t > t0 && dist(p.lat, p.lon, inl[0][0].lat, inl[0][0].lon) < 12); if (near.filter(p => Math.abs(p.t - inl[0][0].t) < 3).length < near.length * .7) return no('too slow');
    const reach = Math.max(12, med(inl.map(q => q[1]), .75)); let live = 0, hit = 0;
    for (const [id, d] of this.devices) { if (now - d.seen > this.offlineAfter || this.trial && now - (d.born ?? -Infinity) < this.trial * 86400 || Math.abs(d.lat - best.lat) * KM > reach) continue; const km = dist(best.lat, best.lon, d.lat, d.lon); if (km > reach || t0 + tP(km, z) > now - 1.6) continue; live++;
      const q = this.picks.get(id); if (q && (Math.abs(q.t - t0 - tP(km, z)) < this.tol * 1.5 + .01 * km || Math.abs(q.t - t0 - tS(km, z)) < 1.2)) hit++; }
    const agree = live ? hit / live : 0; if (!live || (nP >= this.minCells ? hit < this.enough(live) : agree < .6)) return no('neighbours disagree');   // a small network may decide with 4 places, but then most sensors must agree
    const wall = !this.event?.loud && this.wall(inl.map(q => q[0]));
    if ((this.silence || wall) && !this.event?.loud && this.noisy(best.lat, best.lon, t0, Math.max(25, med(inl.map(q => q[1]), .95)), nP)) return no('it was shaking before');
    const bell = wall && this.usual(inl.map(q => q[0])); P.b0 = b0;
    if (bell && (nP / after < .8 || nP < 10 || med(rs) > .22 || this.lucky(P, best.score, 99, .01))) return no('the usual time for shaking here');
    if (this.shuffles && !this.event?.loud && this.lucky(P, best.score)) return no('could be luck');
    this.rejected = null; this.event = { ...this.event, lat: best.lat, lon: best.lon, depth: z, t0, cells: nP, fit: nP / after, agree, loud: true, updated: now, declared: this.event?.declared ?? now }; this.size(now); return this.event;
  }
  place(P) {                                      // where and when a first wave must have started so that most reports fit it
    const n = P.length, burst = P.filter(p => p.d < 1.6), seed = (burst.length > 2 ? burst : P).slice(0, 7), lead = seed[0]; let c = { lat: med(seed.map(p => p.lat)), lon: med(seed.map(p => p.lon)) }, best = null; const o = new Float64Array(n), X = new Float64Array(n), Y = new Float64Array(n);
    for (const [half, g, tol, zs] of [[110, 11, 2.2, [10]], [26, 11, .95, DEPTHS], [6, 7, this.tol, DEPTHS]]) {
      let bs = null; const k = KM * Math.cos(c.lat * Math.PI / 180); for (let m = 0; m < n; m++) { X[m] = (P[m].lon - c.lon) * k; Y[m] = (P[m].lat - c.lat) * KM; } const lx = (lead.lon - c.lon) * k, ly = (lead.lat - c.lat) * KM;
      for (const z of zs) for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
        const y = (2 * i / (g - 1) - 1) * half, x = (2 * j / (g - 1) - 1) * half;
        for (let m = 0; m < n; m++) { const dx = X[m] - x, dy = Y[m] - y; o[m] = P[m].t - Math.sqrt(dx * dx + dy * dy + z * z) / VP; }
        const s = o.slice().sort(); let cnt = 0, at = 0; for (let a = 0, e = 0; a < n; a++) { while (e < n && s[e] - s[a] <= 2 * tol) e++; if (e - a > cnt) { cnt = e - a; at = a; } }
        const t0 = s[at + (cnt >> 1)]; let dev = 0; for (let a = at; a < at + cnt; a++) dev += Math.abs(s[a] - t0);
        const score = cnt - .7 * dev / tol - Math.hypot(lx - x, ly - y) * .0015 * n - Math.abs(z - 10) * .004 * n;
        if (!bs || score > bs.score) bs = { lat: c.lat + y / KM, lon: c.lon + x / k, z, t0, score };
      }
      c = best = bs;
    }
    return best;
  }
  // A school bell rings at the same time every day, an earthquake does not. Every device keeps a small diary: in which half minutes of the day it
  // shook, on which days. Three days within the last ten make a habit. Habits do not silence anything, they only make the proof stricter.
  learn(d, t) { const day = Math.floor(t / 86400), slot = Math.floor(t % 86400 / 30), h = d.diary ??= new Map(), l = h.get(slot) || []; if (l.at(-1) !== day) { l.push(day); if (l.length > 10) l.shift(); h.set(slot, l); } if (h.size > 400) for (const [k, v] of h) if (day - v.at(-1) > 10) h.delete(k); }
  onTrial(d, now) { const days = this.trial || (d.fixed ? FIXED.trial : 0); return days > 0 && now - (d.born ?? -Infinity) < days * 86400; }
  // the stricter rules for fixed devices apply when at least half of the devices behind a quake are fixed
  wall(list) { return this.habits || list.filter(p => this.devices.get(p.id)?.fixed).length >= list.length / 2; }
  habit(d, t) { if (!d?.diary) return false; const day = Math.floor(t / 86400), slot = Math.floor(t % 86400 / 30), seen = new Set(); for (const s of [slot - 1, slot, slot + 1]) for (const x of d.diary.get((s + 2880) % 2880) || []) if (x < day && day - x <= 10) seen.add(x); return seen.size >= 3; }
  usual(list) { let n = 0; for (const p of list) if (this.habit(this.devices.get(p.id), p.t)) n++; return n >= list.length * .3; }
  // An earthquake comes out of silence. Reports in the 20 seconds before it began, near the places that felt it, say that something else was going on.
  noisy(lat, lon, t0, reach, places) { const silence = this.silence || FIXED.silence; let n = 0; const seen = new Set(), k = KM * Math.cos(lat * Math.PI / 180); for (const p of this.picks.values()) { const y = (p.lat - lat) * KM, x = (p.lon - lon) * k, h = Math.sqrt(x * x + y * y); if (h < reach && p.t < t0 + h / VP - .9 && p.t > t0 - 20 && !seen.has(p.cell)) { seen.add(p.cell); n++; } } if (n <= 1 + silence * places) return false;
    let on = 0; for (const d of this.devices.values()) { const y = (d.lat - lat) * KM, x = (d.lon - lon) * k; if (x * x + y * y < reach * reach && t0 - d.seen < this.offlineAfter) on++; } return n > 1 + silence * places + on * 20 / 3600; }      // many phones always make a few false reports: about one an hour each
  // The shuffle test. School bells, power cuts and football goals shake many phones within seconds, and with enough reports some always look
  // like a wave by luck. So the same times are dealt out again to the same places at random. A real wave falls apart when shuffled, luck does not.
  lucky(P, score, shuffles = this.shuffles, luck = this.luck) {
    let s = P.length * 7919 + Math.floor(P[0].t * 10) >>> 0, as = 1; const r = () => (s = s * 1664525 + 1013904223 >>> 0) / 4294967296, t = P.map(p => p.t), max = Math.floor(luck * (shuffles + 1));
    for (let q = 0; q < shuffles; q++) { for (let a = t.length - 1; a > 0; a--) { const b = Math.floor(r() * (a + 1)); [t[a], t[b]] = [t[b], t[a]]; } const b0 = P.b0, Q = P.map((p, m) => ({ ...p, t: t[m], d: Math.abs(t[m] - b0) })).sort((a, b) => a.t - b.t); if (this.place(Q).score >= score - 1e-9 && ++as > max) return true; } return false; }
  both(now, all) {                                // the far path: every report may be the first or the second wave
    const seen = new Set(), P = []; for (const p of all.sort((a, b) => a.t - b.t)) if (!seen.has(p.cell)) { seen.add(p.cell); P.push(p); } const n = Math.min(P.length, 140); if (n < 10) return null; P.length = n;
    const no = why => { this.rejected = { why, places: 0, fit: 0 }; return null; }, lat0 = med(P.map(p => p.lat)), k = KM * Math.cos(lat0 * Math.PI / 180), lon0 = med(P.map(p => p.lon)), X = P.map(p => (p.lon - lon0) * k), Y = P.map(p => (p.lat - lat0) * KM), T0 = P[0].t - 100;
    let c = { x: 0, y: 0 }; for (const [half, g, w] of [[200, 17, 3], [30, 11, 1.4], [8, 9, 1]]) { let b = null; const bins = new Int16Array(Math.ceil(170 / w) + 3);
      for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) { const x = c.x + (2 * i / (g - 1) - 1) * half, y = c.y + (2 * j / (g - 1) - 1) * half; bins.fill(0); let top = 0, at = 0, near = 1e9;
        for (let m = 0; m < n; m++) { const hx = X[m] - x, hy = Y[m] - y, h = Math.sqrt(hx * hx + hy * hy + 100); if (h < near) near = h; const u = Math.floor((P[m].t - h / VP - T0) / w), v = Math.floor((P[m].t - h / VS - T0) / w); if (u >= 0 && u < bins.length) bins[u] += 1; if (v >= 0 && v < bins.length && v < u - 1) bins[v] += 1; }
        for (let q = 0; q + 1 < bins.length; q++) { const s = bins[q] + bins[q + 1]; if (s > top) { top = s; at = q + 1; } } const score = top - near * .01 * Math.sqrt(n); if (!b || score > b.score) b = { x, y, t0: T0 + at * w, score }; } c = b; }
    const lat = lat0 + c.y / KM, lon = lon0 + c.x / k, r = P.map((p, m) => { const h = Math.hypot(X[m] - c.x, Y[m] - c.y, 10); return [p.t - h / VP, p.t - h / VS]; });
    let t0 = c.t0; for (let q = 0; q < 3; q++) t0 = med(r.map(([a, b]) => Math.abs(a - t0) < Math.abs(b - t0) ? a : b).filter(v => Math.abs(v - t0) < 1.6).concat(t0));
    const inl = []; let after = 0, strong = []; P.forEach((p, m) => { if (p.t < t0 + 1) return; after++; const h = Math.hypot(X[m] - c.x, Y[m] - c.y, 10), tol = .6 + .009 * h, a = Math.abs(r[m][0] - t0), b = Math.abs(r[m][1] - t0); if (Math.min(a, b) < tol) { inl.push([p, h, m]); strong.push(p.peak / (a < b ? .005 : .01)); } });
    if (inl.length < 10) return no('too few places'); if (inl.length / after < .62) return no('times do not fit a wave');
    let far = 0; for (const [, , a] of inl) for (const [, , b] of inl) far = Math.max(far, Math.hypot(X[a] - X[b], Y[a] - Y[b])); const ts = inl.map(q => q[0].t), hs = inl.map(q => q[1]); if (far < 30) return no('too few places');
    if (med(ts, .9) - med(ts, .1) < 3.5) return no('all at once');                 // a notification reaches every phone together, a wave does not
    if (med(hs, .85) - med(hs, .1) < 12) return no('no wave crossing the land');
    let live = 0, hit = 0; const reach = med(hs, .75); for (const [id, d] of this.devices) { if (now - d.seen > this.offlineAfter || this.trial && now - (d.born ?? -Infinity) < this.trial * 86400 || Math.abs(d.lat - lat) * KM > reach) continue; const dy = (d.lat - lat) * KM, dx = (d.lon - lon) * k, h = Math.sqrt(dx * dx + dy * dy + 100); if (h > reach || t0 + h / VS > now - 1.6) continue; live++; const q = this.picks.get(id); if (q && Math.min(Math.abs(q.t - t0 - h / VP), Math.abs(q.t - t0 - h / VS)) < .8 + .012 * h) hit++; }
    // phones that barely felt it cannot all agree, phones that say it was strong must: the weaker the reports, the fewer are needed
    const agree = live ? hit / live : 0, need = Math.max(.1, Math.min(this.agree, .1 + (med(strong) - 1.5) * .1)); if (live < 10 || agree < need) return no('neighbours disagree');
    const wall = this.wall(inl.map(q => q[0])); if ((this.silence || wall) && this.noisy(lat, lon, t0, Math.max(25, med(hs, .95)), inl.length)) return no('it was shaking before');
    if (wall && this.usual(inl.map(q => q[0]))) return no('the usual time for shaking here');
    this.rejected = null; this.event = { lat, lon, depth: 10, t0, cells: inl.length, fit: inl.length / after, agree, loud: hit >= this.enough(live), updated: now, declared: this.event?.declared ?? now }; this.size(now); return this.event;
  }
  size(now) {                                     // magnitude: from early P peaks at first, from real shaking as soon as it is measured
    const e = this.event, early = [], late = []; this.obs = [];
    const ke = KM * Math.cos(e.lat * Math.PI / 180); for (const p of this.picks.values()) { if (p.t < e.t0) continue; const ex = (p.lon - e.lon) * ke, ey = (p.lat - e.lat) * KM, km = Math.sqrt(ex * ex + ey * ey), h = Math.sqrt(km * km + e.depth * e.depth), S = h / VS, isS = Math.abs(p.t - e.t0 - S) < Math.abs(p.t - e.t0 - h / VP);
      const done = p.max && p.maxAt > e.t0 + S + 1; if (done || isS) { const I = mmiFromPga(Math.max(p.max || 0, p.peak)); late.push(magFrom(I, km, e.depth)); this.obs.push([p.lat, p.lon, I]); } else early.push(magFrom(mmiFromPga(p.peak / P_FRACTION), km, e.depth)); }
    const w = Math.min(1, late.length / 8), a = early.length ? med(early, .4) : null, b = late.length ? med(late, .5) : null; e.mag = a == null ? b : b == null ? a : a * (1 - w) + b * w; e.measured = late.length; e.updated = now;
  }
  nearby(lat, lon) {                              // shaking already measured within 25 km (the idea behind Japan's PLUM method): works for long faults
    if (!this.obs || this.obs.length < 3) return 0; const v = []; for (const [a, b, I] of this.obs) if (Math.abs(a - lat) < .23 && dist(a, b, lat, lon) < 25) v.push(I); return v.length < 3 ? 0 : med(v, .6);
  }
  forecast(lat, lon, now) { const e = this.event; if (!e) return null; const km = dist(e.lat, e.lon, lat, lon), I = Math.max(mmi(e.mag, km, e.depth), this.nearby(lat, lon));
    return { km, intensity: I, seconds: e.t0 + tS(km, e.depth) - now, alert: e.loud !== false && I >= this.alertMMI }; }
}

// Synthetic earthquakes over real cities. Seeded, so every run can be repeated.

function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r());
function phones(cities, lat, lon, { share = .001, still = .3, radius = 300, cap = 2500, seed = 1 } = {}) {
  const r = rng(seed), near = cities.filter(c => Math.abs(c.lat - lat) < 4 && dist(lat, lon, c.lat, c.lon) < radius);
  const tot = near.reduce((s, c) => s + c.pop * share * still, 0), k = Math.min(1, cap / tot), out = [];
  for (const c of near) { const w = c.pop * share * still * k, n = Math.floor(w) + (r() < w % 1 ? 1 : 0), R = .6 + Math.sqrt(c.pop) / 160;
    for (let i = 0; i < n; i++) { const la = c.lat + gauss(r) * R / 111, lo = c.lon + gauss(r) * R / 111 / Math.cos(la * Math.PI / 180); out.push({ id: out.length, lat: la, lon: lo, city: c.name }); } }
  return out;
}
function quake(devs, { lat, lon, mag, depth = DEPTH }, { seed = 2, recall = .86, limit = .005, noise = .15, wait = 1, net = .3 } = {}) {
  const r = rng(seed), ev = gauss(r) * .3;        // event-to-event variation in shaking, in intensity units
  return devs.map(d => { const km = dist(lat, lon, d.lat, d.lon), g = pga(mmi(mag, km, depth) + ev + gauss(r) * .5), pk = g * P_FRACTION, u = r(), n = gauss(r) * noise, late = r();
    if (pk > limit && u < recall) return { id: d.id, t: tP(km, depth) + n, peak: pk, arrives: tP(km, depth) + n + wait + net * (.5 + late) };
    if (g > limit * 2 && u < recall) return { id: d.id, t: tS(km, depth) + n, peak: g, late: true, arrives: tS(km, depth) + n + wait + net * (.5 + late) };
    return null; }).filter(Boolean).sort((a, b) => a.arrives - b.arrives);
}

// A deliberately unfriendly world. It does NOT share the locator's assumptions: other wave speeds, other depths, long faults,
// uneven ground, weak or missing first waves, lost and late messages, offline phones and everyday false reports during the quake.

const DEG = Math.PI / 180;
const faultLength = M => M < 6.3 ? 0 : 10 ** (-2.44 + .59 * M);            // Wells & Coppersmith (1994), subsurface rupture length, km
function world(devs, q, { seed = 1, offline = .3, loss = .08, outage = .1, falsePerHour = .5, recall = .86, noisy = false } = {}) {
  const r = rng(seed), vp = 6.1 + gauss(r) * .3, vs = vp / (1.73 + gauss(r) * .05), z = q.depth, ev = gauss(r) * .45, pf = .2 * Math.exp(gauss(r) * .35);
  const L = faultLength(q.mag), az = r() * Math.PI, share = .15 + .7 * r(), k = Math.cos(q.lat * DEG), seg = [];   // rupture runs both ways from the start point
  for (let i = 0; i <= 24; i++) { const s = (i / 24 - share) * L; seg.push([q.lat + s * Math.cos(az) / 111.2, q.lon + s * Math.sin(az) / 111.2 / k, Math.abs(s) / 2.7]); }
  const near = (la, lo) => { let m = 1e9, w = 0; for (const [a, o, t] of seg) { const d = dist(a, o, la, lo); if (d < m) { m = d; w = t; } } return [m, w]; };
  const truth = (la, lo) => { const km = dist(q.lat, q.lon, la, lo), [nd, w] = near(la, lo); return { km, I: mmi(q.mag, nd, z) + ev, s: Math.hypot(km, z) / vs, peak: Math.max(Math.hypot(km, z) / vs, w + Math.hypot(nd, z) / vs) }; };
  const dark = r() < outage ? .5 : 0, slow = q.mag > 6.5 ? .8 : 1, live = new Set(), msgs = [], send = (o, t) => { if (r() < loss + dark) return; msgs.push({ ...o, arrives: t + .12 + .18 * Math.exp(gauss(r) * .9) + (r() < .03 ? 2 * r() : 0) }); };
  for (const d of devs) {
    if (r() < offline) continue; live.add(d.id);
    const path = 1 + gauss(r) * .025, T = truth(d.lat, d.lon), tp = Math.hypot(T.km, z) / vp * path, I = T.I + gauss(r) * .6, g = pga(I), p1 = g * pf * Math.exp(gauss(r) * .5), hear = r() < recall * slow;
    const sd = noisy ? Math.exp(Math.log(.0005) + r() * Math.log(20)) : 0, lo = Math.max(.005, 4 * sd), lo2 = Math.max(.01, 4 * sd);   // noisy: each phone has its own noise, 0.0005 to 0.01 g, and hears only what stands out of it
    if (hear && p1 > lo) {                                                      // felt the first wave; weak ones are noticed late
      const t = tp + Math.abs(gauss(r)) * .12 + Math.min(1.5, .004 / p1 * r()); send({ id: d.id, t, peak: p1 }, t + 1);
      if (T.s + 1 > t + 1) send({ id: d.id, t: T.s + .6, max: g * (.55 + .3 * r()) }, T.s + .8); send({ id: d.id, t: T.peak + 2, max: g }, T.peak + 2.2);
    } else if (r() < recall && g > lo2) { const t = T.s * path + Math.abs(gauss(r)) * .15; send({ id: d.id, t, peak: g * (.5 + .4 * r()) }, t + 1); send({ id: d.id, t: T.peak + 2, max: g }, Math.max(t + 1.1, T.peak + 2.2)); }
    for (let t = -45 - Math.log(1 - r()) * 3600 / falsePerHour; t < 60; t += -Math.log(1 - r()) * 3600 / falsePerHour) send({ id: d.id, t, peak: .006 + .05 * r() }, t + 1);   // someone picked the phone up
  }
  return { vp, vs, live, msgs: msgs.sort((a, b) => a.arrives - b.arrives), truth, L };
}

return{world,infer,prob,Detector,Associator,FIXED,phones,quake,rng,gauss,dist,tP,tS,mmi,pga};})();
