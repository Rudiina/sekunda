// Bundles the real engine into one classic script, so the site runs exactly the code that is tested.
import fs from 'node:fs'; import vm from 'node:vm'; const r = f => fs.readFileSync(new URL('../engine/' + f, import.meta.url), 'utf8');
const src = ['net.js', 'physics.js', 'detector.js', 'associator.js', 'sim.js', 'harsh.js'].map(f => r(f).replace(/^import .*$/gm, '').replace(/export (class|function|const)/g, '$1')
  .replace(/const D = Math\.PI \/ 180;/, 'const RAD = Math.PI / 180;').replace(f === 'physics.js' ? /\* D\b/g : /(?!)/, '* RAD')).join('\n');
fs.writeFileSync(new URL('./engine.js', import.meta.url), `const SK=(()=>{${src}\nreturn{world,infer,prob,Detector,Associator,phones,quake,rng,gauss,dist,tP,tS,mmi,pga};})();\n`);
fs.copyFileSync(new URL('../bench/results.json', import.meta.url), new URL('./data/bench.json', import.meta.url)); fs.copyFileSync(new URL('../study/history.json', import.meta.url), new URL('./data/history.json', import.meta.url));
for (const f of ['model.json', 'cities.json']) fs.copyFileSync(new URL('../engine/' + f, import.meta.url), new URL('./data/' + f, import.meta.url));
// index.html is a fragment for claude.ai; public/ is the complete site for any static host (Netlify, GitHub Pages).
const here = p => new URL(p, import.meta.url); fs.rmSync(here('../public'), { recursive: true, force: true }); fs.mkdirSync(here('../public'));
for (const f of ['app.js', 'i18n.js', 'engine.js', 'three.min.js', 'topojson-client.min.js', 'qrcode.js', 'live.js', 'join.js', 'ops.js', 'research.js', 'home.js', 'film.mp4', 'film.jpg', 'share.jpg', 'Sekunda-report.pdf']) fs.copyFileSync(here(f), here('../public/' + f)); fs.cpSync(here('data'), here('../public/data'), { recursive: true });
for (const page of ['index.html', 'live.html', 'join.html', 'ops.html', 'research.html', 'clock.html']) {
let html = fs.readFileSync(here(page), 'utf8');
if (page === 'index.html') { const c = {}; vm.runInNewContext(fs.readFileSync(here('i18n.js'), 'utf8') + ';this.T=T', c); const E = c.T.en, esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); html = html.replace(/(<(\w+)[^>]*\sdata-t="(\w+)"[^>]*>)(<\/\2>)/g, (m, a, _, k, z) => E[k] == null || /\{/.test(E[k]) ? m : a + esc(E[k]) + z).replace(/(<(\w+)[^>]*\sdata-c="(0\w)"[^>]*>)(<\/\2>)/g, (m, a, _, k, z) => a + esc(E['c' + k]) + z); }      // the English text is in the page itself: it shows before any script has loaded
const [head, ...rest] = html.split('</style>');
fs.writeFileSync(here('../public/' + page), '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 40 40%27%3E%3Crect width=%2740%27 height=%2740%27 rx=%279%27 fill=%27%230b0c0e%27/%3E%3Ccircle cx=%2720%27 cy=%2720%27 r=%2713%27 fill=%27none%27 stroke=%27%23fff%27 stroke-width=%273%27/%3E%3Cpath d=%27M20 20V7%27 stroke=%27%23ff4b1f%27 stroke-width=%274%27/%3E%3C/svg%3E">' + head + '[hidden]{display:none!important}</style></head><body>' + rest.join('</style>') + '</body></html>');
}
