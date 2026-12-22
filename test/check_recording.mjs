// What does the AI say about a recording saved from the live page?   node test/check_recording.mjs file.csv
import fs from 'node:fs'; import { Detector } from '../engine/detector.js';
const model = JSON.parse(fs.readFileSync(new URL('../engine/model.json', import.meta.url))), d = new Detector(model); let n = 0;
for (const l of fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').slice(1)) { const p = d.push(...l.split(',').map(Number)); if (p) { n++; console.log(`${(p.sample / 50).toFixed(1)} s  peak ${p.peak.toFixed(3)} g  ${p.quake ? 'EARTHQUAKE' : 'not a quake'}  ${(p.p * 100).toFixed(1)}%`); } }
console.log(n ? `${n} shake(s) found` : 'Nothing strong enough to look at');
