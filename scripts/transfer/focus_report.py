import json, math, os, re, sys
from pathlib import Path

CK = "task_checksum"
TASKS = ("t1", "t2", "t3", "t4")
POLICY = "focused-inspection-v1"
MODELS = {"haiku": ("anthropic/claude-haiku-5.5", "anthropic"),
          "gemini": ("google/gemini-4-neon", "google")}
ARMS = ("baseline", "candidate")
NAME = re.compile(r"^instance_[A-Za-z0-9_.-]+$")
FORBIDDEN = ("compacted_observations", "chars_removed", "compacted", "saved_chars")
SECRET_RE = re.compile(r"sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+|OPENROUTER_API_KEY", re.I)


def ni(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def fin(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and v >= 0


def bad(m):
    raise ValueError(m)


def parse_calls(p, arm, model, prov, seen, calls, acc):
    tooled = set()
    active = arm == "candidate"
    for line in p.read_text().splitlines():
        if not line.strip():
            continue
        try:
            r = json.loads(line)
        except Exception:
            bad("malformed json line")
        if not isinstance(r, dict):
            bad("bad record")
        if fin(r.get("cost")):
            acc[0] += float(r["cost"])
        if r.get("arm") != arm:
            bad("bad arm")
        if r.get("policy") != POLICY:
            bad("bad policy")
        if r.get("guidance_active") is not active:
            bad("guidance_active mismatch")
        if any(k in r for k in FORBIDDEN):
            bad("compaction fields present")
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
            bad("non-200 or error call")
        rid = r.get("id")
        if not (isinstance(rid, str) and rid) or rid in seen:
            bad("missing or duplicate request id")
        seen.add(rid)
        pv = r.get("provider")
        if r.get("model") != model or not isinstance(pv, str) or pv.lower() != prov:
            bad("model/provider mismatch")
        pt, ct, tt, co = (r.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"))
        if not (ni(pt) and ni(ct) and ni(tt) and pt + ct == tt and tt > 0 and fin(co)):
            bad("bad metrics")
        cached, reas = r.get("cached_tokens"), r.get("reasoning_tokens")
        if cached is not None and not (ni(cached) and cached <= pt):
            bad("bad cached tokens")
        if reas is not None and not (ni(reas) and reas <= ct):
            bad("bad reasoning tokens")
        du = r.get("duration_s")
        if not fin(du):
            bad("bad duration")
        calls.append({"turn": t, "input_tokens": pt, "output_tokens": ct,
                      "cache_tokens": cached, "reasoning_tokens": reas,
                      "total_tokens": tt, "cost_usd": float(co),
                      "provider": pv, "duration_s": du, "restores": 0})


def summarize(calls):
    caches = [c["cache_tokens"] for c in calls]
    return {"calls": len(calls),
            "input_tokens": sum(c["input_tokens"] for c in calls),
            "output_tokens": sum(c["output_tokens"] for c in calls),
            "cache_tokens": sum(caches) if all(x is not None for x in caches) else None,
            "total_tokens": sum(c["total_tokens"] for c in calls),
            "cost_usd": math.fsum(c["cost_usd"] for c in calls),
            "duration_s": math.fsum(c["duration_s"] for c in calls),
            "restore_calls": sum(c["restores"] for c in calls)}


def load(jd, agent, arm=None, model=None, prov=None, seen=None):
    t = {"ok": False, "reasons": [], "reward": None, "summary": None,
         "calls": [], "checksum": None, "incurred": 0.0}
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
        acc = [0.0]
        if not cp.is_file():
            rs.append("missing_calls")
        else:
            try:
                parse_calls(cp, arm, model, prov, seen, t["calls"], acc)
                if not t["calls"]:
                    rs.append("no_calls")
            except ValueError as e:
                rs.append("invalid_calls: " + str(e))
            except Exception:
                rs.append("invalid_calls: parse_error")
        t["incurred"] = acc[0]
        if t["calls"] and not any(x.startswith("invalid_calls") for x in rs):
            t["summary"] = summarize(t["calls"])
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


def pct(c, b):
    return None if not b else (c - b) / b * 100.0


def main():
    jobs_dir = Path.cwd() / "work" / "benchmarks" / "focusstudy" / "jobs"
    seen = set()
    ctl, trials = {}, {}
    for t in TASKS:
        n, o = load(jobs_dir / f"{t}-nop", False), load(jobs_dir / f"{t}-oracle", False)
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
                x = load(jobs_dir / f"{t}-{m}-{arm}", True, arm, model, prov, seen)
                if x["ok"] and (n["checksum"] is None or x["checksum"] != n["checksum"]):
                    x["ok"] = False
                    x["reasons"].append("checksum_mismatch")
                trials[(t, m, arm)] = x

    out = {"note": "Descriptive only; one trial per job. Deltas are signed candidate_minus_baseline "
                   "(negative = candidate lower). Percents only for complete pairs.",
           "policy": POLICY, "controls": ctl, "jobs": {}, "pairs": {}, "exclusions": [],
           "totals": {}, "incurred_cost_usd": {}}
    incomplete = any(c["status"] != "pass" for c in ctl.values())
    for (t, m, arm), x in trials.items():
        incomplete |= not x["ok"]
        out["jobs"][f"{t}-{m}-{arm}"] = {
            "complete": x["ok"],
            "reward": x["reward"] if x["ok"] else None,
            "summary": x["summary"] if x["ok"] else None,
            "calls": x["calls"] if x["ok"] else [],
            "valid_calls_parsed": len(x["calls"]),
            "known_incurred_cost_usd": x["incurred"],
            "reasons": list(x["reasons"])}
    keys = ("calls", "input_tokens", "output_tokens", "total_tokens", "cost_usd", "restore_calls")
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
            p["known_incurred_cost_usd"] = {"baseline": b["incurred"], "candidate": c["incurred"]}
            if rs:
                p["reasons"] = rs
                out["exclusions"].append({"pair": f"{t}-{m}", "reasons": rs})
            else:
                br, cr = b["reward"], c["reward"]
                bs, cs = b["summary"], c["summary"]
                p.update(included=True,
                         baseline_reward="pass" if br else "fail",
                         candidate_reward="pass" if cr else "fail",
                         outcome="both_pass" if br and cr else "both_fail" if not br and not cr
                         else "candidate_only_pass" if cr else "baseline_only_pass",
                         baseline_totals=bs, candidate_totals=cs,
                         delta_candidate_minus_baseline={k: cs[k] - bs[k] for k in keys},
                         percent_delta_candidate_minus_baseline={
                             k: pct(cs[k], bs[k])
                             for k in ("input_tokens", "output_tokens", "total_tokens", "cost_usd")})
            out["pairs"][f"{t}-{m}"] = p

    def agg(pairs_, m, arm):
        its = []
        for k, p in pairs_:
            if k.split("-")[1] == m:
                its.append(p[arm + "_totals"])
        o = {"pairs": len(its)}
        for k in ("calls", "input_tokens", "output_tokens", "total_tokens", "restore_calls"):
            o[k] = sum(i[k] for i in its)
        o["cost_usd"] = math.fsum(i["cost_usd"] for i in its)
        return o

    inc = [(k, p) for k, p in out["pairs"].items() if p["included"]]
    bp = [(k, p) for k, p in inc if p["outcome"] == "both_pass"]
    for m in MODELS:
        for label, ps in (("all_included", inc), ("both_pass_only", bp)):
            e = {a: agg(ps, m, a) for a in ARMS}
            e["delta_candidate_minus_baseline"] = {
                k: e["candidate"][k] - e["baseline"][k]
                for k in ("total_tokens", "cost_usd")}
            e["percent_delta_candidate_minus_baseline"] = {
                k: pct(e["candidate"][k], e["baseline"][k]) for k in ("total_tokens", "cost_usd")}
            out["totals"][f"{m}-{label}"] = e
        for arm in ARMS:
            out["incurred_cost_usd"][f"{m}-{arm}"] = math.fsum(
                x["incurred"] for (t, mm, a), x in trials.items() if mm == m and a == arm)
    out["incurred_cost_usd"]["all"] = math.fsum(
        v for k, v in out["incurred_cost_usd"].items() if k != "all")
    out["complete"] = not incomplete

    s = json.dumps(out, sort_keys=True, allow_nan=False)
    key = os.environ.get("OPENROUTER_API_KEY")
    if SECRET_RE.search(s) or (key and key in s):
        print("error: possible secret in output", file=sys.stderr)
        sys.exit(1)
    sys.stdout.write(s + "\n")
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
