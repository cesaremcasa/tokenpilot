import csv, json, math, os, re, sys

if not __debug__:
    raise SystemExit("audit.py relies on assert statements for its data checks; do not run with -O or PYTHONOPTIMIZE. Rerun without optimization.")

from datetime import datetime

ROOT, OUT = "runs20", "export20"
MODELS = {"sonnet": "anthropic/claude-sonnet-5.5", "haiku": "anthropic/claude-haiku-5.5"}
ARMS = ["nop", "oracle", "sonnet-baseline", "sonnet-candidate", "haiku-baseline", "haiku-candidate"]
TASKS = ["t%02d" % i for i in range(1, 21)]
MAX_CHARS = 100000
REWARDS = {"0": 0, "1": 1, "0.0": 0, "1.0": 1}
TRIAL_COLS = ["task", "job_id", "arm", "complete", "reason", "reward", "exception_type", "duration_s",
              "calls", "activated_calls", "input_tokens", "output_tokens", "total_tokens",
              "cached_tokens", "cost", "provider"]
CALL_COLS = ["task", "job_id", "arm", "turn", "strategy", "observed_chars", "status", "duration_s",
             "model", "provider", "prompt_tokens", "completion_tokens", "total_tokens",
             "cached_tokens", "reasoning_tokens", "cost"]

from adaptive import decide  # study20/ is sys.path[0] when run as python study20/audit.py


def isint(v):
    return isinstance(v, int) and not isinstance(v, bool)


def isnum(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def ts(s):
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None


def analyze(job, tdir, base, arm, model, seen):
    """Return (trial, calls) for one trial dir. Incomplete trials carry a reason."""
    t = dict.fromkeys(TRIAL_COLS, "")
    t.update(job_id=job, arm=arm, complete=False)
    rows = []

    def fail(r):
        t["reason"] = t["reason"] or r

    td = os.path.join(ROOT, job, tdir)
    try:
        with open(os.path.join(td, "result.json")) as f:
            r = json.load(f)
        assert isinstance(r, dict)
    except (OSError, ValueError, AssertionError):
        fail("bad_result_json")
        return t, rows
    tn = r.get("task_name")
    if tn is not None and os.path.basename(str(tn).rstrip("/")) != base:
        fail("task_mismatch")
    ei = r.get("exception_info")
    if ei is not None:
        t["exception_type"] = str(ei.get("exception_type") or "unknown") if isinstance(ei, dict) else "unknown"
        fail("exception")
    a, b = ts(r.get("started_at")), ts(r.get("finished_at"))
    if a and b and b >= a:
        t["duration_s"] = round((b - a).total_seconds(), 3)
    else:
        fail("bad_timestamps")
    try:
        with open(os.path.join(td, "verifier", "reward.txt")) as f:
            rw = f.read().strip()
        if rw in REWARDS:
            t["reward"] = REWARDS[rw]
        else:
            fail("bad_reward")
    except OSError:
        fail("no_reward")
    if arm in ("nop", "oracle"):
        t["complete"] = not t["reason"]
        return t, rows
    raw = []
    try:
        with open(os.path.join(td, "agent", "calls.jsonl")) as f:
            raw = [json.loads(l) for l in f if l.strip()]
    except OSError:
        fail("no_calls")
    except ValueError:
        fail("bad_calls_jsonl")
    if not raw:
        fail("empty_calls")
    is_cand = arm.endswith("candidate")
    s = dict(i=0, o=0, t=0, c=0, cost=0.0)
    cached_all, provs, act, http_bad = True, set(), 0, False
    for idx, c in enumerate(raw):
        where = "%s/%s call %d" % (job, tdir, idx)
        assert isinstance(c, dict), where
        oc, st, strat = c.get("observed_chars"), c.get("status"), c.get("strategy")
        assert c.get("turn") == idx and isint(c.get("turn")), where + ": turn"
        assert isint(oc) and 0 <= oc <= MAX_CHARS, where + ": observed_chars"
        assert isnum(c.get("duration_s")) and c["duration_s"] >= 0, where + ": duration_s"
        assert isint(st), where + ": status"
        assert isinstance(strat, str) and strat, where + ": strategy"
        assert c.get("arm") in (arm, arm.split("-")[-1]), where + ": arm"
        if is_cand:
            assert decide(model, idx, ["x" * oc])[0] == strat, where + ": strategy mismatch"
        else:
            assert strat == "baseline", where + ": baseline strategy"
        act += strat != "baseline"
        cid = c.get("id")
        row = dict.fromkeys(CALL_COLS, "")
        row.update(job_id=job, arm=arm, turn=idx, strategy=strat, observed_chars=oc, status=st,
                   duration_s=c["duration_s"])
        if not 200 <= st < 300:  # HTTP error: id/metrics may be absent; keep blanks
            http_bad = True
            row["id"] = cid if isinstance(cid, str) else ""
            rows.append(row)
            continue
        p, o, tt, co = (c.get(k) for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"))
        ca, rs, prov = c.get("cached_tokens"), c.get("reasoning_tokens"), c.get("provider")
        assert isinstance(cid, str) and cid, where + ": id"
        assert cid not in seen, where + ": duplicate id"
        seen.add(cid)
        assert all(isint(x) and x >= 0 for x in (p, o, tt)) and isnum(co) and co >= 0, where + ": usage"
        assert tt == p + o, where + ": total_tokens"
        assert isinstance(prov, str) and prov and c.get("model") == model, where + ": provider/model"
        assert ca is None or (isint(ca) and 0 <= ca <= p), where + ": cached_tokens"
        assert rs is None or (isint(rs) and 0 <= rs <= o), where + ": reasoning_tokens"
        provs.add(prov)
        s["i"] += p; s["o"] += o; s["t"] += tt; s["cost"] += co
        if ca is None:
            cached_all = False
        else:
            s["c"] += ca
        row.update(id=cid, model=model, provider=prov, prompt_tokens=p, completion_tokens=o, total_tokens=tt,
                   cached_tokens="" if ca is None else ca, reasoning_tokens="" if rs is None else rs, cost=co)
        rows.append(row)
    if http_bad:
        fail("http_error")
    t["calls"] = len(rows)
    if raw and not http_bad:
        t.update(activated_calls=act, input_tokens=s["i"], output_tokens=s["o"], total_tokens=s["t"],
                 cached_tokens=s["c"] if cached_all else "", cost=round(s["cost"], 10),
                 provider="|".join(sorted(provs)))
    t["complete"] = not t["reason"]
    return t, rows


def jobs_for(name):
    if not os.path.isdir(ROOT):
        return []
    found = []
    for d in os.listdir(ROOT):
        m = re.fullmatch(re.escape(name) + r"(?:-r(\d+))?", d)
        if m and os.path.isdir(os.path.join(ROOT, d)):
            found.append((int(m.group(1) or 0), d))
    return [d for _, d in sorted(found)]


def write(name, cols, rows):
    with open(os.path.join(OUT, name), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore", lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def main():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "tasks.txt")) as f:
        paths = [l.strip() for l in f if l.strip()]
    assert len(paths) == len(TASKS), "tasks.txt line count"
    bases = {tid: os.path.basename(p.rstrip("/")) for tid, p in zip(TASKS, paths)}
    os.makedirs(OUT, exist_ok=True)
    all_trials, all_calls, chosen, seen = [], [], {}, set()
    for tid in TASKS:
        for arm in ARMS:
            model = MODELS.get(arm.split("-")[0])
            for job in jobs_for("%s-%s" % (tid, arm)):
                jd = os.path.join(ROOT, job)
                for tdir in sorted(os.listdir(jd)):
                    if not os.path.exists(os.path.join(jd, tdir, "result.json")):
                        continue  # unfinished job/trial: skipped
                    t, c = analyze(job, tdir, bases[tid], arm, model, seen)
                    t["task"] = tid
                    all_trials.append(t)
                    all_calls.extend(dict(x, task=tid) for x in c)
                    if t["complete"] and (tid, arm) not in chosen:
                        chosen[(tid, arm)] = t  # earliest complete; reward never used
    pairs = []
    g = lambda x, f: x[f] if x else ""
    for tid in TASKS:
        nop, orc = chosen.get((tid, "nop")), chosen.get((tid, "oracle"))
        for m in MODELS:
            b, k = chosen.get((tid, m + "-baseline")), chosen.get((tid, m + "-candidate"))
            reason = ""
            if not nop or not orc:
                reason = "missing_control"
            elif nop["reward"] != 0 or orc["reward"] != 1:
                reason = "invalid_controls"
            elif not b or not k:
                reason = "missing_arm:" + ";".join(n for n, x in (("baseline", b), ("candidate", k)) if not x)
            elif not b["provider"] or b["provider"] != k["provider"] or "|" in b["provider"]:
                reason = "provider_mismatch"
            cls = red = ""
            if not reason:
                cls = {(1, 1): "both_pass", (1, 0): "regression", (0, 1): "gain",
                       (0, 0): "both_fail"}[(b["reward"], k["reward"])]
                if cls == "both_pass" and b["total_tokens"]:
                    red = round(100.0 * (b["total_tokens"] - k["total_tokens"]) / b["total_tokens"], 4)
            pairs.append({
                "task": tid, "model": MODELS[m], "valid": "no" if reason else "yes",
                "invalid_reason": reason, "classification": cls,
                "nop_job": g(nop, "job_id"), "oracle_job": g(orc, "job_id"),
                "baseline_job": g(b, "job_id"), "candidate_job": g(k, "job_id"),
                "provider": "" if reason else b["provider"],
                "baseline_reward": g(b, "reward"), "candidate_reward": g(k, "reward"),
                "activated_calls": g(k, "activated_calls"), "candidate_calls": g(k, "calls"),
                "baseline_input_tokens": g(b, "input_tokens"), "candidate_input_tokens": g(k, "input_tokens"),
                "baseline_total_tokens": g(b, "total_tokens"), "candidate_total_tokens": g(k, "total_tokens"),
                "baseline_cost": g(b, "cost"), "candidate_cost": g(k, "cost"),
                "token_reduction_pct": red})
    write("calls.csv", CALL_COLS, all_calls)
    write("trials.csv", TRIAL_COLS, all_trials)
    write("pairs.csv", list(pairs[0]), pairs)
    print("trials=%d complete=%d calls=%d pairs=%d valid=%d" % (
        len(all_trials), sum(t["complete"] for t in all_trials), len(all_calls), len(pairs),
        sum(p["valid"] == "yes" for p in pairs)))


if __name__ == "__main__":
    main()
