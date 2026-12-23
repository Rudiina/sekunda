// Runs inside CI: a virtual phone, the real app and the real server.  Usage: node test/android-e2e.mjs app-debug.apk
import fs from 'node:fs'; import net from 'node:net'; import os from 'node:os'; import { execFileSync, spawnSync } from 'node:child_process'; import assert from 'node:assert/strict';
const S = 'http://127.0.0.1:8080/v1/', K = { 'x-admin': process.env.SEKUNDA_ADMIN }, PK = 'io.github.rudiina.sekunda', sleep = ms => new Promise(r => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', timeout: 90000, maxBuffer: 1e8 }), admin = async () => (await fetch(S + 'admin', { headers: K })).json(), log = () => adb('logcat', '-d', '-s', 'Sekunda:*', 'AndroidRuntime:E');
const until = async (what, f, s = 60) => { const t = Date.now(); for (;;) { let v; try { v = await f(); } catch (e) { v = null; } if (v) { console.log('OK  ' + what + ' (' + ((Date.now() - t) / 1000).toFixed(1) + ' s)'); return v; } if (Date.now() - t > s * 1000) { console.log(log().slice(-6000)); shot('failed'); throw new Error('Timed out: ' + what); } await sleep(500); } };
fs.mkdirSync('shots', { recursive: true }); const shot = n => { try { fs.writeFileSync(`shots/${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 })); } catch (e) { console.log('no screenshot', e.message); } };
const con = net.connect(5554, '127.0.0.1'); con.on('data', () => {}); await sleep(500); con.write('auth ' + fs.readFileSync(os.homedir() + '/.emulator_console_auth_token', 'utf8').trim() + '\n');
const set = (x, y, z) => con.write(`sensor set acceleration ${x.toFixed(4)}:${y.toFixed(4)}:${z.toFixed(4)}\n`);
const play = async r => { const t0 = performance.now(), n = r.x.length / 3; for (let i = 0; i < n;) { set(r.x[i * 3] * r.scale * 9.81, r.x[i * 3 + 1] * r.scale * 9.81, 9.81 + r.x[i * 3 + 2] * r.scale * 9.81); await sleep(8); i = Math.max(i + 1, Math.round((performance.now() - t0) / 20)); } set(0, 0, 9.81); };
const recordings = JSON.parse(fs.readFileSync(new URL('../site/data/replays.json', import.meta.url))), shakes = () => (log().match(/shake peak/g) || []).length;
try {
  set(0, 0, 9.81); adb('install', '-r', process.argv[2]); adb('shell', 'pm', 'grant', PK, 'android.permission.POST_NOTIFICATIONS'); adb('logcat', '-c');
  adb('shell', 'am', 'start', '-n', PK + '/.MainActivity'); await sleep(4000); shot('1-setup');
  adb('shell', 'am', 'start', '-S', '-n', PK + '/.MainActivity', '--es', 'server', 'http://10.0.2.2:8080', '--es', 'city', "'Tetovo, MK'");
  await until('phone joined the network', async () => (await admin()).online === 1); const d = (await admin()).devices[0]; assert.equal(d.kind, 'phone'); assert.ok(Math.abs(d.lat - 42.01) < .02, 'city position ' + d.lat);
  await sleep(15000); shot('2-listening');
  adb('shell', 'input', 'keyevent', '223'); await sleep(3000); assert.match(adb('shell', 'dumpsys', 'power'), /mWakefulness=(Asleep|Dozing)/); console.log('OK  screen is off');
  const quakes = recordings.filter(r => r.kind === 'quake'); for (let i = 0; i < 6 && !(await admin()).picks; i++) { await sleep(13000); const b = shakes(); await play(quakes[i % quakes.length]); await sleep(3000); console.log(`    played earthquake recording ${i + 1}: phone noticed ${shakes() - b} shake(s), server has ${(await admin()).picks} report(s)`); }
  assert.ok((await admin()).picks > 0, 'the app never reported the recorded earthquake'); console.log('OK  real earthquake recording reported with the screen off');
  await sleep(13000); const before = (await admin()).picks; await play(recordings.find(r => r.kind === 'walk')); await sleep(3000); assert.equal((await admin()).picks, before); console.log('OK  walking was not reported');
  assert.ok(!/warning alert/.test(log())); console.log('OK  one phone alone raised no warning');
  const t = Date.now(); await fetch(S + 'drill', { method: 'POST', headers: K, body: JSON.stringify({ lat: 42.1, lon: 21.4, mag: 6.1 }) });
  await until('drill reached the sleeping phone', () => /warning alert=true drill=true/.test(log()), 15); console.log('    ' + log().match(/warning alert.*/)[0], '| after', Date.now() - t, 'ms');
  await until('warning is on the locked screen', () => /ResumedActivity.*AlertActivity/.test(adb('shell', 'dumpsys', 'activity', 'activities')), 15); shot('3-warning');
  await sleep(95000); adb('shell', 'input', 'keyevent', '4'); adb('shell', 'svc', 'wifi', 'disable'); adb('shell', 'svc', 'data', 'disable'); await until('notices a lost connection', () => /offline:/.test(log()), 60); adb('shell', 'svc', 'wifi', 'enable'); adb('shell', 'svc', 'data', 'enable'); const n = (await admin()).now; await until('reconnects by itself', async () => { const a = await admin(); return a.now > n + 3 && a.devices[0].ago < 2; }, 90);
  adb('shell', 'dumpsys', 'battery', 'unplug'); adb('shell', 'input', 'keyevent', '224'); adb('shell', 'wm', 'dismiss-keyguard'); await sleep(1500); adb('shell', 'am', 'start', '-n', PK + '/.MainActivity'); await sleep(2500); shot('4-unplugged'); adb('shell', 'dumpsys', 'battery', 'reset');
  adb('shell', 'am', 'start', '-S', '-n', PK + '/.MainActivity', '--es', 'server', 'http://10.0.2.2:8080', '--es', 'city', "'Vasil Glavinov, Cair, school'"); await until('joins as a school phone', async () => (await admin()).devices.some(d => d.kind === 'school' && d.name.startsWith('Vasil Glavinov')), 40); await sleep(4000); shot('5-school');
  assert.ok(!/FATAL EXCEPTION/.test(log()), 'the app crashed'); console.log('OK  no crashes\nALL PASSED');
} finally { con.end(); fs.writeFileSync('shots/log.txt', log()); }
