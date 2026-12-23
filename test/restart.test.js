// The server can restart in the middle of an earthquake. Phones that have not been warned yet must still be warned, and nobody twice.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import http from 'node:http'; import { createServer } from '../server/server.js'; import { phones } from '../engine/sim.js'; import { tP, dist } from '../engine/physics.js';
const C = JSON.parse(fs.readFileSync(new URL('../engine/cities.json', import.meta.url))).map(([name, lat, lon, pop]) => ({ name, lat, lon, pop }));
test('a restart in the middle of a quake: the warning goes on, with the same id', { timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-')), up = async () => { const s = createServer({ dir, perIp: 1e9 }); await new Promise(r => s.listen(0, r)); t.after(() => down(s)); s.U = `http://127.0.0.1:${s.address().port}`; return s; }, down = s => { s.close(); s.closeAllConnections?.(); };
  const post = (s, p, b) => fetch(s.U + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json()), ask = (s, r, v = 0) => fetch(`${s.U}/v1/poll?id=${r.id}&token=${r.token}&v=${v}`, { signal: AbortSignal.timeout(3000) }).then(x => x.json());
  let s = await up(); const D = phones(C, 42, 21.43, { share: .004, radius: 60, cap: 60, seed: 2 }), reg = []; for (const d of D) reg.push(await post(s, '/v1/register', { lat: d.lat, lon: d.lon })); const quiet = (await ask(s, reg[0])).v;
  s.store.flush(); const q = { lat: 42.05, lon: 21.3 }, t0 = Date.now() / 1000 - 12, send = () => Promise.all(D.map((d, i) => post(s, '/v1/pick', { id: reg[i].id, token: reg[i].token, ago: Date.now() / 1000 - t0 - tP(dist(q.lat, q.lon, d.lat, d.lon), 10), peak: .08 })));
  await send(); await new Promise(r => setTimeout(r, 1000)); const before = (await ask(s, reg[0])).event; assert.ok(before?.alert, 'warned before the restart');
  const disk = fs.readFileSync(path.join(dir, 'events.json'), 'utf8'); s = await up();          // a crash: the first server never got to say goodbye
  assert.ok(JSON.parse(disk).length === 1, 'the quake was on disk before the crash');
  const after = await ask(s, reg[1], quiet); assert.ok(after.event?.alert, 'the new server still warns'); assert.equal(after.event.id, before.id); assert.ok(Math.abs(after.event.magnitude - before.magnitude) < .11);
  await send(); await new Promise(r => setTimeout(r, 1000)); const again = await ask(s, reg[0]); assert.equal(again.event.id, before.id, 'the same quake found again must not ring twice'); assert.equal(s.engine.events(Date.now() / 1000).length, 1);
});
test('texts are sent compressed to browsers that can read it', { timeout: 30000 }, async t => {
  const s = createServer(); t.after(() => { s.close(); s.closeAllConnections?.(); }); await new Promise(r => s.listen(0, r)); const get = h => new Promise(ok => http.get({ port: s.address().port, path: '/app.js', headers: h }, r => { const b = []; r.on('data', c => b.push(c)); r.on('end', () => ok({ h: r.headers, b: Buffer.concat(b) })); }));
  const z = await get({ 'accept-encoding': 'gzip' }), p = await get({}); assert.equal(z.h['content-encoding'], 'gzip'); assert.ok(z.b.length < p.b.length / 2); assert.equal(zlib.gunzipSync(z.b).toString(), p.b.toString()); });
