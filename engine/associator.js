// The network brain: turns many unreliable reports into one trustworthy earthquake, or stays silent.
// To declare a quake, all of this must hold at once:
//   1. enough separate places report, spread over enough ground (a stadium or an explosion is too small)
//   2. arrival times fit a real P wave closely (a phone-wide notification does not)
//   3. neighbours are hit almost together (thunder is far too slow)
//   4. enough of the devices that are online near the source agree (fake reports are outvoted)
// Then it keeps listening: the shaking measured so far corrects the magnitude, and nearby measurements warn neighbours directly.
import { dist, tP, tS, mmi, mmiFromPga, magFrom, P_FRACTION, VP, VS } from './physics.js';
const med = (a, p = .5) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }, KM = 111.195;
const cell = (la, lo) => Math.round(la * 50) + ':' + Math.round(lo * 50 * Math.cos(la * Math.PI / 180));
const DEPTHS = [5, 10, 18, 30, 48];
export class Associator {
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
