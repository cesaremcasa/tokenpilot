import json, math, re, sys
from pathlib import Path

TASKS = ("t1", "t2")
MODELS = {"haiku": ("anthropic/claude-haiku-5.5", "anthropic"),
          "gemini": ("google/gemini-4-neon", "google")}
KINDS = ("nop", "oracle", "haiku-baseline", "haiku-candidate", "gemini-baseline", "gemini-candidate")
JOBS = [f"{t}-{k}" for t in TASKS for k in KINDS]
NAME = re.compile(r"^instance_[A-Za-z0-9_.-]+$")


def ni(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def fin(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0


def bad(msg):
    raise ValueError(msg)


def parse_calls(p, arm, model, prov, seen):
    calls, tooled = [], set()
    for line in p.read_text().splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        if not isinstance(r, dict) or r.get("arm") != arm:
            bad("bad record or arm")
        t = r.get("turn")
        if r.get("event") is not None:
            if r["event"] != "tools" or not calls or calls[-1]["turn"] != t or t in tooled:
                bad("bad tools event")
            if not ni(r.get("refs")) or not ni(r.get("restores")):
                bad("bad tools counters")
            calls[-1]["refs"], calls[-1]["restores"] = r["refs"], r["restores"]
            tooled.add(t)
            continue
        if not ni(t) or t != len(calls):
            bad("turn sequence")
        if not ni(r.get("status")) or not fin(r.get("duration_s")) or not ni(r.get("observed_chars")):
            bad("bad call counters")
        c = {"turn": t, "status": r["status"], "duration_s": r["duration_s"],
             "observed_chars": r["observed_chars"], "valid": False,
             "prompt_tokens": None, "completion_tokens": None, "total_tokens": None, "cost": None,
             "cached_tokens": None, "reasoning_tokens": None, "refs": 0, "restores": 0}
        rid = r.get("id")
        if isinstance(rid, str) and rid:
            if rid in seen:
                bad("duplicate request id")
            seen.add(rid)
        if r["status"] == 200 and "error" not in r:
            pt, ct, tt, co = (r.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"))
            if not (isinstance(rid, str) and rid and r.get("model") == model
                    and isinstance(r.get("provider"), str)
                    and r["provider"].lower().replace(" ", "-").startswith(prov)):
                bad("model/provider/id mismatch")
            if not (ni(pt) and ni(ct) and ni(tt) and pt + ct == tt and tt > 0 and fin(co)):
                bad("missing or bad metrics")
            ca, rs = r.get("cached_tokens"), r.get("reasoning_tokens")
            if (ca is not None and (not ni(ca) or ca > pt)) or (rs is not None and (not ni(rs) or rs > ct)):
                bad("bad optional metrics")
            c.update(valid=True, prompt_tokens=pt, completion_tokens=ct, total_tokens=tt, cost=co,
                     cached_tokens=ca, reasoning_tokens=rs)
        calls.append(c)
    return calls


def summarize(calls):
    v = [c for c in calls if c["valid"]]

    def opt(k):
        return sum(c[k] for c in v) if v and all(c[k] is not None for c in v) else None
    return {"calls": len(v), "failed_calls": len(calls) - len(v),
            "prompt_tokens": sum(c["prompt_tokens"] for c in v),
            "completion_tokens": sum(c["completion_tokens"] for c in v),
            "total_tokens": sum(c["total_tokens"] for c in v),
            "cost_usd": math.fsum(c["cost"] for c in v),
            "cached_tokens": opt("cached_tokens"), "reasoning_tokens": opt("reasoning_tokens"),
            "refs_logged": sum(c["refs"] for c in calls),
            "restores_logged": sum(c["restores"] for c in calls),
            # active only when followed by a later API call: exclude the final call
            "refs": sum(c["refs"] for c in calls[:-1]),
            "restores": sum(c["restores"] for c in calls[:-1])}


def load_trial(job, root, agent, arm, model, prov, seen):
    t = {"complete": False, "reasons": [], "reward": None, "counters": None, "calls": []}
    rs = t["reasons"]
    jd = root / job
    if not jd.is_dir():
        rs.append("missing_job_dir")
        return t
    dirs = [d for d in jd.glob("instance_*") if d.is_dir()]
    if len(dirs) != 1 or not NAME.match(dirs[0].name):
        rs.append(f"expected_one_trial_found_{len(dirs)}")
        return t
    d = dirs[0]
    if agent:
        cp = d / "agent" / "calls.jsonl"
        if not cp.is_file():
            rs.append("missing_calls")
        else:
            try:
                calls = parse_calls(cp, arm, model, prov, seen)
                if not calls:
                    rs.append("no_calls")
                else:
                    t["calls"] = calls
                    t["counters"] = summarize(calls)
                    if t["counters"]["failed_calls"]:
                        rs.append("failed_call")
            except Exception as e:
                rs.append("invalid_calls: " + str(e))
    rp = d / "result.json"
    if not rp.is_file():
        rs.append("missing_result")
    else:
        try:
            r = json.loads(rp.read_text())
            if r.get("exception_info") is not None:
                rs.append("exception")
            rw = r["verifier_result"]["rewards"]["reward"]
            if isinstance(rw, bool) or rw not in (0, 1):
                rs.append("bad_reward")
            else:
                t["reward"] = int(rw)
        except Exception:
            rs.append("bad_result")
    t["complete"] = not rs
    return t


def agg(items):
    keys = ["calls", "failed_calls", "prompt_tokens", "completion_tokens", "total_tokens",
            "refs", "restores", "refs_logged", "restores_logged"]
    o = {k: sum(c[k] for c in items) for k in keys}
    o["cost_usd"] = math.fsum(c["cost_usd"] for c in items)
    return o


def main():
    root = Path(sys.argv[1])
    seen, jobs = set(), {}
    for j in JOBS:
        task, kind = j.split("-", 1)
        agent = kind not in ("nop", "oracle")
        model = prov = arm = None
        if agent:
            m, arm = kind.split("-")
            model, prov = MODELS[m]
        jobs[j] = load_trial(j, root, agent, arm, model, prov, seen)

    control = {}
    for t in TASKS:
        n, o = jobs[f"{t}-nop"], jobs[f"{t}-oracle"]
        if not (n["complete"] and o["complete"]):
            control[t] = "unverified_incomplete"
        elif n["reward"] == 0 and o["reward"] == 1:
            control[t] = "pass"
        else:
            control[t] = "fail"

    out = {"note": "Descriptive counts only; no causal claims. One trial per job; tasks matched by t1/t2.",
           "control_status": control, "jobs": {}, "pairs": {}, "exclusions": []}
    for j, t in jobs.items():
        task, kind = j.split("-", 1)
        entry = {"task": task, "kind": kind, "control_status": control[task], "complete": t["complete"],
                 "reward": t["reward"] if t["complete"] else None,
                 "exclusion_reasons": t["reasons"]}
        if kind not in ("nop", "oracle"):
            m, arm = kind.split("-")
            model, prov = MODELS[m]
            entry.update(arm=arm, model=model, provider=prov)
            entry["counters"] = t["counters"] if t["complete"] else None
            entry["calls"] = [
                {**{k: v for k, v in c.items() if k != "valid"}, "valid": c["valid"], "model": model,
                 "provider": prov, "reward": entry["reward"], "control_status": control[task]}
                for c in t["calls"]] if t["complete"] else []
        if not t["complete"]:
            out["exclusions"].append({"job": j, "reasons": t["reasons"]})
        out["jobs"][j] = entry

    for task in TASKS:
        for m in MODELS:
            b, c = jobs[f"{task}-{m}-baseline"], jobs[f"{task}-{m}-candidate"]
            res = {"included": False, "reasons": []}
            if control[task] != "pass":
                res["reasons"].append("controls_" + control[task])
            if not b["complete"]:
                res["reasons"].append("baseline_incomplete")
            if not c["complete"]:
                res["reasons"].append("candidate_incomplete")
            if not res["reasons"]:
                active = c["counters"]["refs"] > 0
                br, cr = b["reward"], c["reward"]
                outcome = ("both_pass" if br and cr else "both_fail" if not br and not cr
                           else "candidate_only" if cr else "baseline_only")
                res.update(included=True, baseline_reward=br, candidate_reward=cr, outcome=outcome,
                           reference_active=active)
                if active:
                    res["delta_candidate_minus_baseline"] = {
                        k: c["counters"][k] - b["counters"][k]
                        for k in ("calls", "prompt_tokens", "completion_tokens", "total_tokens", "cost_usd")}
            out["pairs"][f"{task}-{m}"] = res

    inc = [p for p in out["pairs"].values() if p["included"]]
    summary = {"pairs_total": len(out["pairs"]), "pairs_included": len(inc),
               "pairs_excluded": len(out["pairs"]) - len(inc),
               "outcomes": {k: sum(p["outcome"] == k for p in inc)
                            for k in ("both_pass", "both_fail", "candidate_only", "baseline_only")},
               "active_pairs": sum(p["reference_active"] for p in inc),
               "inactive_pairs": sum(not p["reference_active"] for p in inc)}
    ok = [e for e in out["jobs"].values() if e["complete"] and e.get("counters")]
    summary["model_totals_complete_trials"] = {}
    for m, (model, prov) in MODELS.items():
        for arm in ("baseline", "candidate"):
            items = [e["counters"] for e in ok if e["model"] == model and e["arm"] == arm]
            summary["model_totals_complete_trials"][f"{m}-{arm}"] = {
                "model": model, "provider": prov, "arm": arm, "trials": len(items),
                **(agg(items) if items else {})}
    out["aggregate"] = summary
    sys.stdout.write(json.dumps(out, sort_keys=True, allow_nan=False) + "\n")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"error: {type(e).__name__}: {e}", file=sys.stderr)
        sys.exit(1)
