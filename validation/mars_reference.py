"""Independent reference calculation for the MARS engine (written separately from the TypeScript code).

It implements the agreed rules (2 Dec 2026) directly from their wording:
  - positivity = positive / (positive + negative); blanks are not negatives;
  - tests under the same clinic visit (Parent Event) are one positive encounter;
  - "positive again" = consecutive positive encounters of one person 1-28 days apart, counted where and when the second
    positive happened;
  - separate visits with malaria tests by one person on one day are a data issue (never a repeat);
  - treated = an antimalarial recorded on the same visit as the positive encounter.
Added 4 Dec 2026:
  - drug outcome: positive encounters grouped by the drug recorded on that visit (AL only, DHA-PPQ only, other or both,
    none), counted where and when that visit happened, leaving out visits less than 28 days before the load date; a
    visit "repeats" when it is the earlier half of a repeat pair;
  - evidence order of a repeat pair: 4 if the species (repeat visit, else earlier visit) is recorded and is neither
    P. falciparum nor mixed; else 5 if no positive slide at the repeat; else 3 if no ACT at the earlier visit; else 1 if
    the species is P. falciparum, otherwise 2;
  - slide at repeat: any slide (positive or not) recorded on the repeat visit.
Added 10 Dec 2026:
  - retest: a later clinic visit with any malaria test 1-28 days after the person's most recent earlier positive (for a
    positive visit, the second half of a repeat pair; otherwise measured from the latest positive encounter on or before
    that day). Counted where and when the retest happened. Each retested person is classed by their best retest result:
    positive, else negative, else no valid result.
Added 15 Dec 2026 (owner: every return 1-28 days; programme feedback):
  - slide among people retested: people with a blood slide (any result) at any retest, and people with a positive
    slide at any retest, counted where and when the retest happened;
  - antimalarial at the return visit of each repeat pair, from the medicine groups on each visit: "none" if none at the
    return visit; else "firstNone" if none at the earlier visit; else "same" if every group at the return visit was
    also recorded at the earlier visit; else "added" if any group was also recorded at the earlier visit; otherwise
    "switched" (Codex Round 7: additions are not switches). Also the drug kind (al/dha/other/none) at each visit.

Usage:
    python validation/mars_reference.py make-fixture test/fixtures-synthetic/dataset.json   # synthetic data, fixed seed
    python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json test/fixtures-synthetic/golden.json
The TypeScript golden test (test/engine.golden.test.ts) must reproduce golden.json exactly. No real data are used.
"""
from __future__ import annotations

import json
import random
import sys
from collections import defaultdict
from datetime import date, timedelta

MIN_GAP, MAX_GAP = 1, 28  # 7-28, widened to 3-28 (11 Dec 2026) and to 1-28 (15 Dec 2026) by the owner


def days(a: str, b: str) -> int:
    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def month(d: str) -> str:
    return d[:4] + d[5:7]


def make_fixture(path: str) -> None:
    rnd = random.Random(20261202)
    units = {"D1": {"name": "Synthetic District", "level": 3, "parent": None}}
    for s in range(3):
        sid = f"S{s}"
        units[sid] = {"name": f"Sub-county {s}", "level": 5, "parent": "D1"}
        for f in range(3):
            units[f"F{s}{f}"] = {"name": f"Facility {s}{f}", "level": 6, "parent": sid}
    facs = [k for k, v in units.items() if v["level"] == 6]
    tests, meds = [], []
    start = date(2026, 7, 1)
    n = 0
    for person in range(400):
        p = f"P{person:04d}"
        home = rnd.choice(facs)
        d = start + timedelta(days=rnd.randrange(0, 150))
        for _ in range(rnd.choice([1, 1, 1, 2, 2, 3, 4])):
            ou = home if rnd.random() > 0.05 else rnd.choice(facs)
            visit = f"V{n:05d}"
            r = rnd.choices(["pos", "neg", "nr", "ind", "unm"], [40, 50, 6, 2, 2])[0]
            m = rnd.choices(["rdt", "bs", "pcr"], [92, 7, 1])[0]
            tests.append({"id": f"T{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "m": m, "r": r, "v": visit if rnd.random() > 0.02 else None})
            n += 1
            if r == "pos" and rnd.random() < 0.15:  # a slide as well as an RDT on the same visit
                tests.append({"id": f"T{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "m": "bs", "r": "pos", "v": visit})
                n += 1
            if rnd.random() < 0.03:  # a second, separate visit on the same day (double entry)
                tests.append({"id": f"T{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "m": "rdt", "r": r, "v": f"V{n:05d}x"})
                n += 1
            if r == "pos" and rnd.random() < 0.7:
                code = rnd.choice(["M04A03501A730E", "M04A03501A731E", "M04A03507A745E"])
                meds.append({"id": f"M{n:05d}", "p": p, "ou": ou, "d": d.isoformat(), "v": visit, "code": code, "qty": 24, "qtyRx": rnd.choice([24, 24, 18, None])})
            d = d + timedelta(days=rnd.choice([0, 1, 2, 3, 9, 14, 21, 27, 28, 29, 40, 60]))
            if d > date(2026, 11, 30):
                break
    sp_rnd = random.Random(4122026)  # species on positive slides, drawn separately so the rest of the fixture is unchanged
    species = ["Plasmodium falciparum", "Plasmodium falciparum", "Plasmodium falciparum", "Plasmodium malariae", "Plasmodium ovale", "Mixed infection", None]
    for t in tests:
        if t["m"] == "bs" and t["r"] == "pos":
            sp = sp_rnd.choice(species)
            if sp:
                t["sp"] = sp
    json.dump({"units": units, "tests": tests, "meds": meds, "today": "2026-12-02"}, open(path, "w"), indent=0)
    print(f"wrote {len(tests)} tests, {len(meds)} medicines for 400 synthetic people -> {path}")


NAMES = json.load(open(__file__.rsplit("validation", 1)[0] + "src/config/antimalarials.json", encoding="utf-8"))


def drug_kind(code: str) -> str:
    n = NAMES.get(code, "").lower()
    if "lumefantrine" in n:
        return "al"
    if "dihydroartemisinin" in n:
        return "dha"
    if "/" in n and ("artesunate" in n or "piperaquine" in n):
        return "act"
    return "x"


def med_group(code: str) -> str:
    n = NAMES.get(code, "").lower()
    if "lumefantrine" in n:
        return "AL"
    if "dihydroartemisinin" in n:
        return "DHA-PPQ"
    if "artesunate" in n and ("injection" in n or "rectal" in n):
        return "artesunate"
    if "/" in n and ("artesunate" in n or "piperaquine" in n):
        return "other ACT"
    if "artemether" in n:
        return "artemether injection"
    if "quinine" in n:
        return "quinine"
    return "other"


def return_class(a, b) -> str:
    if not b["groups"]:
        return "none"
    if not a["groups"]:
        return "firstNone"
    if b["groups"] <= a["groups"]:
        return "same"
    return "added" if b["groups"] & a["groups"] else "switched"


def golden(src: str, out: str) -> None:
    D = json.load(open(src))
    units, tests, meds = D["units"], D["tests"], D["meds"]
    def facs_under(u):
        kids = [k for k, v in units.items() if v["parent"] == u]
        return [u] if units[u]["level"] == 6 else [f for k in kids for f in facs_under(k)]
    med_visits = defaultdict(list)
    for m in meds:
        if m["v"]:
            med_visits[m["v"]].append(m)
    # positive encounters
    enc = {}
    all_methods = defaultdict(set)
    for i, t in enumerate(tests):
        key = (t["p"], t["v"] or "test:" + t["id"])
        all_methods[key].add(t["m"])
        if t["r"] != "pos":
            continue
        e = enc.setdefault(key, {"p": t["p"], "ou": t["ou"], "d": t["d"], "v": t["v"], "pos": []})
        e["pos"].append((t["d"], i, t))
        if t["d"] < e["d"]:
            e["d"], e["ou"] = t["d"], t["ou"]
    for key, e in enc.items():
        e["key"] = key
        ms = med_visits.get(e["v"], []) if e["v"] else []
        e["treated"] = bool(ms)
        e["al"] = any(m["code"] in ("M04A03501A730E", "M04A03501A731E") for m in ms)
        kinds = {drug_kind(m["code"]) for m in ms}
        e["drug"] = "al" if "al" in kinds and "dha" not in kinds else "dha" if "dha" in kinds and "al" not in kinds else "other" if ms else "none"
        e["act"] = bool(kinds & {"al", "dha", "act"})
        e["groups"] = {med_group(m["code"]) for m in ms}
        e["methods"] = {t["m"] for _, _, t in e["pos"]}
        e["all"] = all_methods[key]
        e["sp"] = next((t["sp"] for _, _, t in sorted(e["pos"], key=lambda x: (x[0], x[1])) if t.get("sp")), None)
    by_p = defaultdict(list)
    for (p, k), e in enc.items():
        by_p[p].append((e["d"], f"{p}|{k}", e))
    pairs = []
    for p, es in by_p.items():
        es.sort()
        for (_, _, a), (_, _, b) in zip(es, es[1:]):
            g = days(a["d"], b["d"])
            if MIN_GAP <= g <= MAX_GAP:
                pairs.append({"p": p, "first": a["d"], "second": b["d"], "ou": b["ou"], "gap": g, "a": a, "b": b})
    followed = {x["a"]["key"] for x in pairs}
    # retests (written from the rule above, separately from the TypeScript)
    visits = {}
    for t in tests:
        key = (t["p"], t["v"] or "test:" + t["id"])
        v = visits.setdefault(key, {"p": t["p"], "d": t["d"], "ou": t["ou"], "r": set(), "m": set()})
        v["r"].add(t["r"])
        v["m"].add(t["m"])
        if t["d"] < v["d"]:
            v["d"], v["ou"] = t["d"], t["ou"]
    retests = [{"p": x["p"], "ou": x["ou"], "d": x["second"], "res": "pos", "slide": "bs" in x["b"]["all"], "slide_pos": "bs" in x["b"]["methods"]} for x in pairs]
    pos_days = defaultdict(list)
    for e in enc.values():
        pos_days[e["p"]].append(e["d"])
    for key, v in visits.items():
        if "pos" in v["r"]:
            continue
        earlier = [d for d in pos_days.get(v["p"], []) if d <= v["d"]]
        if earlier and MIN_GAP <= days(max(earlier), v["d"]) <= MAX_GAP:
            retests.append({"p": v["p"], "ou": v["ou"], "d": v["d"], "res": "neg" if "neg" in v["r"] else "none", "slide": "bs" in v["m"], "slide_pos": False})

    def tier(x) -> int:
        sp = x["b"]["sp"] or x["a"]["sp"]
        if sp and "falciparum" not in sp.lower() and "mixed" not in sp.lower():
            return 4
        if "bs" not in x["b"]["methods"]:
            return 5
        if not x["a"]["act"]:
            return 3
        return 1 if sp and "falciparum" in sp.lower() and "mixed" not in sp.lower() else 2
    visits_day = defaultdict(set)
    for t in tests:
        visits_day[(t["p"], t["d"])].add(t["v"] or "test:" + t["id"])
    same_day = sorted(f"{p}|{d}" for (p, d), v in visits_day.items() if len(v) > 1)

    months = ["202607", "202608", "202609", "202610", "202611"]
    result = {}
    for u in ["D1", "S0", "S1", "S2", "F00", "F11"]:
        fs = set(facs_under(u))
        for per in [("all", months)] + [(m, [m]) for m in months]:
            pid, ms = per
            ts = [t for t in tests if t["ou"] in fs and month(t["d"]) in ms]
            pos = sum(t["r"] == "pos" for t in ts)
            neg = sum(t["r"] == "neg" for t in ts)
            blank_old = sum(1 for t in ts if t["r"] == "nr" and days(t["d"], D["today"]) > 7)
            es = [e for e in enc.values() if e["ou"] in fs and month(e["d"]) in ms]
            people = {e["p"] for e in es}
            ps = [x for x in pairs if x["ou"] in fs and month(x["second"]) in ms]
            rt = [x for x in retests if x["ou"] in fs and month(x["d"]) in ms]
            best = {}
            for x in rt:
                rank = {"pos": 0, "neg": 1, "none": 2}[x["res"]]
                best[x["p"]] = min(best.get(x["p"], 3), rank)
            result[f"{u}|{pid}"] = {
                "tests": len(ts), "rdt": sum(t["m"] == "rdt" for t in ts), "bs": sum(t["m"] == "bs" for t in ts),
                "pos": pos, "neg": neg, "blankOld": blank_old,
                "positivity": round(100 * pos / (pos + neg), 1) if pos + neg else None,
                "encounters": len(es), "positivePatients": len(people),
                "suspectedPatients": len({x["p"] for x in ps}), "suspectedPairs": len(ps),
                "retestedPeople": len(best), "retestVisits": len(rt),
                "retestedNegative": sum(v == 1 for v in best.values()), "retestedNoResult": sum(v == 2 for v in best.values()),
                "slideRetested": len({x["p"] for x in rt if x["slide"]}), "slidePositive": len({x["p"] for x in rt if x["slide_pos"]}),
                "returnTreatment": {k: sum(return_class(x["a"], x["b"]) == k for x in ps) for k in ("switched", "added", "same", "firstNone", "none")},
                "transitions": {g: {h: sum(1 for x in ps if x["a"]["drug"] == g and x["b"]["drug"] == h) for h in ("al", "dha", "other", "none")} for g in ("al", "dha", "other", "none")},
                "treated": sum(e["treated"] for e in es), "al": sum(e["al"] for e in es),
                "evidence": {str(k): sum(tier(x) == k for x in ps) for k in range(1, 6)},
                "slideAtRepeat": sum("bs" in x["b"]["all"] for x in ps),
                "pending": sum(days(e["d"], D["today"]) < MAX_GAP for e in es),
                "drugs": {
                    g: [sum(1 for e in done if e["drug"] == g), sum(1 for e in done if e["drug"] == g and e["key"] in followed)]
                    for done in [[e for e in es if days(e["d"], D["today"]) >= MAX_GAP]]
                    for g in ("al", "dha", "other", "none")
                },
            }
    json.dump({"results": result, "sameDay": same_day, "pairs": len(pairs)}, open(out, "w"), indent=1, sort_keys=True)
    print(f"golden: {len(result)} place-period results, {len(pairs)} repeat pairs, {len(same_day)} same-day issues -> {out}")


if __name__ == "__main__":
    if sys.argv[1] == "make-fixture":
        make_fixture(sys.argv[2])
    else:
        golden(sys.argv[2], sys.argv[3])
