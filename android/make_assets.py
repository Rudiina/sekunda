"""Copies the trained network and the city list into the app, in a form plain Java can read."""
import json, os
os.chdir(os.path.dirname(os.path.abspath(__file__))); m = json.load(open("../engine/model.json")); o = [m["threshold"], len(m["layers"])]
for l in m["layers"]:
    w = l["w"]; o += [len(w), len(w[0]), len(w[0][0]), l["stride"], l["pad"]] + [v for a in w for b in a for v in b] + l["b"]
o += [len(m["out"]["w"])] + m["out"]["w"] + [m["out"]["b"]]
open("app/src/main/assets/model.txt", "w").write(" ".join(map(str, o)))
c = json.load(open("../engine/cities.json")); s = json.load(open("../site/data/schools.json"))["list"]   # schools carry a fourth column: such a phone learns the school bells first
open("app/src/main/assets/cities.tsv", "w", encoding="utf-8").write("\n".join(f"{n}, {cc}\t{la}\t{lo}" for n, la, lo, p, cc in c) + "\n" + "\n".join(f"{n}\t{la}\t{lo}\tschool" for n, la, lo in s))
