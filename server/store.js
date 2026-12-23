// Keeps devices and events on disk as plain files, so a restart loses nothing. No database needed for a pilot.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
export class Store {
  constructor(dir, fixed) { this.dir = dir; this.devices = new Map(); this.events = []; this.k = null; this.keys = { secret: crypto.randomBytes(32).toString('hex'), admin: crypto.randomBytes(9).toString('base64url') }; if (!dir) return;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw new Error(`${f} in ${dir} is damaged: ${e.message}`); } };
    const k = read('keys.json'); if (k) this.keys = k; else fs.writeFileSync(path.join(dir, 'keys.json'), JSON.stringify(this.keys), { mode: 0o600 });
    for (const d of read('devices.json', [])) this.devices.set(d.id, d); this.events = read('events.json', []); for (const k of ['secret', 'admin']) if (fixed?.[k]) { if (fixed[k].length < 12) throw new Error('SEKUNDA_' + k.toUpperCase() + ' is too short: use 12 characters or more'); this.keys[k] = fixed[k]; } }
  write(f, o) { const p = path.join(this.dir, f), t = p + '.tmp'; fs.writeFileSync(t, JSON.stringify(o), { mode: 0o600 }); fs.renameSync(t, p); }         // write aside, then swap: a crash never leaves half a file
  saveEvents() { if (this.dir) try { this.write('events.json', this.events.slice(-500)); } catch (e) { console.error('Could not save: ' + e.message); } }       // at once: a quake is the worst moment to lose two seconds of memory
  save() { if (!this.dir || this.k) return; this.k = setTimeout(() => this.flush(), 2000); this.k.unref?.(); }
  flush() { clearTimeout(this.k); this.k = null; if (!this.dir) return; try { this.before?.(); this.write('devices.json', [...this.devices.values()]); this.write('events.json', this.events.slice(-500)); } catch (e) { console.error('Could not save: ' + e.message); } }   // a full disk must not stop warnings
}
