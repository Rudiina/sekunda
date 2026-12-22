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
function magFrom(I, km, z = DEPTH) { let a = 2, b = 9; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; mmi(m, km, z) < I ? a = m : b = m; } return a; }

// Runs on every device. Cheap energy trigger first, neural network second. Raw motion never leaves the device.

const HP = (() => { const w = Math.tan(Math.PI * .5 / 50), n = 1 / (1 + Math.SQRT2 * w + w * w);   // 2nd-order Butterworth, 0.5 Hz
  return { b0: n, b1: -2 * n, b2: n, a1: 2 * (w * w - 1) * n, a2: (1 - Math.SQRT2 * w + w * w) * n }; })();
class Detector {
  constructor(model, { floor = .004, ratio = 4, wait = 50, refractory = 100 } = {}) {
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
    if (this.on < 0) this.lta += (e - this.lta) / 500;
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
// Then it keeps listening: the shaking measured so far corrects the magnitude, and nearby measurements warn neighbours directly.

const med = (a, p = .5) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }, KM = 111.195;
const cell = (la, lo) => Math.round(la * 50) + ':' + Math.round(lo * 50 * Math.cos(la * Math.PI / 180));
const DEPTHS = [5, 10, 18, 30, 48];
class Associator {
  constructor({ minCells = 6, tol = .5, agree = .3, window = 40, alertMMI = 4, offlineAfter = 900 } = {}) {
    Object.assign(this, { minCells, tol, agree, window, alertMMI, offlineAfter }); this.devices = new Map(); this.picks = new Map(); this.event = null; this.rejected = null; this.tried = -Infinity; this.dirty = false; }
  register(id, lat, lon, seen = Infinity) { this.devices.set(id, { lat, lon, seen, cell: cell(lat, lon) }); }
  beat(id, now) { const d = this.devices.get(id); if (d) d.seen = now; }              // "still here": silent devices must not count as disagreeing
  heard(p, now = p.t) {                           // p: {id, t, peak}, now: arrival time at the server; position comes from registration, never from the report
    const d = this.devices.get(p.id); if (!d || !isFinite(p.t) || !(p.peak > 0)) return null;
    if (d.seen < now) d.seen = now;
    if (this.event && now - this.event.t0 > 120) { this.event = null; this.picks.clear(); }
    for (const [k, q] of this.picks) if (now - q.t > (this.event ? 120 : this.window)) this.picks.delete(k);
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
    const ts = Float64Array.from(all, p => p.t).sort(); let b0 = 0, bn = 0;           // busiest 3 seconds: where the quake is, if there is one
    for (let i = 0, j = 0; i < ts.length; i++) { while (ts[i] - ts[j] > 3) j++; if (i - j + 1 > bn) { bn = i - j + 1; b0 = (ts[i] + ts[j]) / 2; } }
    const by = new Map(); for (const p of all) { const c = by.get(p.cell); c ? c.push(p) : by.set(p.cell, [p]); }
    let P = []; for (const v of by.values()) { let q = v[0], qs = -1e9; if (v.length > 1) for (const a of v) { let n = 0; for (const c of v) if (Math.abs(c.t - a.t) < .6) n++; const s = n - Math.abs(a.t - b0) * .05; if (s > qs) { qs = s; q = a; } } P.push({ lat: q.lat, lon: q.lon, t: q.t, d: Math.abs(q.t - b0) }); }
    if (P.length < 4 || P.filter(p => p.d < 3).length < 4) return null; if (P.length > 80) P = P.sort((a, b) => a.d - b.d).slice(0, 80); P.sort((a, b) => a.t - b.t);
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
    const { t0, z } = best; let nP = 0, nS = 0, after = 0, far = 0; const inl = [], rs = [];
    for (const p of P) { const km = dist(best.lat, best.lon, p.lat, p.lon), r = p.t - t0 - tP(km, z); if (p.t < t0 + z / VP - 1) continue; after++; if (Math.abs(r) < this.tol + .008 * km) { nP++; inl.push([p, km]); rs.push(Math.abs(r)); } else if (Math.abs(p.t - t0 - tS(km, z)) < 1.2 + .01 * km) nS++; }
    for (const [a] of inl) for (const [b] of inl) far = Math.max(far, Math.hypot((a.lat - b.lat) * KM, (a.lon - b.lon) * KM * Math.cos(a.lat * Math.PI / 180)));
    const no = why => { this.rejected = { why, places: nP, fit: nP / after }; return null; };
    if (nP < 4 || far < 6) return no('too few places'); if (nP / after < .56 || (nP + nS) / after < .65) return no('times do not fit a wave');
    const near = P.filter(p => p.t > t0 && dist(p.lat, p.lon, inl[0][0].lat, inl[0][0].lon) < 12); if (near.filter(p => Math.abs(p.t - inl[0][0].t) < 3).length < near.length * .7) return no('too slow');
    const reach = Math.max(12, med(inl.map(q => q[1]), .75)); let live = 0, hit = 0;
    for (const [id, d] of this.devices) { if (now - d.seen > this.offlineAfter || Math.abs(d.lat - best.lat) * KM > reach) continue; const km = dist(best.lat, best.lon, d.lat, d.lon); if (km > reach || t0 + tP(km, z) > now - 1.6) continue; live++;
      const q = this.picks.get(id); if (q && (Math.abs(q.t - t0 - tP(km, z)) < this.tol * 1.5 + .01 * km || Math.abs(q.t - t0 - tS(km, z)) < 1.2)) hit++; }
    const agree = live ? hit / live : 0; if (agree < (nP >= this.minCells ? this.agree : .6)) return no('neighbours disagree');   // a small network may decide with 4 places, but then most sensors must agree
    this.rejected = null; this.event = { ...this.event, lat: best.lat, lon: best.lon, depth: z, t0, cells: nP, fit: nP / after, agree, updated: now, declared: this.event?.declared ?? now }; this.size(now); return this.event;
  }
  size(now) {                                     // magnitude: from early P peaks at first, from real shaking as soon as it is measured
    const e = this.event, early = [], late = []; this.obs = [];
    for (const p of this.picks.values()) { if (p.t < e.t0) continue; const km = dist(e.lat, e.lon, p.lat, p.lon), S = tS(km, e.depth), isS = Math.abs(p.t - e.t0 - S) < Math.abs(p.t - e.t0 - tP(km, e.depth));
      const done = p.max && p.maxAt > e.t0 + S + 1; if (done || isS) { const I = mmiFromPga(Math.max(p.max || 0, p.peak)); late.push(magFrom(I, km, e.depth)); this.obs.push([p.lat, p.lon, I]); } else early.push(magFrom(mmiFromPga(p.peak / P_FRACTION), km, e.depth)); }
    const w = Math.min(1, late.length / 8), a = early.length ? med(early, .4) : null, b = late.length ? med(late, .5) : null; e.mag = a == null ? b : b == null ? a : a * (1 - w) + b * w; e.measured = late.length; e.updated = now;
  }
  nearby(lat, lon) {                              // shaking already measured within 25 km (the idea behind Japan's PLUM method): works for long faults
    if (!this.obs || this.obs.length < 3) return 0; const v = []; for (const [a, b, I] of this.obs) if (Math.abs(a - lat) < .23 && dist(a, b, lat, lon) < 25) v.push(I); return v.length < 3 ? 0 : med(v, .6);
  }
  forecast(lat, lon, now) { const e = this.event; if (!e) return null; const km = dist(e.lat, e.lon, lat, lon), I = Math.max(mmi(e.mag, km, e.depth), this.nearby(lat, lon));
    return { km, intensity: I, seconds: e.t0 + tS(km, e.depth) - now, alert: I >= this.alertMMI }; }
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
function world(devs, q, { seed = 1, offline = .3, loss = .08, outage = .1, falsePerHour = .5, recall = .86 } = {}) {
  const r = rng(seed), vp = 6.1 + gauss(r) * .3, vs = vp / (1.73 + gauss(r) * .05), z = q.depth, ev = gauss(r) * .45, pf = .2 * Math.exp(gauss(r) * .35);
  const L = faultLength(q.mag), az = r() * Math.PI, share = .15 + .7 * r(), k = Math.cos(q.lat * DEG), seg = [];   // rupture runs both ways from the start point
  for (let i = 0; i <= 24; i++) { const s = (i / 24 - share) * L; seg.push([q.lat + s * Math.cos(az) / 111.2, q.lon + s * Math.sin(az) / 111.2 / k, Math.abs(s) / 2.7]); }
  const near = (la, lo) => { let m = 1e9, w = 0; for (const [a, o, t] of seg) { const d = dist(a, o, la, lo); if (d < m) { m = d; w = t; } } return [m, w]; };
  const truth = (la, lo) => { const km = dist(q.lat, q.lon, la, lo), [nd, w] = near(la, lo); return { km, I: mmi(q.mag, nd, z) + ev, s: Math.hypot(km, z) / vs, peak: Math.max(Math.hypot(km, z) / vs, w + Math.hypot(nd, z) / vs) }; };
  const dark = r() < outage ? .5 : 0, slow = q.mag > 6.5 ? .8 : 1, live = new Set(), msgs = [], send = (o, t) => { if (r() < loss + dark) return; msgs.push({ ...o, arrives: t + .12 + .18 * Math.exp(gauss(r) * .9) + (r() < .03 ? 2 * r() : 0) }); };
  for (const d of devs) {
    if (r() < offline) continue; live.add(d.id);
    const path = 1 + gauss(r) * .025, T = truth(d.lat, d.lon), tp = Math.hypot(T.km, z) / vp * path, I = T.I + gauss(r) * .6, g = pga(I), p1 = g * pf * Math.exp(gauss(r) * .5), hear = r() < recall * slow;
    if (hear && p1 > .005) {                                                      // felt the first wave; weak ones are noticed late
      const t = tp + Math.abs(gauss(r)) * .12 + Math.min(1.5, .004 / p1 * r()); send({ id: d.id, t, peak: p1 }, t + 1);
      if (T.s + 1 > t + 1) send({ id: d.id, t: T.s + .6, max: g * (.55 + .3 * r()) }, T.s + .8); send({ id: d.id, t: T.peak + 2, max: g }, T.peak + 2.2);
    } else if (r() < recall && g > .01) { const t = T.s * path + Math.abs(gauss(r)) * .15; send({ id: d.id, t, peak: g * (.5 + .4 * r()) }, t + 1); send({ id: d.id, t: T.peak + 2, max: g }, Math.max(t + 1.1, T.peak + 2.2)); }
    for (let t = -45 - Math.log(1 - r()) * 3600 / falsePerHour; t < 60; t += -Math.log(1 - r()) * 3600 / falsePerHour) send({ id: d.id, t, peak: .006 + .05 * r() }, t + 1);   // someone picked the phone up
  }
  return { vp, vs, live, msgs: msgs.sort((a, b) => a.arrives - b.arrives), truth, L };
}

return{world,infer,prob,Detector,Associator,phones,quake,rng,gauss,dist,tP,tS,mmi,pga};})();
