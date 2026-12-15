import json, math, re, sys
from pathlib import Path

# Layout (cwd): work/benchmarks/retention/jobs/<job>/instance_*/... and work/benchmarks/transfer/jobs/<job>/instance_*/...
# Checksum is read from result.json key "task_checksum" (adjust CK if your schema differs).
CK = "task_checksum"
TASKS = ("t1", "t2")
MODELS = {"haiku": ("anthropic/claude-haiku-5.5", "anthropic"),
          "gemini": ("google/gemini-4-neon", "google")}
ARMS = ("baseline", "candidate")
NAME = re.compile(r"^instance_[A-Za-z0-9_.-]+$")


def ni(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def fin(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0


def bad(m):
    raise ValueError(m)


def parse_calls(p, arm, model, prov, seen):
    calls, tooled = [], set()
    prev_n = prev_c = 0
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
            if not ni(r.get("restores")):
                bad("bad tools counters")
            calls[-1]["restores"] = r["restores"]
            tooled.add(t)
            continue
        if not ni(t) or t != len(calls):
            bad("turn sequence")
        if r.get("status") != 200 or "error" in r:
            bad("non-200 call")
        rid = r.get("id")
        if not (isinstance(rid, str) and rid) or rid in seen:
            bad("missing or duplicate id")
        seen.add(rid)
        if r.get("model") != model or not isinstance(r.get("provider"), str) or r["provider"].lower() != prov:
            bad("model/provider mismatch")
        pt, ct, tt, co = (r.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"))
        if not (ni(pt) and ni(ct) and ni(tt) and pt + ct == tt and tt > 0 and fin(co)):
            bad("bad metrics")
        cn, cc = r.get("compacted_observations"), r.get("chars_removed")
        if not (ni(cn) and ni(cc)):
            bad("bad compaction counters")
        if cn < prev_n or cc < prev_c:
            bad("compaction counters decreased")
        if (cn == 0) != (cc == 0):
            bad("inconsistent compaction counters")
        if arm == "baseline" and (cn or cc):
            bad("baseline compacted")
        prev_n, prev_c = cn, cc
        calls.append({"turn": t, "prompt_tokens": pt, "completion_tokens": ct,
                      "total_tokens": tt, "cost": co, "compacted": cn,
                      "saved": cc, "restores": 0})
    return calls


def summarize(calls):
    return {"calls": len(calls),
            "prompt_tokens": sum(c["prompt_tokens"] for c in calls),
            "completion_tokens": sum(c["completion_tokens"] for c in calls),
            "total_tokens": sum(c["total_tokens"] for c in calls),
            "cost_usd": math.fsum(c["cost"] for c in calls),
            "compaction_effective": any(c["compacted"] > 0 for c in calls),
            "max_compacted_observations": max(c["compacted"] for c in calls),
            "cumulative_saved_chars": max(c["saved"] for c in calls),
            "restore_calls": sum(c["restores"] for c in calls)}


def load(jd, agent, arm=None, model=None, prov=None, seen=None):
    t = {"ok": False, "reasons": [], "reward": None, "counters": None, "checksum": None}
    rs = t["reasons"]
    if not jd.is_dir():
        rs.append("missing_job_dir")
        return t
    dirs = [d for d in jd.glob("instance_*") if d.is_dir()]
    if len(dirs) != 1 or not NAME.match(dirs[0].name):
        rs.append("expected_one_trial")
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
                    t["counters"] = summarize(calls)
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
            if isinstance(rw, bool) or not isinstance(rw, (int, float)) or rw not in (0, 1):
                rs.append("bad_reward")
            else:
                t["reward"] = int(rw)
            ck = r.get(CK)
            if not isinstance(ck, str) or not ck:
                rs.append("missing_checksum")
            else:
                t["checksum"] = ck
        except Exception:
            rs.append("bad_result")
    t["ok"] = not rs
    return t


def main():
    base = Path.cwd() / "work" / "benchmarks"
    lj, tj = base / "retention" / "jobs", base / "transfer" / "jobs"
    seen = set()
    ctl, trials = {}, {}
    for t in TASKS:
        n, o = load(tj / f"{t}-nop", False), load(tj / f"{t}-oracle", False)
        st = "pass"
        if not (n["ok"] and o["ok"]):
            st = "incomplete"
        elif n["checksum"] != o["checksum"]:
            st = "checksum_mismatch"
        elif not (n["reward"] == 0 and o["reward"] == 1):
            st = "fail"
        ctl[t] = {"status": st, "nop_reward": n["reward"], "oracle_reward": o["reward"],
                  "reasons": n["reasons"] + o["reasons"]}
        for m, (model, prov) in MODELS.items():
            for arm in ARMS:
                x = load(lj / f"{t}-{m}-{arm}", True, arm, model, prov, seen)
                if x["ok"] and (n["checksum"] is None or x["checksum"] != n["checksum"]):
                    x["ok"] = False
                    x["reasons"].append("checksum_mismatch")
                trials[(t, m, arm)] = x

    out = {"note": "Descriptive counts only; one trial per job.", "controls": ctl, "jobs": {},
           "pairs": {}, "totals": {}}
    incomplete = any(c["status"] != "pass" for c in ctl.values())
    for (t, m, arm), x in trials.items():
        incomplete |= not x["ok"]
        out["jobs"][f"{t}-{m}-{arm}"] = {
            "complete": x["ok"], "reward": x["reward"] if x["ok"] else None,
            "counters": x["counters"] if x["ok"] else None,
            "reasons": list(x["reasons"])}
    for t in TASKS:
        for m in MODELS:
            b, c = trials[(t, m, "baseline")], trials[(t, m, "candidate")]
            p = {"included": False}
            rs = []
            if ctl[t]["status"] != "pass":
                rs.append("controls_" + ctl[t]["status"])
            if not b["ok"]:
                rs.append("baseline_incomplete")
            if not c["ok"]:
                rs.append("candidate_incomplete")
            if rs:
                p["reasons"] = rs
            else:
                br, cr = b["reward"], c["reward"]
                bc, cc = b["counters"], c["counters"]
                p.update(included=True, baseline_reward=br, candidate_reward=cr,
                         outcome="both_pass" if br and cr else "both_fail" if not br and not cr
                         else "candidate_only" if cr else "baseline_only",
                         compaction_effective=cc["compaction_effective"],
                         max_compacted_observations=cc["max_compacted_observations"],
                         cumulative_saved_chars=cc["cumulative_saved_chars"],
                         restore_calls=cc["restore_calls"],
                         delta_candidate_minus_baseline={
                             k: cc[k] - bc[k]
                             for k in ("calls", "prompt_tokens", "completion_tokens",
                                       "total_tokens", "cost_usd", "restore_calls")})
            out["pairs"][f"{t}-{m}"] = p
    keys = ["calls", "prompt_tokens", "completion_tokens", "total_tokens",
            "cumulative_saved_chars", "restore_calls"]
    for m in MODELS:
        for arm in ARMS:
            its = [x["counters"] for (t, mm, a), x in trials.items()
                   if mm == m and a == arm and x["ok"]]
            o = {"trials": len(its)}
            o.update({k: sum(i[k] for i in its) for k in keys})
            o["cost_usd"] = math.fsum(i["cost_usd"] for i in its)
            o["compaction_effective_trials"] = sum(1 for i in its if i["compaction_effective"])
            o["max_compacted_observations"] = max((i["max_compacted_observations"] for i in its), default=0)
            out["totals"][f"{m}-{arm}"] = o
    out["complete"] = not incomplete
    sys.stdout.write(json.dumps(out, sort_keys=True, allow_nan=False) + "\n")
    if incomplete:
        sys.exit(2)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(f"error: {type(e).__name__}", file=sys.stderr)
        sys.exit(1)
