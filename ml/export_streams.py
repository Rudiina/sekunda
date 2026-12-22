"""Continuous held-out streams for the end-to-end detector test (test stations, test people only)."""
import numpy as np, json, os
from data import splits
S = splits(); r = np.random.default_rng(5); out = []; os.makedirs("/tmp/streams", exist_ok=True)
for k in ("test_ncedc", "test_109c"):
    for i, q in enumerate(S[k][0]):
        b = q["x"][q["p"]-20:q["p"]+400]; b = b/np.abs(b[:120]).max()*np.exp(r.uniform(np.log(.01), np.log(.1)))
        x = np.r_[np.zeros((500, 3)), b] + r.normal(size=(500+len(b), 3))*.001
        x.astype("<f4").tofile(f"/tmp/streams/{k}_{i}.f32"); out.append(dict(f=f"{k}_{i}.f32", kind=k, p=520))
for i, s in enumerate(S["test_ncedc"][1]):
    if s["act"] <= 3: (s["x"]+r.normal(size=s["x"].shape)*.001).astype("<f4").tofile(f"/tmp/streams/mv_{i}.f32"); out.append(dict(f=f"mv_{i}.f32", kind="moving", act=s["act"]))
for i in range(6): (r.normal(size=(180000, 3))*.0015).astype("<f4").tofile(f"/tmp/streams/st_{i}.f32"); out.append(dict(f=f"st_{i}.f32", kind="table"))
json.dump(out, open("/tmp/streams/index.json", "w"))
