import json, numpy as np
m = json.load(open("../engine/model.json")); f = lambda a: ",".join(f"{v:.5g}f" if ("." in f"{v:.5g}" or "e" in f"{v:.5g}") else f"{v:.5g}.0f" for v in np.ravel(a))
s = "// generated from engine/model.json by make_model_h.py\n#pragma once\n#define SK_THRESHOLD %.5ff\n" % m["threshold"]
for i, l in enumerate(m["layers"]):
    w = np.array(l["w"]); s += f"static const float SK_W{i}[{w.size}]={{{f(w)}}};\nstatic const float SK_B{i}[{len(l['b'])}]={{{f(l['b'])}}};\n"
s += f"static const float SK_OW[{len(m['out']['w'])}]={{{f(m['out']['w'])}}};\nstatic const float SK_OB={m['out']['b']:.5f}f;\n"
open("sekunda/sk_model.h", "w").write(s)
