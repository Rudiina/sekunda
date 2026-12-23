// The network brain: turns many unreliable reports into one trustworthy earthquake, or stays silent.
// To declare a quake, all of this must hold at once:
//   1. enough separate places report, spread over enough ground (a stadium or an explosion is too small)
//   2. arrival times fit a real P wave closely (a phone-wide notification does not)
//   3. neighbours are hit almost together (thunder is far too slow)
//   4. enough of the devices that are online near the source agree (fake reports are outvoted)
// Far quakes are different: some phones feel only the first wave, others only the second, many nothing at all. For those there is a second,
// slower path that fits both waves together. If fewer phones agree than for a loud alarm, it gives a quiet notice (loud: false), never a siren.
// Then it keeps listening: the shaking measured so far corrects the magnitude, and nearby measurements warn neighbours directly.
import { dist, tP, tS, mmi, mmiFromPga, magFrom, P_FRACTION, VP, VS } from './physics.js';
const med = (a, p = .5) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }, KM = 111.195;
const cell = (la, lo) => Math.round(la * 50) + ':' + Math.round(lo * 50 * Math.cos(la * Math.PI / 180));
const DEPTHS = [5, 10, 18, 30, 48];
// for devices that hang on a wall for years, such as one old phone in every school: they can learn what is normal there
export const FIXED = { silence: .1, habits: true, trial: 7 };      // the first 7 days a device only listens and learns
export class Associator {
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
