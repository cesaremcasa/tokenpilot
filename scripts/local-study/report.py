#!/usr/bin/env python3
"""Aggregate evidence from real agent runs in a local results directory.

Usage: aggregate.py LOCAL_RESULTS_DIR   (report is printed to stdout as JSON)

Expected inputs in the directory:
  {click,requests}-{1,2}-{baseline,candidate}.json  agent logs
  grades-clean.json                                      independent grades
Flask is excluded for now.
No filesystem paths or source file names/ids are emitted.
"""
import hashlib
import json
import math
import os
import re
import sys

MODEL = "anthropic/claude-haiku-5.5"
TASKS = ("click", "requests")
ROUNDS = (1, 2)
ARMS = ("baseline", "candidate")
GRADE_STATUSES = ("PASS", "FAIL")
EXPECTED_RUNS = 8
EXPECTED_PAIRS = 4

# Known no-op control counts (independently verified, per task statement).
# These are supplied facts, not derived from logs; no oracle data is present.
CONTROLS = {
    "click": {"failed": 18},
    "requests": {"failed": 5, "passed": 9},
}
CONTROL_SOURCE = ("independently run no-op control counts in this experiment "
                  "(not computed by this module)")

LOG_RE = re.compile(r"^(click|requests)-(\d+)-(baseline|candidate)\.json$")


def is_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def is_num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def sha(obj):
    s = json.dumps(obj, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(s.encode()).hexdigest()


def find_logs(d):
    found = {}
    for name in sorted(os.listdir(d)):
        m = LOG_RE.match(name)
        if not m:
            continue
        key = (m.group(1), int(m.group(2)), m.group(3))
        if key in found:
            raise ValueError("duplicate log for a run key")
        found[key] = os.path.join(d, name)
    return found


def validate_log(path, arm):
    """Return (summary, errors)."""
    errs = []
    try:
        doc = load_json(path)
    except Exception:
        return None, ["unreadable_or_invalid_json"]
    if not isinstance(doc, dict):
        return None, ["log_not_object"]
    if doc.get("arm") != arm:
        errs.append("arm_mismatch")
    if doc.get("model") != MODEL:
        errs.append("model_mismatch")
    if doc.get("provider_only") != "anthropic":
        errs.append("provider_only_mismatch")
    events = doc.get("events")
    if not isinstance(events, list):
        return None, errs + ["events_missing"]

    api = [e for e in events if isinstance(e, dict) and e.get("type") == "api"]
    if not api:
        errs.append("no_api_events")
    inp = out = tot = 0
    cache = 0
    cache_all = True
    cost = 0.0
    usage_events = []
    for i, e in enumerate(api):
        if e.get("ok") is not True or e.get("http") != 200:
            errs.append("api_event_not_200_ok")
            continue
        u = e.get("usage")
        if not isinstance(u, dict):
            errs.append("usage_missing")
            continue
        i_, o_, t_, c_ = u.get("input"), u.get("output"), u.get("total"), u.get("cost")
        if not all(is_int(v) and v >= 0 for v in (i_, o_, t_)) or t_ != i_ + o_:
            errs.append("usage_tokens_invalid")
            continue
        if not is_num(c_) or c_ < 0:
            errs.append("cost_invalid")
            continue
        if u.get("model") != MODEL or e.get("model") != MODEL:
            errs.append("event_model_mismatch")
        pv = u.get("provider")
        pv2 = e.get("provider")
        if not isinstance(pv, str) or pv.lower() != "anthropic" or \
           not isinstance(pv2, str) or pv2.lower() != "anthropic":
            errs.append("event_provider_mismatch")
        cr = u.get("cache_read")
        if is_int(cr) and cr >= 0:
            cache += cr
        else:
            cache_all = False
        inp += i_
        out += o_
        tot += t_
        cost += float(c_)
        usage_events.append({"input": i_, "output": o_, "total": t_,
                             "cost": float(c_),
                             "cache_read": cr if is_int(cr) and cr >= 0 else None})
    for e in events:
        if isinstance(e, dict) and e.get("type") == "shell" and e.get("timeout"):
            errs.append("shell_timeout")
    # header totals consistency
    if is_int(doc.get("tokens_total")) and doc["tokens_total"] != tot:
        errs.append("tokens_total_mismatch")
    if is_num(doc.get("cost_total")) and abs(doc["cost_total"] - cost) > 1e-9:
        errs.append("cost_total_mismatch")

    summary = {
        "input_tokens": inp, "output_tokens": out, "total_tokens": tot,
        "cache_read_tokens": cache if (cache_all and usage_events) else None,
        "cost": cost,
        "api_event_count": len(api),
        "usage_events": usage_events,
        "usage_events_sha256": sha(usage_events),
        "log_status": doc.get("status"),
    }
    return summary, sorted(set(errs))


def validate_grade(g, task, rnd, arm):
    errs = []
    if g is None:
        return None, ["grade_missing"]
    if g.get("status") not in GRADE_STATUSES:
        errs.append("grade_status_invalid")
    if not is_int(g.get("exit_code")):
        errs.append("exit_code_missing")
    if not (g.get("profile_found") is True):
        errs.append("sandbox_profile_not_found")
    if not (g.get("workdir_found") is True):
        errs.append("sandbox_workdir_not_found")
    return g.get("status") if not errs else None, errs


def pct(base, cand):
    if base is None or cand is None or base == 0:
        return None
    return (cand - base) / base * 100.0


def metrics(base, cand):
    out = {}
    for k in ("total_tokens", "input_tokens", "output_tokens",
              "cache_read_tokens", "cost"):
        b, c = base.get(k), cand.get(k)
        out[k] = {"baseline": b, "candidate": c, "pct_change": pct(b, c)}
    return out


def aggregate(pairs):
    if not pairs:
        return None
    agg = {"pairs": len(pairs)}
    for k in ("total_tokens", "input_tokens", "output_tokens", "cost"):
        b = sum(p["baseline"][k] for p in pairs)
        c = sum(p["candidate"][k] for p in pairs)
        agg[k] = {"baseline": b, "candidate": c, "pct_change": pct(b, c)}
    cb = [p["baseline"]["cache_read_tokens"] for p in pairs]
    cc = [p["candidate"]["cache_read_tokens"] for p in pairs]
    if all(v is not None for v in cb + cc):
        agg["cache_read_tokens"] = {"baseline": sum(cb), "candidate": sum(cc),
                                    "pct_change": pct(sum(cb), sum(cc))}
    else:
        agg["cache_read_tokens"] = "omitted: not present in all runs"
    return agg


def main():
    if len(sys.argv) != 2 or not os.path.isdir(sys.argv[1]):
        sys.exit("usage: aggregate.py LOCAL_RESULTS_DIR")
    d = sys.argv[1]
    failures = []

    try:
        logs = find_logs(d)
    except ValueError as e:
        sys.exit("FAIL: " + str(e))

    grades = {}
    gpath = os.path.join(d, "grades-clean.json")
    try:
        gdoc = load_json(gpath)
        for r in gdoc["results"]:
            k = (r.get("task"), r.get("round"), r.get("arm"))
            if k in grades:
                failures.append("duplicate grade entry")
            grades[k] = r
    except Exception:
        failures.append("grades-clean.json missing or invalid")

    runs = {}
    run_report = []
    for t in TASKS:
        for rnd in ROUNDS:
            for arm in ARMS:
                key = (t, rnd, arm)
                label = "%s round %d %s" % (t, rnd, arm)
                errs = []
                summ = None
                if key not in logs:
                    errs.append("log_missing")
                else:
                    summ, e = validate_log(logs[key], arm)
                    errs += e
                gstatus, ge = validate_grade(grades.get(key), t, rnd, arm)
                errs += ge
                g = grades.get(key) or {}
                ok = not errs and summ is not None
                if ok:
                    runs[key] = (summ, gstatus)
                run_report.append({
                    "run": label, "valid": ok, "errors": errs,
                    "grade": g.get("status"), "exit_code": g.get("exit_code"),
                    "grade_output_sha256": g.get("output_sha256"),
                    "agent_log_status": g.get("agent_log_status"),
                    "pytest_passed": g.get("pytest_passed"),
                    "pytest_failed": g.get("pytest_failed"),
                })
                if not ok:
                    failures.append("%s invalid: %s" % (label, ",".join(errs)))

    if len(runs) != EXPECTED_RUNS:
        failures.append("required %d valid runs, have %d" % (EXPECTED_RUNS, len(runs)))

    pair_report = []
    included = []
    for t in TASKS:
        for rnd in ROUNDS:
            b = runs.get((t, rnd, "baseline"))
            c = runs.get((t, rnd, "candidate"))
            label = "%s round %d" % (t, rnd)
            if not b or not c:
                pair_report.append({"pair": label, "included": False,
                                    "omitted_reason": "baseline or candidate run invalid/missing",
                                    "pct_change": None})
                continue
            bs, bg = b
            cs, cg = c
            both_pass = bg == "PASS" and cg == "PASS"
            entry = {
                "pair": label, "included": True,
                "baseline": {k: v for k, v in bs.items() if k != "usage_events"},
                "candidate": {k: v for k, v in cs.items() if k != "usage_events"},
                "baseline_usage_events": bs["usage_events"],
                "candidate_usage_events": cs["usage_events"],
                "independent_grade": {"baseline": bg, "candidate": cg},
                "both_pass": both_pass,
                "pct_change": metrics(bs, cs),
            }
            pair_report.append(entry)
            included.append(entry)
    if len(included) != EXPECTED_PAIRS:
        failures.append("required %d pairs, included %d" % (EXPECTED_PAIRS, len(included)))

    both = [p for p in included if p["both_pass"]]
    report = {
        "status": "FAIL" if failures else "OK",
        "failures": failures,
        "model": MODEL,
        "excluded_tasks": ["flask"],
        "runs": run_report,
        "pairs": pair_report,
        "aggregate_all_included_pairs": aggregate(included) if not failures else
            "omitted: evidence invalid or incomplete",
        "aggregate_both_pass_only": (aggregate(both) if not failures and both else
            "omitted: evidence invalid/incomplete or no both-PASS pairs"),
        "both_pass_pair_count": len(both),
        "no_op_controls": {
            "counts": CONTROLS,
            "source": CONTROL_SOURCE,
            "oracle": "absent: no oracle data available; controls are known counts only",
        },
        "notes": ["Costs are summed only from valid logged usage events; none invented.",
                  "Cache tokens reported only where present in every event."],
    }
    json.dump(report, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
