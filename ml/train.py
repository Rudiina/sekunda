"""Train SekundaNet, evaluate on unseen stations and unseen people, export weights + parity vectors."""
import json, sys, numpy as np, torch, torch.nn as nn
import data
from data import splits, pos, neg, N
torch.set_num_threads(2)
class Net(nn.Module):
    def __init__(s, c=(16, 24, 32, 32)):
        super().__init__()
        L, i = [], 3
        for o, k in zip(c, (7, 5, 5, 3)): L += [nn.Conv1d(i, o, k, 2, k//2), nn.BatchNorm1d(o), nn.ReLU()]; i = o
        s.f = nn.Sequential(*L); s.d = nn.Dropout(.2); s.o = nn.Linear(2*i, 1)
    def forward(s, x):
        h = s.f(x); return s.o(s.d(torch.cat([h.mean(2), h.amax(2)], 1)))[:, 0]
def batch(q, h, n, rng, kind=None):
    X = [pos(q[rng.integers(len(q))], rng) for _ in range(n//2)] + [neg(h, rng, kind) for _ in range(n//2)]
    return np.stack(X), np.r_[np.ones(n//2), np.zeros(n//2)].astype(np.float32)
def auc(s, y):
    r = np.empty(len(s)); r[np.argsort(s, kind="stable")] = np.arange(1, len(s)+1); p = y.sum()
    return (r[y == 1].sum()-p*(p+1)/2)/(p*(len(y)-p))
def feats(X):                                              # the 3 features of MyShake-style classifiers: IQR, zero crossings, cumulative motion
    v = np.linalg.norm(X, axis=1); q = np.quantile(v, [.25, .75], axis=1)
    zc = (np.diff(np.sign(X), axis=2) != 0).mean(2).max(1)
    return np.c_[q[1]-q[0], zc, v.mean(1), np.ones(len(v))]
def stalta(X): v = (X**2).sum(1); c = np.cumsum(v, 1); s = (c[:, 15:]-c[:, :-15])/15; return s.max(1)/(v.mean(1)+1e-9)
def score(net, X):
    net.eval()
    with torch.no_grad(): return torch.cat([net(torch.tensor(X[i:i+2000])) for i in range(0, len(X), 2000)]).numpy()
S = splits(); [data.add_slow(x) for k in S for x in S[k]]; steps = int(sys.argv[1]) if len(sys.argv) > 1 else 2500
r = np.random.default_rng(99)
data.AUG = .5; ev = {"val": batch(*S["val"], 6000, r)}                # model choice and threshold include slow shaking
data.AUG = 0; ev.update({k: batch(*S[k], 4000, r) for k in ("test_ncedc", "test_109c")})
kinds = {k: np.stack([neg(S["test_109c"][1], r, k) for _ in range(2000)]) for k in ("move", "still", "knock", "rumble")}
data.AUG = .5; print("generating"); pool = [batch(*S["train"], 512, np.random.default_rng(i)) for i in range(320)]
Fx, Fy = np.concatenate([feats(p[0]) for p in pool]), np.concatenate([p[1] for p in pool])
mu, sd = Fx.mean(0), Fx.std(0)+1e-9; mu[3], sd[3] = 0, 1; Z = (Fx-mu)/sd; w = np.zeros(4)
for _ in range(400): w -= .5*Z.T@(1/(1+np.exp(-Z@w))-Fy)/len(Fy)
runs, best = [], None; data.AUG = 0
for seed in range(3):
    torch.manual_seed(seed); net = Net(); opt = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=1e-2)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, 6e-3, steps); lf = nn.BCEWithLogitsLoss(); rg = np.random.default_rng(seed); top = 0
    for i in range(steps):
        net.train(); X, y = pool[rg.integers(len(pool))]; sel = rg.integers(0, 512, 256)
        l = lf(net(torch.tensor(X[sel])), torch.tensor(y[sel])*.96+.02); opt.zero_grad(); l.backward(); opt.step(); sch.step()
        if (i+1) % 250 == 0:
            a = auc(score(net, ev["val"][0]), ev["val"][1])
            if a > top: top, st = a, {k: v.clone() for k, v in net.state_dict().items()}
    net.load_state_dict(st); sv = score(net, ev["val"][0]); yv = ev["val"][1]
    thr = float(np.quantile(sv[yv == 0], .99))            # threshold fixed on validation only: 1% false alarms
    res = dict(seed=seed, val_auc=round(top, 4), thr=round(thr, 3))
    for k in ("test_ncedc", "test_109c"):
        s, y = score(net, ev[k][0]), ev[k][1]
        res[k] = dict(auc=round(float(auc(s, y)), 4), recall=round(float((s[y == 1] > thr).mean()), 4), false_alarm=round(float((s[y == 0] > thr).mean()), 4))
    res["false_alarm_by_kind"] = {k: round(float((score(net, v) > thr).mean()), 4) for k, v in kinds.items()}
    print(json.dumps(res)); runs.append(res)
    if best is None or top > best[0]: best = (top, net, thr, seed)
base = {}
fv, sv = (feats(ev["val"][0])-mu)/sd@w, stalta(ev["val"][0]); yv = ev["val"][1]
for k in ("test_ncedc", "test_109c"):
    X, y = ev[k]; base[k] = {}
    for nm, s, v in (("three_features", (feats(X)-mu)/sd@w, fv), ("sta_lta", stalta(X), sv)):
        t = np.quantile(v[yv == 0], .99); base[k][nm] = dict(auc=round(float(auc(s, y)), 4), recall=round(float((s[y == 1] > t).mean()), 4), false_alarm=round(float((s[y == 0] > t).mean()), 4))
print(json.dumps(base)); _, net, thr, seed = best
slow = {f: [round(float((score(net, np.stack([pos(S[k][0][r.integers(len(S[k][0]))], r, "p", i) for _ in range(2000)])) > thr).mean()), 3) for k in ("test_ncedc", "test_109c")] for i, f in enumerate(data.SLOW)}
print("recall, energy only below f Hz", slow)
data.AUG = 1.0; mv = np.stack([neg(S["test_109c"][1], r, "move") for _ in range(3000)]); data.AUG = 0
slow_move_fa = round(float((score(net, mv) > thr).mean()), 4); print("false alarms, slowed-down walking", slow_move_fa)
by_t = {}                                                  # how recall grows with seconds of shaking seen
for sec in (.6, .8, 1, 1.25, 1.5, 2, 2.5):
    old = data.onset; data.onset = lambda rng, s=sec: int(s*50)
    by_t[sec] = [round(float((score(net, np.stack([pos(S[k][0][r.integers(len(S[k][0]))], r, "p") for _ in range(2000)])) > thr).mean()), 3) for k in ("test_ncedc", "test_109c")]; data.onset = old
print("recall vs seconds", by_t)
layers = []                                                # fold batch-norm into conv so every runtime needs only conv+relu
for i in range(0, 12, 3):
    c, b = net.f[i], net.f[i+1]; g = b.weight/torch.sqrt(b.running_var+b.eps)
    layers.append(dict(w=(c.weight*g[:, None, None]).detach().numpy().round(5).tolist(), b=((c.bias-b.running_mean)*g+b.bias).detach().numpy().round(5).tolist(), stride=2, pad=c.kernel_size[0]//2))
X = ev["test_109c"][0][[0, 1, 2, 2000, 2001, 2002]]
nparam = sum(p.numel() for p in net.parameters())
json.dump(dict(fs=50, n=N, threshold=thr, params=nparam, layers=layers, out=dict(w=net.o.weight[0].detach().numpy().round(5).tolist(), b=round(float(net.o.bias), 5))), open("../engine/model.json", "w"))
json.dump(dict(x=X.round(5).tolist(), logit=score(net, X).tolist()), open("../test/parity.json", "w"))
json.dump(dict(params=nparam, chosen_seed=seed, runs=runs, baselines=base, recall_vs_seconds=by_t, recall_slow_shaking=slow, false_alarm_slowed_walking=slow_move_fa, threshold_rule="1% false alarms on validation"), open("results.json", "w"), indent=1)
print("params", nparam)
