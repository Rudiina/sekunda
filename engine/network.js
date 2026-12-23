// The whole world at once. The map is cut into overlapping regions, each with its own quake finder, so
//   - two earthquakes in different places at the same moment are two events
//   - a report only costs work in its own region, however many devices exist elsewhere
//   - a region is ready for the next quake 40 seconds after the last one began, while the first warning stays up for two minutes
// A quake near a border is seen by several regions and is merged back into one event.
import { Associator } from './associator.js'; import { dist, mmi, tS } from './physics.js';
const SIZE = 8, MARGIN = 1.6;                      // degrees of latitude: regions of about 890 km, each also watching 180 km past its border
export class Network {
  constructor(opt = {}) { this.opt = { hold: 40, ...opt }; this.regions = new Map(); this.home = new Map(); this.known = []; this.alertMMI = opt.alertMMI ?? 4; this.offlineAfter = opt.offlineAfter ?? 900; }
  tiles(lat, lon) {                               // every region whose area, margin included, holds this place
    const out = []; for (let i = Math.floor((lat - MARGIN) / SIZE); i <= Math.floor((lat + MARGIN) / SIZE); i++) { const c = Math.max(.05, Math.cos((i + .5) * SIZE * Math.PI / 180)), n = Math.max(1, Math.floor(360 * c / SIZE)), w = 360 / n, m = MARGIN / c, seen = new Set(); for (let j = Math.floor((lon + 180 - m) / w); j <= Math.floor((lon + 180 + m) / w); j++) { const k = (j % n + n) % n; if (!seen.has(k)) { seen.add(k); out.push(i + ':' + k); } } } return out; }
  register(id, lat, lon, seen = Infinity, past) { this.drop(id); const at = this.tiles(lat, lon).map(k => { let r = this.regions.get(k); if (!r) this.regions.set(k, r = new Associator(this.opt)); r.register(id, lat, lon, seen, past); return r; }); this.home.set(id, at); }
  drop(id) { for (const r of this.home.get(id) || []) { r.devices.delete(id); r.picks.delete(id); } this.home.delete(id); }
  diary(id) { const d = this.home.get(id)?.[0]?.devices.get(id)?.diary; return d?.size ? [...d] : undefined; }
  beat(id, now) { for (const r of this.home.get(id) || []) r.beat(id, now); }
  heard(p, now) { let any = false; for (const r of this.home.get(p.id) || []) if (r.heard(p, now)) any = this.merge(r, now) || any; return any ? this.event : null; }
  grow(id, max, now) { let any = false; for (const r of this.home.get(id) || []) if (r.grow(id, max, now)) any = this.merge(r, now) || any; return any ? this.event : null; }
  tick(now) { let any = false; for (const r of this.regions.values()) if (r.dirty && r.tick(now)) any = this.merge(r, now) || any; return any ? this.event : null; }
  merge(r, now) {                                 // one list of real events; an event keeps its id while its numbers improve
    const e = r.event; if (!e || now - e.t0 > 120 || r.told === e.updated + e.mag) return false; r.told = e.updated + e.mag; this.known = this.known.filter(k => now - k.best.t0 <= 120);
    let k = this.known.find(k => k.from.get(r) === e.declared) || this.known.find(k => Math.abs(k.best.t0 - e.t0) < 20 && dist(k.best.lat, k.best.lon, e.lat, e.lon) < 150);
    if (!k) { for (const k of this.known) { const d = dist(k.best.lat, k.best.lon, e.lat, e.lon), dt = e.t0 - k.best.t0; if (d < 700 && dt > (e.loud === false && d < 400 ? -8 : d / 6.8 - 5) && dt < d / 3 + 15) return false; }      // the waves of a quake we already know, passing through another region
      this.known.push(k = { id: e.declared + this.known.length * 1e-4, first: e.declared, from: new Map(), lead: r, best: e }); }
    if (!k.lead) { if (k.best.loud !== false && e.loud === false) return false; k.lead = r; }       // known from before a restart: the first region that finds it again takes over
    k.from.set(r, e.declared); if (k.lead !== r && k.best.loud === false && e.loud !== false) k.lead = r; if (k.lead !== r) return false;      // the region that found it first leads, unless it was unsure
    k.best = { ...e, id: k.id, declared: k.first }; return true; }
  restore(e) { this.known.push({ id: e.id, first: e.declared, from: new Map(), lead: null, best: e }); }
  // every quake of the last two minutes
  events(now) { return this.known.filter(k => now - k.best.t0 <= 120).map(k => k.best); }
  get event() { return this.known.reduce((a, k) => !a || k.best.mag > a.mag ? k.best : a, null); }
  get rejected() { for (const r of this.regions.values()) if (r.rejected) return r.rejected; return null; }
  nearby(lat, lon) { let m = 0; for (const k of this.tiles(lat, lon)) m = Math.max(m, this.regions.get(k)?.nearby(lat, lon) || 0); return m; }
  forecast(lat, lon, now) {                       // for one place: a warning that still lies ahead first, otherwise the event that shook it most
    let best = null; const near = this.nearby(lat, lon); for (const e of this.events(now)) { const km = dist(e.lat, e.lon, lat, lon), I = Math.max(mmi(e.mag, km, e.depth), km < 400 ? near : 0); const seconds = e.t0 + tS(km, e.depth) - now, alert = e.loud !== false && I >= this.alertMMI, rank = (alert && seconds > -8 ? 20 : 0) + I; if (!best || rank > best.rank) best = { rank, event: e, km, intensity: I, seconds, alert }; } return best; }
}
