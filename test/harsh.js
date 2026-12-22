// The honest test: quakes the engine's own assumptions do not fit.   node test/harsh.js [engine folder]
import fs from 'node:fs'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
import { phones, rng, gauss } from '../engine/sim.js'; import { dist } from '../engine/physics.js'; import { world } from '../engine/harsh.js';
const dir = process.argv[2] ? pathToFileURL(path.resolve(process.argv[2]) + '/') : new URL('../engine/', import.meta.url), { Associator } = await import(new URL('associator.js', dir));
const C = JSON.parse(fs.readFileSync(new URL('../engine/cities.json', import.meta.url))).map(([name, lat, lon, pop, cc]) => ({ name, lat, lon, pop, cc }));
const qt = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.floor((s.length - 1) * p)].toFixed(2) : null; }, N = +process.env.N || 200;
const ZONES = { Balkans: [40.8, 42.6, 19.6, 22.8], California: [33.8, 38.2, -122.4, -117.2], Utah: [40.0, 41.6, -112.2, -111.6] };
function one(D, e, seed, opt) {
  const W = world(D, e, { seed, ...opt }), A = new Associator(), cities = C.filter(c => Math.abs(c.lat - e.lat) < 3 && dist(e.lat, e.lon, c.lat, c.lon) < 250).map(c => ({ ...c, ...W.truth(c.lat, c.lon), at: null })); let first = null;
  D.forEach(d => { A.register(d.id, d.lat, d.lon); A.beat && A.beat(d.id, W.live.has(d.id) ? 0 : -1e4); });
  let early = false, upd = null; for (const m of W.msgs) { if (m.arrives > 90) break; A.tick?.(m.arrives); const x = m.max ? A.grow?.(m.id, m.max, m.arrives) : A.heard(m, m.arrives); if (!x) continue; if (m.arrives < 1) early = true;
    if (!first) first = { ...x, at: m.arrives }; if (x.updated === upd) continue; upd = x.updated; for (const c of cities) if (c.at == null && A.forecast(c.lat, c.lon, m.arrives).alert) c.at = m.arrives + .7; }
  return { first, ev: A.event, cities, early, W };
}
const R = {}, only = process.env.ONLY;
for (const [zone, b] of Object.entries(ZONES).filter(([z]) => !only || only === z)) for (const [band, lo, hi] of [['M5-6.5', 5, 6.5], ['M6.5-7.8', 6.5, 7.8]]) {
  const r = rng(7), o = { det: 0, at: [], err: [], dm: [], bias: [], s6: [0, 0, 0, 0, 0], over: [0, 0] }; let fault = [];
  for (let i = 0; i < N; i++) {
    const e = { lat: b[0] + r() * (b[1] - b[0]), lon: b[2] + r() * (b[3] - b[2]), mag: lo + r() * (hi - lo), depth: 4 + r() * 18 }, D = phones(C, e.lat, e.lon, { share: .001, seed: i, radius: 200, cap: 2500 }), x = one(D, e, i + 5000); fault.push(x.W.L);
    if (x.first && !x.early) { o.det++; o.at.push(x.first.at); o.err.push(dist(e.lat, e.lon, x.ev.lat, x.ev.lon)); o.dm.push(Math.abs(x.ev.mag - e.mag)); o.bias.push(x.ev.mag - e.mag); }
    for (const c of x.cities) { if (c.I >= 6) { const w = c.at == null ? -1e9 : c.s - c.at; o.s6[0] += c.pop; if (c.at != null) o.s6[1] += c.pop; if (w > 0) o.s6[2] += c.pop; if (w >= 3) o.s6[3] += c.pop; if (w >= 10) o.s6[4] += c.pop; } if (c.at != null) { o.over[0] += c.pop; if (c.I < 3) o.over[1] += c.pop; } }
  }
  const f = k => +(o.s6[k] / o.s6[0]).toFixed(3); (R[zone] ??= {})[band] = { detected: o.det / N, seconds: { median: qt(o.at, .5), p90: qt(o.at, .9) }, location_km: { median: qt(o.err, .5), p90: qt(o.err, .9) }, magnitude_error: { median: qt(o.dm, .5), p90: qt(o.dm, .9), bias: qt(o.bias, .5) }, people_MMI6: { alerted: f(1), before_shaking: f(2), '3s': f(3), '10s': f(4) }, alerted_but_barely_felt: +(o.over[1] / Math.max(1, o.over[0])).toFixed(3) };
}
if (!only || only === 'rest') { // a ten-sensor pilot in Skopje: mains powered, online, all in different places
  const r = rng(3), P = Array.from({ length: 10 }, (_, i) => ({ id: i, lat: 41.99 + gauss(r) * .022, lon: 21.43 + gauss(r) * .045 })), o = {};
  for (const [k, km] of [['under the city', 6], ['30 km away', 30], ['60 km away', 60]]) { let d = 0, at = [], tr = 0; for (let i = 0; i < 100; i++) { const a = r() * 6.283, e = { lat: 42 + km * Math.cos(a) / 111, lon: 21.43 + km * Math.sin(a) / 83, mag: 6.1, depth: 8 }, x = one(P, e, i, { offline: .05, falsePerHour: .1 }); if (x.first) { d++; const w = Math.hypot(km, 8) / 3.5 - x.first.at - .7; at.push(w); } } o[k] = { detected: d / 100, median_warning_s: qt(at, .5) }; }
  R.pilot_10_sensors_M6_1 = o; }
if (!only || only === 'rest') { // calm days with everything that annoys the network
  const D = phones(C, 42, 21.43, { share: .004, radius: 40, cap: 4000 }), r = rng(11), A = new Associator(); D.forEach(d => { A.register(d.id, d.lat, d.lon); A.beat && A.beat(d.id, 1e9); }); let fa = 0, n = 0, t = 0, ev = null; const lam = D.length * .5 / 3600;
  while (t < 7 * 86400) { t += -Math.log(1 - r()) / lam; n++; const e = A.heard({ id: Math.floor(r() * D.length), t, peak: .02 }, t + 1); if (e && e.declared !== ev) { fa++; ev = e.declared; } }
  const trial = f => { let k = 0; for (let i = 0; i < 200; i++) { const B = new Associator(); D.forEach(d => { B.register(d.id, d.lat, d.lon); B.beat && B.beat(d.id, 1e9); }); const c = D[Math.floor(r() * D.length)], P = f(c).map(p => ({ ...p, arrives: p.t + 1 + r() * .5 })).sort((a, b) => a.arrives - b.arrives); let hit = false; for (const p of P) if (B.heard(p, p.arrives)) hit = true; k += hit; } return `${k}/200`; };
  R.nuisance = { phones: D.length, days: 7, random_false_reports: n, false_alerts: fa,
    crowd: trial(c => D.filter(d => dist(c.lat, c.lon, d.lat, d.lon) < 1.5 && r() < .9).map(d => ({ id: d.id, t: gauss(r) * .4, peak: .06 }))),
    thunder: trial(c => { const m = 6 + r() * 8; return D.map(d => [d, dist(c.lat, c.lon, d.lat, d.lon)]).filter(([, k]) => k < m && r() < .7).map(([d, k]) => ({ id: d.id, t: k / .34 + gauss(r) * .3, peak: .02 })); }),
    mass_notification: trial(() => { const s = .15 + r() * .3; return D.filter(() => r() < s).map(d => ({ id: d.id, t: r() * 3, peak: .05 })); }),
    explosion: trial(c => D.map(d => [d, dist(c.lat, c.lon, d.lat, d.lon)]).filter(([, k]) => k < 2.5 && r() < .8).map(([d, k]) => ({ id: d.id, t: k / 3 + gauss(r) * .1, peak: .05 }))) }; }
console.log(JSON.stringify(R, null, 1)); if (!process.argv[2] && !only) fs.writeFileSync(new URL('./harsh-results.json', import.meta.url), JSON.stringify(R, null, 1));
