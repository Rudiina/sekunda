// A deliberately unfriendly world. It does NOT share the locator's assumptions: other wave speeds, other depths, long faults,
// uneven ground, weak or missing first waves, lost and late messages, offline phones and everyday false reports during the quake.
import { dist, mmi, pga } from './physics.js'; import { gauss, rng } from './sim.js';
const DEG = Math.PI / 180;
export const faultLength = M => M < 6.3 ? 0 : 10 ** (-2.44 + .59 * M);            // Wells & Coppersmith (1994), subsurface rupture length, km
export function world(devs, q, { seed = 1, offline = .3, loss = .08, outage = .1, falsePerHour = .5, recall = .86, noisy = false } = {}) {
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
