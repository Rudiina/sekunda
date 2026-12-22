"""Builds matched earthquake / not-earthquake windows from real recordings.

Fairness rules, so the network cannot cheat:
  * both classes get the same 20 Hz low-pass (the phone data ships with one)
  * both classes get the same onset-position, peak-amplitude and sensor-noise distributions
  * every window is peak-normalised, so loudness carries no label information
  * splits are by STATION for earthquakes and by PERSON for phone motion
"""
import glob, os, hashlib
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt, resample_poly
FS, N = 50, 128
ROOT = os.environ.get("SEKUNDA_DATA", "/tmp/d")
_lp = butter(3, 20, fs=100, output="sos")
_hp = butter(2, 0.5, "high", fs=FS, output="sos")

def _prep(x100, velocity):
    x = x100 - x100.mean(0)
    if velocity: x = np.gradient(x, 0.01, axis=0)          # velocity -> acceleration
    x = sosfiltfilt(_lp, x, axis=0)
    x = resample_poly(x, 1, 2, axis=0)
    return sosfilt(_hp, x, axis=0)

def quakes():
    out, seen = [], set()
    for f in sorted(glob.glob(f"{ROOT}/pn/dataset/waveform_train/*.npz")):
        z = np.load(f, allow_pickle=True)
        if "itp" not in z.files: continue
        d = z["data"].astype(float); h = hashlib.md5(d.tobytes()).hexdigest()
        if h in seen or not np.isfinite(d).all(): continue
        seen.add(h)
        ch = str(z["channels"]) if "channels" in z.files else "HH"
        vel = ch[1:2] not in ("N", "L", "G")
        st = "_".join(os.path.basename(f).split("_")[:2])
        out.append(dict(x=_prep(d, vel), p=int(z["itp"])//2, s=int(z["its"])//2, station=st, src="NCEDC"))
    import h5py
    g = h5py.File(f"{ROOT}/eq/ModelsAndSampleData/100samples.hdf5")["data"]
    for k in g:
        a = g[k].attrs
        out.append(dict(x=_prep(np.array(g[k], float), True), p=int(a["p_arrival_sample"])//2,
                        s=int(a["s_arrival_sample"])//2, station="TA_109C", src="STEAD", snr=float(np.mean(a["snr_db"])),
                        mag=float(a["source_magnitude"]), dist=float(a["source_distance_km"])))
    return out

def har(split):
    b = glob.glob(f"{ROOT}/har/x/**/{split}/Inertial Signals", recursive=True)
    b = [q for q in b if "__MACOSX" not in q][0]
    X = np.stack([np.loadtxt(f"{b}/total_acc_{c}_{split}.txt") for c in "xyz"], -1)
    y = np.loadtxt(f"{b}/../y_{split}.txt").astype(int); s = np.loadtxt(f"{b}/../subject_{split}.txt").astype(int)
    segs, cur = [], [X[0]]
    for i in range(1, len(X)):                             # re-join 50%-overlapping windows into continuous motion
        if s[i] == s[i-1] and y[i] == y[i-1] and np.allclose(X[i, :64], X[i-1, 64:], atol=1e-6): cur.append(X[i, 64:])
        else: segs.append((np.concatenate(cur), y[i-1], s[i-1])); cur = [X[i]]
    segs.append((np.concatenate(cur), y[-1], s[-1]))
    return [dict(x=sosfilt(_hp, a - a[0], axis=0)[25:], act=int(q), subj=int(w)) for a, q, w in segs if len(a) >= 256]

def rot(rng):
    q, r = np.linalg.qr(rng.normal(size=(3, 3))); return q * np.sign(np.diag(r))

def finish(body, after, rng):
    """body: >=N samples from onset. `after` = samples of signal visible in the window."""
    w = np.zeros((N, 3)); after = min(after, N)
    seg = body[:after].copy()
    w[N-after:] = seg
    pk = np.abs(w).max() + 1e-12
    amp = np.exp(rng.uniform(np.log(.008), np.log(.4)))     # g, same law for both classes
    w = w / pk * amp + rng.normal(size=(N, 3)) * np.exp(rng.uniform(np.log(.0004), np.log(.0025)))
    w = w @ rot(rng).T
    return (w / np.abs(w).max()).T.astype(np.float32)

SLOW = (12, 8, 6, 4, 3)                                   # Hz. Big or distant quakes and swaying buildings shake slower
AUG = 0.0                                                 # share of windows (of BOTH classes) slowed down; train.py sets it
def add_slow(items):
    for e in items: e["slow"] = [sosfilt(butter(3, f, fs=FS, output="sos"), e["x"], axis=0) for f in SLOW]
def src(e, rng, slow=None):
    if slow is not None: return e["slow"][slow]
    return e["slow"][rng.integers(len(SLOW))] if "slow" in e and rng.random() < AUG else e["x"]

def onset(rng): return int(rng.uniform(.6, 3.2) * FS)        # seconds since onset; >2.56 = fully inside shaking

def pos(q, rng, phase=None, slow=None):
    phase = phase or ("p" if rng.random() < .7 else "s")
    a = onset(rng); st = q[phase]; skip = max(0, a - N)
    body = src(q, rng, slow)[st+skip: st+skip+N]
    if len(body) < N: return pos(q, rng, "p", slow)
    return finish(body, a, rng)

def neg(segs, rng, kind=None):
    kind = kind or rng.choice(["move", "still", "knock", "rumble"], p=[.6, .1, .2, .1])
    a = onset(rng)
    if kind in ("move", "still"):
        pool = [s for s in segs if (s["act"] <= 3) == (kind == "move")]
        s = src(pool[rng.integers(len(pool))], rng); i = rng.integers(0, len(s)-N+1); b = s[i:i+N].copy()
        r = int(rng.integers(1, 16)); b[:r] *= np.linspace(0, 1, r)[:, None]
    else:
        t = np.arange(400)/100; b = np.zeros((400, 3))
        if kind == "knock":                                  # doors, drops, taps: damped resonances (synthetic)
            for _ in range(rng.integers(1, 5)):
                t0 = rng.uniform(0, 1.5) if b.any() else 0; f = rng.uniform(6, 30); tau = rng.uniform(.03, .25)
                b += (np.where(t >= t0, np.exp(-(t-t0)/tau)*np.sin(2*np.pi*f*(t-t0)), 0))[:, None]*rng.normal(size=3)
        else:                                                # passing truck / washing machine (synthetic)
            for _ in range(3):
                f = rng.uniform(4, 18); b += np.sin(2*np.pi*f*t+rng.uniform(0, 6))[:, None]*rng.normal(size=3)
            b *= (.3+.7*np.sin(np.pi*np.minimum(t/3, 1))**2)[:, None]
        b = resample_poly(sosfilt(_lp, b, axis=0), 1, 2, axis=0)[:N]
    return finish(b, a, rng)

def splits():
    q = quakes(); st = sorted({e["station"] for e in q if e["src"] == "NCEDC"})
    r = np.random.default_rng(7); r.shuffle(st)
    k = len(st); te, va = set(st[:k//4]), set(st[k//4:k//4+k//8])
    n = [e for e in q if e["src"] == "NCEDC"]
    tr = har("train"); subj = sorted({s["subj"] for s in tr}); vs = set(subj[-4:])
    return dict(
        train=([e for e in n if e["station"] not in te | va], [s for s in tr if s["subj"] not in vs]),
        val=([e for e in n if e["station"] in va], [s for s in tr if s["subj"] in vs]),
        test_ncedc=([e for e in n if e["station"] in te], har("test")),
        test_109c=([e for e in q if e["src"] == "STEAD"], har("test")))
if __name__ == "__main__":
    for k, (a, b) in splits().items(): print(k, len(a), "quakes", len({e['station'] for e in a}), "stations |", len({s['subj'] for s in b}), "people", round(sum(len(s['x']) for s in b)/50/60, 1), "min")
