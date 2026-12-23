// Ways to turn phone reports into an earthquake, behind one small interface, so all of them can sit the same exam.
//   register(id, lat, lon)   beat(id, now)   heard({id, t, peak}, now)   grow(id, max, now)   tick(now)   -> an event {lat, lon, t0, ...} or null
// The three published ideas are OUR reimplementations from the papers named below, not the products themselves. Details that a paper
// leaves open are marked "our choice". Every method gets the same reports and knows which phones are online.
import { dist, tP, tS, mmiFromPga } from '../engine/physics.js'; import { Associator } from '../engine/associator.js';
const KM = 111.195;
class Base {
  constructor() { this.devices = new Map(); this.picks = new Map(); this.event = null; }
  register(id, lat, lon) { this.devices.set(id, { lat, lon, seen: -1e9 }); }
  beat(id, now) { this.devices.get(id).seen = now; }
  live(d, now) { return now - d.seen < 900; }
  grow() { return null; } tick() { return null; }
  keep(p, now, win) { const d = this.devices.get(p.id); d.seen = Math.max(d.seen, now); for (const [k, q] of this.picks) if (now - q.t > win) this.picks.delete(k); this.picks.set(p.id, { ...p, lat: d.lat, lon: d.lon, d }); if (this.event && now - this.event.declared > 120) this.event = null; }
  found(e, now) { return this.event = { declared: this.event?.declared ?? now, updated: now, ...e }; }
}
// The first thing anyone would try: ten reports within 30 km in ten seconds.
export class Count extends Base {
  heard(p, now) { this.keep(p, now, 10); const me = this.picks.get(p.id); let n = 0, la = 0, lo = 0; for (const q of this.picks.values()) if (dist(me.lat, me.lon, q.lat, q.lon) < 30) { n++; la += q.lat; lo += q.lon; } return n >= 10 ? this.found({ lat: la / n, lon: lo / n, t0: p.t }, now) : null; }
}
// Earthquake Network idea (Finazzi and Fasso, arXiv 1512.01026): inside a fixed area, are there far more reports in 30 s than chance allows?
// The threshold gives about one false alarm per year per area when reports are independent. The real false report rate is handed to it for free.
export class RateTest extends Base {
  constructor({ falsePerHour = .5, side = 30 } = {}) { super(); this.rate = falsePerHour / 3600; this.side = side; this.area = new Map(); this.need = new Map(); }   // 30 km areas: the paper uses 15 to 40 km
  register(id, lat, lon) { super.register(id, lat, lon); const d = this.devices.get(id), s = this.side / KM; d.a = Math.floor(lat / s) + ':' + Math.floor(lon * Math.cos(Math.round(lat) * Math.PI / 180) / s); const l = this.area.get(d.a) || []; l.push(d); this.area.set(d.a, l); }
  limit(n) { if (this.need.has(n)) return this.need.get(n); const m = n * this.rate * 30, perYear = n * this.rate * 31557600; let term = Math.exp(-m), cdf = 0, k = 0; while ((1 - cdf) * perYear > 1 && k < 500) { cdf += term; k++; term *= m / k; } this.need.set(n, Math.max(3, k)); return Math.max(3, k); }
  heard(p, now) { this.keep(p, now, 30); const a = this.devices.get(p.id).a, n = this.area.get(a).filter(d => this.live(d, now)).length; let c = 0, la = 0, lo = 0, t0 = 1e9; for (const q of this.picks.values()) if (q.d.a === a) { c++; la += q.lat; lo += q.lon; t0 = Math.min(t0, q.t); } return c >= this.limit(n) ? this.found({ lat: la / c, lon: lo / c, t0 }, now) : null; }
}
// MyShake idea (Kong et al. 2020, arXiv 1909.08136): 10 km cells, a cell is on when it has more than 5 steady phones and over half of them triggered
// within 20 s; two cells on within 200 km make an event, placed by least squares. Our choice: a search grid instead of Nelder-Mead.
export class Cells extends Base {
  constructor() { super(); this.cells = new Map(); }
  register(id, lat, lon) { super.register(id, lat, lon); const d = this.devices.get(id), s = 10 / KM; d.c = Math.floor(lat / s) + ':' + Math.floor(lon * Math.cos(Math.round(lat) * Math.PI / 180) / s); const l = this.cells.get(d.c) || []; l.push(d); this.cells.set(d.c, l); }
  heard(p, now) { this.keep(p, now, 20); const by = new Map(); for (const q of this.picks.values()) { const l = by.get(q.d.c) || []; l.push(q); by.set(q.d.c, l); }
    const on = []; for (const [c, l] of by) { const n = this.cells.get(c).filter(d => this.live(d, now)).length; if (n > 5 && l.length / n > .5) { const ts = l.map(q => q.t).sort((a, b) => a - b); on.push({ lat: l.reduce((s, q) => s + q.lat, 0) / l.length, lon: l.reduce((s, q) => s + q.lon, 0) / l.length, t: ts[0], w: l.length / n }); } }
    const me = on.filter(a => on.some(b => a !== b && dist(a.lat, a.lon, b.lat, b.lon) < 200)); if (me.length < 2) return null; const lead = me.reduce((a, b) => a.t < b.t ? a : b); let best = null;
    for (const [h, g] of [[60, 13], [12, 9]]) { const o = best || lead; let b = null; for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) { const lat = o.lat + (2 * i / (g - 1) - 1) * h / KM, lon = o.lon + (2 * j / (g - 1) - 1) * h / KM / Math.cos(o.lat * Math.PI / 180); let sw = 0, s = 0; const r = me.map(a => a.t - tP(dist(lat, lon, a.lat, a.lon), 10)); me.forEach((a, m) => { sw += a.w; s += a.w * r[m]; }); const t0 = s / sw, J = me.reduce((q, a, m) => q + a.w * (r[m] - t0) ** 2, 0) + dist(lat, lon, lead.lat, lead.lon) * 1e-3; if (!b || J < b.J) b = { lat, lon, t0, J }; } best = b; }
    return this.found({ lat: best.lat, lon: best.lon, t0: best.t0 }, now); }
}
// PLUM idea (Kodera et al. 2018; Cochran et al. 2019 for the US settings): no source at all. One device measures intensity 4, a neighbour within 30 km 2.5.
// It was made for quiet professional stations. Here it gets phones, which is unfair to it, and the results show why phones need more proof.
export class TwoStation extends Base {
  heard(p, now) { this.keep(p, now, 30); this.picks.get(p.id).I = mmiFromPga(p.peak); return this.look(p.id, now); }
  grow(id, max, now) { const q = this.picks.get(id); if (!q) return null; q.I = Math.max(q.I, mmiFromPga(max)); return this.look(id, now); }
  look(id, now) { const me = this.picks.get(id); if (me.I < 2.5) return null; for (const q of this.picks.values()) if (q.id !== id && q.I >= 2.5 && Math.max(q.I, me.I) >= 4 && dist(me.lat, me.lon, q.lat, q.lon) < 30) return this.found({ lat: (q.lat + me.lat) / 2, lon: (q.lon + me.lon) / 2, t0: Math.min(q.t, me.t) }, now); return null; }
}
export const METHODS = { 'Sekunda': () => new Associator(), 'MyShake idea (cells)': () => new Cells(), 'Earthquake Network idea (rate test)': () => new RateTest(), 'PLUM idea (two devices)': () => new TwoStation(), 'Ten reports in ten seconds': () => new Count() };
