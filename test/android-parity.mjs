// The Android detector must give the same answers as the tested JavaScript one.   node test/android-parity.mjs   (needs a JDK)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { Detector } from '../engine/detector.js';
const root = new URL('../', import.meta.url).pathname, J = f => JSON.parse(fs.readFileSync(root + f)), model = J('engine/model.json'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'skp')), files = [], want = [];
J('site/data/replays.json').forEach((r, i) => { const x = Float32Array.from(r.x, v => v * r.scale), f = path.join(d, i + '.f32'), D = new Detector(model); fs.writeFileSync(f, Buffer.from(x.buffer)); files.push(f);
  for (let k = 0; k + 2 < x.length; k += 3) { const p = D.push(x[k], x[k + 1], x[k + 2]); if (p) want.push(`${i + 1} pick ${p.sample} ${p.peak.toFixed(6)} ${p.logit.toFixed(5)} ${p.quake}`); const g = D.grow(); if (g) want.push(`${i + 1} grow ${D.n} ${g.toFixed(6)}`); } });
execFileSync('javac', ['-d', d, root + 'android/app/src/main/java/io/github/rudiina/sekunda/Detector.java', root + 'android/ParityCheck.java'], { stdio: ['ignore', 'ignore', 'inherit'] });
const got = execFileSync('java', ['-cp', d, 'io.github.rudiina.sekunda.ParityCheck', root + 'android/app/src/main/assets/model.txt', ...files]).toString().trim().split('\n');
const same = got.length === want.length && got.every((g, i) => { const a = g.split(' '), b = want[i].split(' '); return a.length === b.length && a.every((v, k) => v === b[k] || Math.abs(v - b[k]) < 2e-4); });
if (!same || !want.length) { console.error('MISMATCH\n', want, got); process.exit(1); } console.log(`Android detector matches JavaScript: ${want.length} results on ${files.length} recordings`);
