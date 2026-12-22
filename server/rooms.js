// A demo room: phones in one place that must agree. This is NOT the earthquake rule (that one needs four or more separate places far apart
// and a moving wave). It shows the same idea on a table: one phone alone never raises the alert, most of them together do.
import crypto from 'node:crypto';
const AB = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', MAX_ROOMS = 200, MAX_PHONES = 60, WINDOW = 1.5, SHARE = .6, LIVE = 35, HOLD = 6;
export class Rooms {
  constructor(now) { this.now = now; this.m = new Map(); this.timer = setInterval(() => this.sweep(), 5000); this.timer.unref?.(); }
  stop() { clearInterval(this.timer); for (const r of this.m.values()) this.flush(r); }
  sweep() { const t = this.now(); for (const [c, r] of this.m) { const n = r.p.size; for (const [id, p] of r.p) if (t - p.seen > LIVE) r.p.delete(id); if (r.p.size !== n) this.bump(r); if (t - r.used > 3600) { this.flush(r); this.m.delete(c); } } }
  join(code, host) {
    code = typeof code === 'string' ? code.toUpperCase().slice(0, 8) : ''; let r = this.m.get(code);
    if (!r) { if (!host || this.m.size >= MAX_ROOMS) return null; do code = Array.from(crypto.randomBytes(4), b => AB[b % AB.length]).join(''); while (this.m.has(code)); this.m.set(code, r = { v: 1, p: new Map(), n: 0, alert: null, w: new Set() }); }
    r.used = this.now(); if (host) return { code };
    if (r.p.size >= MAX_PHONES) return null; const id = crypto.randomUUID(); r.p.set(id, { n: ++r.n, seen: r.used, t: -1e9 }); this.bump(r); return { code, id, n: r.n };
  }
  pick(b) {                                        // {code,id,ago,peak,quake}
    const r = this.m.get(b.code), p = r?.p.get(b.id), t = this.now(); if (!p || !(b.ago >= 0 && b.ago < 10) || !(b.peak > 0 && b.peak < 20)) return false;
    Object.assign(p, { t: t - b.ago, seen: t, peak: b.peak, quake: !!b.quake }); r.used = t;
    const live = [...r.p.values()].filter(q => t - q.seen <= LIVE), hit = live.filter(q => Math.abs(q.t - p.t) <= WINDOW);
    if (live.length >= 2 && hit.length >= 2 && hit.length / live.length >= SHARE && !(r.alert && t - r.alert.at < HOLD)) r.alert = { at: t, hit: hit.length, live: live.length, delay: t - Math.min(...hit.map(q => q.t)), k: (r.alert?.k || 0) + 1 };
    this.bump(r); return true;
  }
  view(r) { const t = this.now(); return { v: r.v, phones: [...r.p.values()].map(p => ({ n: p.n, ago: t - p.t < 60 ? +(t - p.t).toFixed(2) : null, quake: !!p.quake })), alert: r.alert && { k: r.alert.k, ago: +(t - r.alert.at).toFixed(2), hit: r.alert.hit, live: r.alert.live, delay: +r.alert.delay.toFixed(1) } }; }
  bump(r) { r.v++; this.flush(r); }
  flush(r) { const w = [...r.w]; r.w.clear(); for (const f of w) f(this.view(r)); }
  wait(code, v, id, cb) {                          // answers at once if something changed, otherwise holds the request up to 20 s
    const r = this.m.get(code); if (!r) { cb(null); return () => {}; }
    r.used = this.now(); const p = r.p.get(id); if (p) p.seen = r.used; if (v !== r.v) { cb(this.view(r)); return () => {}; }
    let done = false; const f = o => { if (done) return; done = true; clearTimeout(k); r.w.delete(f); cb(o); }, k = setTimeout(() => f(this.view(r)), 20000); r.w.add(f);
    return () => { if (!done) { done = true; clearTimeout(k); r.w.delete(f); } };
  }
}
