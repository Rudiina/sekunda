// Sekunda server. Zero dependencies. Node 20+.
// POST /v1/register {lat,lon} -> {id,token}   POST /v1/pick {id,token,t,peak}   GET /v1/stream (live events)
// POST /v1/grow {id,token,max} (shaking got stronger)   POST /v1/beat {id,token,...health} (still here)   GET /v1/poll?id=&token=&v= (long poll: personal warning)
// Operator, with the admin key in the x-admin header: GET /v1/admin   POST /v1/drill {lat,lon,mag}   POST /v1/remove {id}
// GET /v1/status   GET /v1/alert.cap (Common Alerting Protocol XML for sirens and civil protection systems)
// Demo rooms (several phones on one table): POST /v1/room/join {code?,host?}   POST /v1/room/pick   GET /v1/room/state?code=&v= (long poll)
// It also serves the website from ../public, so one address is enough.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { Rooms } from './rooms.js'; import { Store } from './store.js';
import http from 'node:http'; import zlib from 'node:zlib'; import crypto from 'node:crypto'; import { Network } from '../engine/network.js'; import { FIXED } from '../engine/associator.js'; import { dist, mmi, tS } from '../engine/physics.js';
const PUB = fileURLToPath(new URL('../public/', import.meta.url)), MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', pdf: 'application/pdf', jpg: 'image/jpeg' };
const past = d => d.kind === 'school' ? { fixed: true, born: d.since, diary: d.diary } : undefined, trial = (d, t) => d.kind === 'school' ? Math.max(0, Math.ceil(FIXED.trial - (t - d.since) / 86400)) : 0;      // a phone on a school wall listens for a week before it has a vote
const packed = new Map(), num = (v, a, b) => typeof v === 'number' && v >= a && v <= b;
export function createServer({ dir = null, now = () => Date.now() / 1000, perIp = 150, tick = 100, keys = null, ipHeader = null } = {}) {
  const S = new Store(dir, keys), A = new Network({ offlineAfter: 180 }), streams = new Set(), ips = new Map(), waits = new Map(), born = now(); let picks = 0, version = Math.floor(born * 1000), drill = null; const told = new Map(); const rooms = new Rooms(now);
  for (const d of S.devices.values()) A.register(d.id, d.lat, d.lon, d.seen || 0, past(d));
  S.before = () => { for (const d of S.devices.values()) if (d.kind === 'school') d.diary = A.diary(d.id); };      // what the devices learned about their school survives a restart
  // after a restart in the middle of a quake the warning goes on
  for (const e of S.events) if (e.id && born - e.origin < 120) { A.restore({ id: e.id, lat: e.lat, lon: e.lon, depth: e.depth, mag: e.magnitude, t0: e.origin, declared: e.declared, updated: e.declared, cells: e.places, measured: e.measured, loud: e.loud }); told.set(e.id, { updated: e.declared, rec: e }); }
  const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const sign = id => crypto.createHmac('sha256', S.keys.secret).update(id).digest('hex').slice(0, 32), good = (id, t) => typeof id === 'string' && /^[0-9a-f]{32}$/.test(t || '') && S.devices.has(id) && same(t, sign(id));
  // A school phone carries its own memory: a signed note with its start date and its diary. A server that lost its disk gets it back from the phone, and nobody can write such a note himself.
  const seal = s => crypto.createHmac('sha256', S.keys.secret).update('memo:' + s).digest('hex');
  const memo = d => { const s = zlib.deflateRawSync(JSON.stringify({ id: d.id, name: d.name, lat: d.lat, lon: d.lon, since: d.since, at: now(), diary: A.diary(d.id) || [] })).toString('base64url'); return s + '.' + seal(s); };
  const recall = (m, d) => { if (typeof m !== 'string') return null; const [s, h] = m.split('.'); if (!/^[0-9a-f]{64}$/.test(h || '') || !same(h, seal(s))) return null; const o = JSON.parse(zlib.inflateRawSync(Buffer.from(s, 'base64url'), { maxOutputLength: 200000 })); return o.name === d.name && o.lat === d.lat && o.lon === d.lon && now() - o.at < 10 * 86400 ? o : null; };      // only for the same place, and only while the diary still says something
  const running = () => { const real = A.events(now()); return drill && now() - drill.t0 < 90 && !real.some(e => e.loud !== false) ? [drill] : real; }, active = () => running().reduce((a, e) => !a || e.mag > a.mag ? e : a, null);
  const pub = e => e && { lat: +e.lat.toFixed(3), lon: +e.lon.toFixed(3), depth: e.depth, magnitude: +e.mag.toFixed(1), origin: e.t0, declared: e.declared, places: e.cells, measured: e.measured || 0, loud: e.loud !== false, drill: !!e.drill };
  // each device hears about a quake that is still coming first, otherwise about the one that shook it most
  const personal = d => { let b = null; const L = running(), near = L.length && !L[0].drill ? A.nearby(d.lat, d.lon) : 0; for (const e of L) { const km = dist(e.lat, e.lon, d.lat, d.lon), I = Math.max(mmi(e.mag, km, e.depth), km < 400 ? near : 0); const rank = (e.loud !== false && I >= A.alertMMI && e.t0 + tS(km, e.depth) - now() > -8 ? 20 : 0) + I; if (!b || rank > b.rank) b = { e, km, I, rank }; } if (!b) return { v: version, event: null };
    const { e, km, I } = b; return { v: version, event: { ...pub(e), id: e.id ?? e.declared, km: Math.round(km), intensity: +I.toFixed(1), seconds: +(e.t0 + tS(km, e.depth) - now()).toFixed(2), alert: e.loud !== false && I >= A.alertMMI } }; };
  const publish = e => { version++; const m = `event: quake\ndata: ${JSON.stringify(pub(e))}\n\n`; for (const x of streams) x.write(m); for (const [f, d] of [...waits]) f(personal(d)); };
  const check = any => { if (!any) return; for (const e of A.events(now())) { const o = told.get(e.id); if (o && o.updated === e.updated) continue; const rec = o?.rec || {}; Object.assign(rec, pub(e), { id: e.id, delay: +(e.declared - e.t0).toFixed(1) }); if (!o) { S.events.push(rec); if (told.size > 200) told.delete(told.keys().next().value); } told.set(e.id, { updated: e.updated, rec }); S.saveEvents(); S.save(); publish(e); } };
  const timer = tick ? setInterval(() => check(A.tick(now())), tick) : null; timer?.unref();
  // small networks see the new count at once; big ones wait for the next poll so one join does not wake everybody
  const recount = () => { if (waits.size < 50) for (const [f, d] of [...waits]) f(personal(d)); };
  const online = () => { const t = now(); let n = 0; for (const d of S.devices.values()) if (t - d.seen < A.offlineAfter) n++; return n; };
  let day = 0; const newDay = () => { const d = Math.floor(now() / 86400); if (d !== day) { day = d; ips.clear(); } };
  const ipOf = q => { if (ipHeader && q.headers[ipHeader]) return String(q.headers[ipHeader]).slice(0, 64);   // set only behind a proxy that overwrites this header
    const a = q.socket.remoteAddress || ''; return /127\.0\.0\.1$|^::1$/.test(a) && q.headers['cf-connecting-ip'] || a; };
  const net = ip => { if (!ip.includes(':') || /^::ffff:\d/i.test(ip)) return ip; const [a, b = ''] = ip.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : []; return [...l, ...Array(Math.max(0, ip.includes('::') ? 8 - l.length - r.length : 0)).fill('0'), ...r].slice(0, 4).map(x => parseInt(x, 16) || 0).join(':'); };      // one IPv6 home owns a whole /64, so it counts as one address           // behind the local tunnel, use the real address
  const body = (q, max = 2048) => new Promise((ok, no) => { let s = ''; q.on('data', c => { s += c; if (s.length > max) { no(new Error('too large')); q.destroy(); } }); q.on('end', () => { try { ok(JSON.parse(s)); } catch (e) { no(e); } }); q.on('error', no); });
  const srv = http.createServer(async (q, r) => {
    const out = (c, o, type = 'application/json') => { r.writeHead(c, { 'content-type': type, 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-admin' }); r.end(typeof o === 'string' ? o : JSON.stringify(o)); };
    const url = q.url.split('?')[0];
    try {
      if (q.method === 'OPTIONS') return out(204, '');
      if (q.method === 'POST' && url === '/v1/register') {
        const b = await body(q, 40000), ip = net(ipOf(q)); if (!num(b.lat, -90, 90) || !num(b.lon, -180, 180)) return out(400, { error: 'bad position' });
        newDay(); const n = (ips.get(ip) || 0) + 1; if (n > perIp || S.devices.size >= 50000) return out(429, { error: 'too many devices from this address' }); ips.set(ip, n);
        const node = b.kind === 'node', school = b.kind === 'school', k = node || school ? 1000 : 100, d = { id: crypto.randomUUID(), kind: node ? 'node' : school ? 'school' : 'phone', name: (node || school) && typeof b.name === 'string' ? b.name.slice(0, 60) : '', lat: Math.round(b.lat * k) / k, lon: Math.round(b.lon * k) / k, since: now(), seen: now() };   // phones: position kept to about 1 km, for privacy
        const was = school && recall(b.memo, d); if (was) { if (S.devices.has(was.id)) return out(200, { id: was.id, token: sign(was.id) }); d.id = was.id; d.since = was.since; d.diary = was.diary; }
        S.devices.set(d.id, d); A.register(d.id, d.lat, d.lon, d.seen, past(d)); S.save(); recount(); return out(200, { id: d.id, token: sign(d.id) });
      }
      if (q.method === 'POST' && /^\/v1\/(pick|grow|beat|leave|memo)$/.test(url)) {
        const b = await body(q), t = now(); if (!good(b.id, b.token)) return out(401, { error: 'unknown device' }); const d = S.devices.get(b.id); d.seen = t; A.beat(d.id, t);
        if (url === '/v1/leave') { S.devices.delete(d.id); A.drop(d.id); S.save(); recount(); return out(200, { ok: true }); }
        if (url === '/v1/memo') return out(200, { memo: d.kind === 'school' ? memo(d) : null });
        if (url === '/v1/beat') { for (const k of ['noise', 'bad', 'up', 'rssi', 'trips']) if (typeof b[k] === 'number' && isFinite(b[k])) d[k] = b[k]; S.save(); return out(200, { ok: true, online: online() }); }
        if (url === '/v1/grow') { if (!num(b.max, 1e-4, 4)) return out(400, { error: 'bad value' }); check(A.grow(d.id, b.max, t)); return out(200, { ok: true }); }
        if (num(b.ago, 0, 15)) b.t = t - b.ago;              // devices send 'seconds ago', so their clocks do not matter
        if (!num(b.peak, 1e-4, 4) || !num(b.t, t - 15, t + 1)) return out(400, { error: 'bad pick' });
        if (t - (d.pick ?? -1e9) < 2) return out(429, { error: 'too fast' }); d.pick = t; d.reports = (d.reports || 0) + 1; picks++; check(A.heard({ id: d.id, t: b.t, peak: b.peak }, t)); return out(200, { ok: true });
      }
      if (url === '/v1/poll') {                              // answers at once when something changed, otherwise holds for up to 20 s; doubles as the 'still here' signal
        const p = new URL(q.url, 'http://x').searchParams, d = S.devices.get(p.get('id')); if (!good(p.get('id'), p.get('token'))) return out(401, { error: 'unknown device' }); d.seen = now(); A.beat(d.id, d.seen);
        if (+p.get('v') !== version) return out(200, { ...personal(d), online: online(), trial: trial(d, d.seen) }); const f = o => { clearTimeout(k); waits.delete(f); out(200, { ...o, online: online(), trial: trial(d, now()) }); }, k = setTimeout(() => f(personal(d)), 20000); waits.set(f, d); r.on('close', () => { clearTimeout(k); waits.delete(f); }); return;
      }
      if (/^\/v1\/(admin|drill|remove)$/.test(url)) {
        if (!same(q.headers['x-admin'], S.keys.admin)) return out(401, { error: 'wrong admin key' }); const t = now();
        if (url === '/v1/admin') return out(200, { now: t, up: t - born, picks, online: online(), offlineAfter: A.offlineAfter, event: pub(active()), rejected: A.rejected, events: S.events.slice(-30).reverse(), devices: [...S.devices.values()].map(({ id, kind, name, lat, lon, seen, since, pick, reports, noise, bad, rssi, trips, up }) => ({ id, kind, name, lat, lon, ago: t - seen, since, pickAgo: pick ? t - pick : null, reports: reports || 0, noise, bad, rssi, trips, up })) });
        const b = await body(q); if (url === '/v1/remove') { const had = S.devices.delete(b.id); A.drop(b.id); S.save(); return out(had ? 200 : 404, { ok: had }); }
        if (!num(b.lat, -90, 90) || !num(b.lon, -180, 180) || !num(b.mag, 4, 9)) return out(400, { error: 'bad drill' }); drill = { lat: b.lat, lon: b.lon, mag: b.mag, depth: 10, t0: t - 4, declared: t, updated: t, cells: 0, drill: true }; publish(drill); return out(200, { ok: true });
      }
      if (q.method === 'POST' && url === '/v1/room/join') { const b = await body(q), o = rooms.join(b.code, !!b.host); return out(o ? 200 : 404, o || { error: 'no such room' }); }
      if (q.method === 'POST' && url === '/v1/room/pick') { const b = await body(q); return rooms.pick(b) ? out(200, { ok: true }) : out(400, { error: 'bad pick' }); }
      if (url === '/v1/room/state') { const p = new URL(q.url, 'http://x').searchParams, w = rooms.wait(p.get('code'), +p.get('v') || 0, p.get('id'), o => out(o ? 200 : 404, o || { error: 'no such room' })); r.on('close', w); return; }
      if (url === '/v1/stream') { r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); r.write(': listening\n\n'); streams.add(r); q.on('close', () => streams.delete(r)); return; }
      if (url === '/v1/status') return out(200, { devices: S.devices.size, online: online(), picks, listeners: streams.size, event: pub(active()), events: running().map(pub) });
      if (url === '/v1/alert.cap') { const e = pub(active()); if (!e || !e.loud) return out(404, { error: 'no active event' }); const iso = s => new Date(s * 1000).toISOString().slice(0, 19) + '-00:00';
        return out(200, `<?xml version="1.0" encoding="UTF-8"?>\n<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>sekunda-${Math.round(e.declared * 1000)}</identifier><sender>sekunda</sender><sent>${iso(e.declared)}</sent><status>${e.drill ? 'Exercise' : 'Test'}</status><msgType>Alert</msgType><scope>Public</scope><info><category>Geo</category><event>Earthquake</event><responseType>Shelter</responseType><urgency>Immediate</urgency><severity>${e.magnitude >= 6 ? 'Severe' : 'Moderate'}</severity><certainty>Likely</certainty><headline>Earthquake M${e.magnitude}: drop, cover, hold on</headline><area><areaDesc>Predicted shaking area</areaDesc><circle>${e.lat},${e.lon} ${Math.round(10 ** (.45 * e.magnitude - .9))}</circle></area></info></alert>`, 'application/cap+xml'); }
      if (q.method === 'GET' && !url.startsWith('/v1/')) {
        const f = path.join(PUB, url === '/' ? 'index.html' : path.normalize(decodeURIComponent(url))), type = MIME[path.extname(f).slice(1)];
        if (type && f.startsWith(PUB) && fs.existsSync(f)) { if (/text|json|script/.test(type) && /\bgzip\b/.test(q.headers['accept-encoding'] || '')) { const m = fs.statSync(f).mtimeMs; let z = packed.get(f); if (z?.m !== m) packed.set(f, z = { m, b: zlib.gzipSync(fs.readFileSync(f)) }); r.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip', vary: 'accept-encoding', 'content-length': z.b.length }); return r.end(z.b); } r.writeHead(200, { 'content-type': type }); return fs.createReadStream(f).pipe(r); }
      }
      out(404, { error: 'not found' });
    } catch { if (!r.headersSent) out(400, { error: 'bad request' }); }
  });
  srv.engine = A; srv.rooms = rooms; srv.store = S; srv.adminKey = S.keys.admin; srv.on('close', () => { rooms.stop(); clearInterval(timer); S.flush(); }); return srv;
}
if (process.argv[1]?.endsWith('server.js')) {
  const p = +process.env.PORT || 8080, srv = createServer({ dir: process.env.SEKUNDA_DATA || fileURLToPath(new URL('../data/', import.meta.url)), ipHeader: process.env.SEKUNDA_IP_HEADER?.toLowerCase(), keys: { secret: process.env.SEKUNDA_SECRET, admin: process.env.SEKUNDA_ADMIN } });
  srv.listen(p, () => console.log(`Sekunda is running.\n  Website         http://localhost:${p}\n  Operator page   http://localhost:${p}/ops.html${process.env.SEKUNDA_ADMIN ? '   (admin key from your settings)' : '#' + srv.adminKey + '   (keep this link private)'}\nPhones need https. In a second terminal: npx cloudflared tunnel --url http://localhost:${p}`));
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { srv.store.flush(); process.exit(0); });
}
