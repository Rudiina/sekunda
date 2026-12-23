// One device, real held-out recordings. First: cd ml && python3 export_streams.py   Then: node test/device.js
import fs from 'node:fs'; import { Detector } from '../engine/detector.js'; 
const J = f => JSON.parse(fs.readFileSync(new URL(f, import.meta.url))), model = J('../engine/model.json');
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return +s[Math.floor((s.length - 1) * p)]?.toFixed(2); }, R = {};
if (fs.existsSync('/tmp/streams/index.json')) {
  const agg = {};
  for (const e of J('/tmp/streams/index.json')) { const b = fs.readFileSync('/tmp/streams/' + e.f), x = new Float32Array(b.buffer, b.byteOffset, b.length / 4), d = new Detector(model), a = agg[e.kind] ??= { n: 0, hit: 0, picks: 0, trig: 0, hours: 0, delay: [] };
    a.n++; a.hours += x.length / 3 / 180000; let got = false;
    for (let i = 0; i < x.length; i += 3) { const p = d.push(x[i], x[i + 1], x[i + 2]); if (p) { a.trig++; if (p.quake) { a.picks++; if (!got && e.p && i / 3 >= e.p) { got = true; a.hit++; a.delay.push((i / 3 - e.p) / 50); } } } } }
  R.device = Object.fromEntries(Object.entries(agg).map(([k, a]) => [k, a.delay.length ? { recordings: a.n, detected: +(a.hit / a.n).toFixed(3), median_seconds_after_P: q(a.delay, .5) } : { hours: +a.hours.toFixed(2), energy_triggers: a.trig, false_quakes: a.picks, per_hour: +(a.picks / a.hours).toFixed(2) }]));
}
// The hard case: the phone lies still, then somebody moves it. Tried from every point of the movement data, with a fresh detector each time, so nothing is slept through.
if (R.device) { let starts = 0, noticed = 0, called = 0, w = 7; const noise = () => ((w = w * 16807 % 2147483647) / 2147483647 - .5) * 2e-3; for (const e of J('/tmp/streams/index.json').filter(e => e.kind === 'moving')) { const b = fs.readFileSync('/tmp/streams/' + e.f), x = new Float32Array(b.buffer, b.byteOffset, b.length / 4), n = x.length / 3; for (let o = 0; o + 500 <= n; o += 128) { const d = new Detector(model); for (let i = 0; i < 700; i++) d.push(x[o * 3] + noise(), x[o * 3 + 1] + noise(), x[o * 3 + 2] + noise()); let seen = 0, q = 0; for (let i = o; i < o + 500; i++) { const p = d.push(x[i * 3], x[i * 3 + 1], x[i * 3 + 2]); if (p) { seen = 1; if (p.quake) q = 1; } } starts++; noticed += seen; called += q; } } R.device.moved_after_rest = { times: starts, noticed, called_a_quake: called }; }
console.log(JSON.stringify(R.device, null, 1)); fs.writeFileSync(new URL('./device-results.json', import.meta.url), JSON.stringify(R.device, null, 1));
