// Synthetic earthquakes over real cities. Seeded, so every run can be repeated.
import { dist, tP, tS, mmi, pga, P_FRACTION, DEPTH } from './physics.js';
export function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r());
export function phones(cities, lat, lon, { share = .001, still = .3, radius = 300, cap = 2500, seed = 1 } = {}) {
  const r = rng(seed), near = cities.filter(c => Math.abs(c.lat - lat) < 4 && dist(lat, lon, c.lat, c.lon) < radius);
  const tot = near.reduce((s, c) => s + c.pop * share * still, 0), k = Math.min(1, cap / tot), out = [];
  for (const c of near) { const w = c.pop * share * still * k, n = Math.floor(w) + (r() < w % 1 ? 1 : 0), R = .6 + Math.sqrt(c.pop) / 160;
    for (let i = 0; i < n; i++) { const la = c.lat + gauss(r) * R / 111, lo = c.lon + gauss(r) * R / 111 / Math.cos(la * Math.PI / 180); out.push({ id: out.length, lat: la, lon: lo, city: c.name }); } }
  return out;
}
export function quake(devs, { lat, lon, mag, depth = DEPTH }, { seed = 2, recall = .86, limit = .005, noise = .15, wait = 1, net = .3 } = {}) {
  const r = rng(seed), ev = gauss(r) * .3;        // event-to-event variation in shaking, in intensity units
  return devs.map(d => { const km = dist(lat, lon, d.lat, d.lon), g = pga(mmi(mag, km, depth) + ev + gauss(r) * .5), pk = g * P_FRACTION, u = r(), n = gauss(r) * noise, late = r();
    if (pk > limit && u < recall) return { id: d.id, t: tP(km, depth) + n, peak: pk, arrives: tP(km, depth) + n + wait + net * (.5 + late) };
    if (g > limit * 2 && u < recall) return { id: d.id, t: tS(km, depth) + n, peak: g, late: true, arrives: tS(km, depth) + n + wait + net * (.5 + late) };
    return null; }).filter(Boolean).sort((a, b) => a.arrives - b.arrives);
}
