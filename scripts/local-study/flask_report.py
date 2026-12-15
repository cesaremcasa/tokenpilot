#!/usr/bin/env python3
"""Summarize paired baseline/candidate local-runner results. Usage: summarize.py RESULTS_DIR"""
import json, math, os, re, sys

MODEL = "anthropic/claude-haiku-5.5"
PAIRS = ["flask-1", "flask-2"]
ARMS = ["baseline", "candidate"]
STATUSES = {"finished", "no_tool_call", "max_turns"}
EXIT_KEYS = ("exit_code", "returncode", "exit", "code")


class Bad(Exception):
    pass


def isint(x):
    return isinstance(x, int) and not isinstance(x, bool)


def load(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        raise Bad("cannot read/parse %s (%s)" % (os.path.basename(path), type(e).__name__))


def parse_log(name, arm, doc):
    if not isinstance(doc, dict):
        raise Bad(name + ": log not an object")
    if doc.get("arm") != arm:
        raise Bad(name + ": arm mismatch")
    if doc.get("model") != MODEL:
        raise Bad(name + ": model mismatch")
    if doc.get("status") not in STATUSES:
        raise Bad(name + ": invalid status")
    evs = doc.get("events")
    if not isinstance(evs, list):
        raise Bad(name + ": events missing")
    calls = []
    for e in evs:
        if not isinstance(e, dict) or e.get("type") != "api":
            continue
        if e.get("ok") is not True:
            raise Bad(name + ": failed api event")
        u = e.get("usage")
        if not isinstance(u, dict):
            raise Bad(name + ": missing usage")
        i, o, t, c = u.get("input"), u.get("output"), u.get("total"), u.get("cost")
        if not (isint(i) and isint(o) and isint(t)) or min(i, o, t) < 0:
            raise Bad(name + ": non-integer token usage")
        if t != i + o:
            raise Bad(name + ": total != input+output")
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not math.isfinite(c) or c < 0:
            raise Bad(name + ": invalid cost")
        if u.get("model") != MODEL:
            raise Bad(name + ": call model mismatch")
        p = u.get("provider")
        if not isinstance(p, str) or p.lower() != "anthropic":
            raise Bad(name + ": provider not Anthropic")
        cr = u.get("cache_read")
        if cr is not None and not isint(cr):
            raise Bad(name + ": bad cache_read")
        calls.append({"turn": e.get("turn"), "input": i, "output": o, "total": t,
                      "cost_usd": float(c), "cache_read": cr,
                      "provider": p, "model": u["model"]})
    if not calls:
        raise Bad(name + ": no api calls")
    tot = {"input": sum(c["input"] for c in calls), "output": sum(c["output"] for c in calls),
           "total": sum(c["total"] for c in calls),
           "cost_usd": math.fsum(c["cost_usd"] for c in calls)}
    if isint(doc.get("tokens_total")) and doc["tokens_total"] != tot["total"]:
        raise Bad(name + ": tokens_total mismatch")
    ct = doc.get("cost_total")
    if isinstance(ct, (int, float)) and not isinstance(ct, bool) and \
            not math.isclose(ct, tot["cost_usd"], rel_tol=1e-6, abs_tol=1e-9):
        raise Bad(name + ": cost_total mismatch")
    return {"run_status": doc["status"], "api_calls": len(calls), "tokens": {
        "input": tot["input"], "output": tot["output"], "total": tot["total"]},
        "cost_usd": tot["cost_usd"], "calls": calls}


def parse_grades(doc):
    if isinstance(doc, dict):
        for k in ("results", "grades"):
            if isinstance(doc.get(k), list):
                doc = doc[k]
                break
    if not isinstance(doc, list):
        raise Bad("grades: results list missing")
    out = {}
    for ent in doc:
        if not isinstance(ent, dict):
            raise Bad("grades: entry not object")
        found = set()
        strs = [v for v in ent.values() if isinstance(v, str)]
        for p in PAIRS:
            for a in ARMS:
                key = "%s-%s" % (p, a)
                if any(re.search(r"(?<![\w-])" + re.escape(key) + r"(?![\w-])", s) for s in strs):
                    found.add((p, a))
        if not found:
            pv = next((ent[k] for k in ("pair", "task", "id", "name") if isinstance(ent.get(k), str)), None)
            av = ent.get("arm")
            if pv in PAIRS and av in ARMS:
                found.add((pv, av))
        if len(found) != 1:
            raise Bad("grades: cannot identify entry")
        k = found.pop()
        if k in out:
            raise Bad("grades: duplicate entry for %s-%s" % k)
        st = ent.get("status")
        if st not in ("PASS", "FAIL"):
            raise Bad("grades: status must be PASS or FAIL")
        ec = next((ent[x] for x in EXIT_KEYS if x in ent), None)
        if not isint(ec):
            raise Bad("grades: exit code must be integer")
        if (st == "PASS") != (ec == 0):
            raise Bad("grades: status inconsistent with exit code")
        out[k] = {"status": st, "exit_code": ec}
    for p in PAIRS:
        for a in ARMS:
            if (p, a) not in out:
                raise Bad("grades: missing %s-%s" % (p, a))
    return out


def add(a, b):
    return {k: a[k] + b[k] for k in a}


def delta(c, b):
    return {k: c[k] - b[k] for k in c}


def side(r):
    return {"tokens": dict(r["tokens"]), "cost_usd": r["cost_usd"]}


def flat(r):
    d = dict(r["tokens"])
    d["cost_usd"] = r["cost_usd"]
    return d


def main():
    if len(sys.argv) != 2 or not os.path.isdir(sys.argv[1]):
        print(json.dumps({"ok": False, "error": "usage: summarize.py RESULTS_DIR"}))
        return 2
    d = sys.argv[1]
    try:
        grades = parse_grades(load(os.path.join(d, "flask-grades.json")))
        runs = {}
        for p in PAIRS:
            for a in ARMS:
                n = "%s-%s.json" % (p, a)
                runs[(p, a)] = parse_log(n, a, load(os.path.join(d, n)))
    except Bad as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        return 1

    zero = {"input": 0, "output": 0, "total": 0, "cost_usd": 0.0}
    pairs = {}
    allb, allc = dict(zero), dict(zero)
    bpb, bpc, bpn = dict(zero), dict(zero), 0
    for p in PAIRS:
        b, c = runs[(p, "baseline")], runs[(p, "candidate")]
        gb, gc = grades[(p, "baseline")], grades[(p, "candidate")]
        fb, fc = flat(b), flat(c)
        both = gb["status"] == "PASS" and gc["status"] == "PASS"
        pairs[p] = {
            "baseline": dict(side(b), passed=gb["status"] == "PASS", grade=gb,
                             run_status=b["run_status"], api_calls=b["api_calls"], calls=b["calls"]),
            "candidate": dict(side(c), passed=gc["status"] == "PASS", grade=gc,
                              run_status=c["run_status"], api_calls=c["api_calls"], calls=c["calls"]),
            "delta_candidate_minus_baseline": delta(fc, fb),
            "both_pass": both,
        }
        allb, allc = add(allb, fb), add(allc, fc)
        if both:
            bpb, bpc, bpn = add(bpb, fb), add(bpc, fc), bpn + 1
    npb = sum(pairs[p]["baseline"]["passed"] for p in PAIRS)
    npc = sum(pairs[p]["candidate"]["passed"] for p in PAIRS)
    out = {
        "ok": True,
        "model": MODEL,
        "pairs": pairs,
        "totals_all_pairs": {"baseline": allb, "candidate": allc,
                             "delta_candidate_minus_baseline": delta(allc, allb),
                             "baseline_passed": npb, "candidate_passed": npc},
        "totals_both_pass_only": {"pair_count": bpn, "baseline": bpb, "candidate": bpc,
                                  "delta_candidate_minus_baseline": delta(bpc, bpb)},
        "noop_control": {
            "source": "caller-provided from run; not recomputed or validated here",
            "errors": 22,
            "cause": "missing methods",
            "is_oracle": False,
            "note": "Control only shows the no-op patch fails with 22 errors from missing "
                    "methods; it is not a correctness oracle.",
        },
    }
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
