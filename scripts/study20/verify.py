import csv, sys, os, re, json, math, statistics as st

if not __debug__:
    raise SystemExit("verify.py relies on assert statements for its data checks; do not run with -O or PYTHONOPTIMIZE. Rerun without optimization.")

from collections import defaultdict, Counter
from adaptive import decide

D = sys.argv[1] if len(sys.argv) > 1 else "export20"
def rd(n):
    with open(os.path.join(D, n), newline="") as fh:
        return list(csv.DictReader(fh))
def num(s):
    v = float(s); assert math.isfinite(v); return v
def close(a, b, t=1e-9): return abs(a - b) <= t * max(1, abs(a), abs(b))
def blank(s): return s is None or s.strip() == ""

MODELS = {"sonnet": "anthropic/claude-sonnet-5.5", "haiku": "anthropic/claude-haiku-5.5"}
JOB = re.compile(r"^(t\d+)-(nop|oracle|(?:sonnet|haiku)-(?:baseline|candidate))(?:-r(\d+))?$")
TASKS = [f"t{i:02d}" for i in range(1, 21)]
TOK = ["calls", "activated_calls", "input_tokens", "output_tokens", "total_tokens", "cached_tokens", "cost", "provider"]

trials, calls, pairs = rd("trials.csv"), rd("calls.csv"), rd("pairs.csv")
assert len(trials) >= 120, "need >=120 jobs"
T = {}
for i, r in enumerate(trials):
    m = JOB.match(r["job_id"]); assert m, r["job_id"]
    assert r["job_id"] not in T, "dup job"
    assert m[1] == r["task"] and m[2] == r["arm"], r["job_id"]
    assert r["complete"] in ("True", "False")
    r["_c"] = r["complete"] == "True"; r["_k"] = (int(m[3] or 0), i); r["_task"] = m[1]; r["_arm"] = m[2]
    T[r["job_id"]] = r
for t in TASKS:
    for a in ["nop", "oracle"] + [f"{m}-{k}" for m in MODELS for k in ("baseline", "candidate")]:
        assert f"{t}-{a}" in T, f"missing base job {t}-{a}"

G = defaultdict(list)
for r in calls:
    assert r["job_id"] in T, "call for unknown job"
    G[r["job_id"]].append(r)
for j, rs in G.items():
    t = T[j]; assert t["_arm"] not in ("nop", "oracle"), "calls on control job"
    for n, c in enumerate(rs):
        assert c["task"] == t["task"] and c["arm"] == t["arm"], j
        assert int(c["turn"]) == n, f"turn order {j}"
        assert c["model"] == MODELS[t["_arm"].split("-")[0]], j
        assert c["provider"] == t["provider"] or blank(t["provider"])
        assert int(c["status"]) >= 100 and num(c["duration_s"]) >= 0 and 0 <= int(c["observed_chars"]) <= 100000
        if not (int(c["status"]) != 200 and not t["_c"]
                and any(blank(c[k]) for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost"))):
            p, o, tt = int(c["prompt_tokens"]), int(c["completion_tokens"]), int(c["total_tokens"])
            assert min(p, o, tt) >= 0 and tt == p + o, f"usage {j}"
            assert blank(c["reasoning_tokens"]) or int(c["reasoning_tokens"]) >= 0
            assert num(c["cost"]) >= 0
            assert blank(c["cached_tokens"]) or 0 <= int(c["cached_tokens"]) <= p
        exp = decide(c["model"], n, ["x" * int(c["observed_chars"])])[0] if t["_arm"].endswith("candidate") else "baseline"
        assert c["strategy"] == exp, f"strategy {j} turn {n}: {c['strategy']} != {exp}"

S = {}  # independent sums per model job
for j, t in T.items():
    if t["_arm"] in ("nop", "oracle"):
        assert all(blank(t[k]) for k in TOK), f"control {j} has token numbers"
        assert j not in G
        if t["_c"]:
            assert not blank(t["reward"]) and num(t["reward"]) in (0, 1), f"control reward {j}"
        continue
    rs = G.get(j, [])
    if not rs:
        assert not t["_c"], f"complete job without calls {j}"
        continue
    if any(blank(c[k]) for c in rs for k in ("prompt_tokens", "completion_tokens", "total_tokens", "cost")):
        assert not t["_c"], f"complete job with blank usage {j}"
        continue
    ca = [c["cached_tokens"] for c in rs]
    S[j] = dict(calls=len(rs), activated_calls=sum(c["strategy"] != "baseline" for c in rs),
                input_tokens=sum(int(c["prompt_tokens"]) for c in rs),
                output_tokens=sum(int(c["completion_tokens"]) for c in rs),
                total_tokens=sum(int(c["total_tokens"]) for c in rs),
                cached_tokens=None if any(blank(x) for x in ca) else sum(int(x) for x in ca),
                cost=sum(num(c["cost"]) for c in rs), provider=rs[0]["provider"])
    if t["_c"]:
        s = S[j]
        for k in TOK[:5]: assert int(t[k]) == s[k], f"{j} {k}"
        assert blank(t["cached_tokens"]) if s["cached_tokens"] is None else int(t["cached_tokens"]) == s["cached_tokens"], f"{j} cached"
        assert close(num(t["cost"]), s["cost"]), f"{j} cost"
        assert not blank(t["reward"]) and num(t["reward"]) in (0, 1), f"{j} reward"
        assert len({c["provider"] for c in rs} | {t["provider"]}) == 1 and not blank(t["provider"]), f"{j} provider"

def sel(task, arm):
    c = [t for t in T.values() if t["_task"] == task and t["_arm"] == arm and t["_c"]]
    return min(c, key=lambda t: t["_k"]) if c else None

assert len(pairs) == 40 and len({(p["task"], p["model"]) for p in pairs}) == 40
assert {(p["task"], p["model"]) for p in pairs} == {(t, m) for t in TASKS for m in MODELS.values()}
V = []; excluded = 0; per = defaultdict(lambda: dict(pairs=0, valid=0, excluded=0, classes=Counter(), approvals=Counter()))
for p in pairs:
    mk = "sonnet" if "sonnet" in p["model"] else "haiku"
    ss = {k: sel(p["task"], a) for k, a in [("nop_job", "nop"), ("oracle_job", "oracle"),
          ("baseline_job", mk + "-baseline"), ("candidate_job", mk + "-candidate")]}
    for k, t in ss.items(): assert p[k] == (t["job_id"] if t else ""), f"{p['task']} {k}"
    ok = all(ss.values())
    if ok:
        ok = num(ss["nop_job"]["reward"]) == 0 and num(ss["oracle_job"]["reward"]) == 1
    if ok:
        pv = {ss["baseline_job"]["provider"], ss["candidate_job"]["provider"]}
        ok = len(pv) == 1 and "" not in pv and not any("|" in x for x in pv)
    assert p["valid"] == ("yes" if ok else "no"), f"valid mismatch {p['task']} {p['model']}"
    d = per[mk]; d["pairs"] += 1
    if not ok:
        excluded += 1; d["excluded"] += 1
        assert not blank(p["invalid_reason"])
        assert blank(p["classification"]) and blank(p["token_reduction_pct"])
        continue
    assert blank(p["invalid_reason"]) and p["provider"] == pv.copy().pop()
    b, c = ss["baseline_job"], ss["candidate_job"]; sb, sc = S[b["job_id"]], S[c["job_id"]]
    rb, rc = int(num(b["reward"])), int(num(c["reward"]))
    assert int(num(p["baseline_reward"])) == rb and int(num(p["candidate_reward"])) == rc
    cl = {(1, 1): "both_pass", (1, 0): "regression", (0, 1): "gain", (0, 0): "both_fail"}[(rb, rc)]
    assert p["classification"] == cl, f"class {p['task']} {p['model']}"
    assert int(p["activated_calls"]) == sc["activated_calls"] and int(p["candidate_calls"]) == sc["calls"]
    for k, s in [("baseline_input_tokens", sb["input_tokens"]), ("candidate_input_tokens", sc["input_tokens"]),
                 ("baseline_total_tokens", sb["total_tokens"]), ("candidate_total_tokens", sc["total_tokens"])]:
        assert int(p[k]) == s, f"{p['task']} {k}"
    assert close(num(p["baseline_cost"]), sb["cost"]) and close(num(p["candidate_cost"]), sc["cost"])
    red = None
    if cl == "both_pass":
        red = (1 - sc["total_tokens"] / sb["total_tokens"]) * 100
        assert abs(num(p["token_reduction_pct"]) - red) <= 1e-4, f"reduction {p['task']} {p['model']}"
    else:
        assert blank(p["token_reduction_pct"]), "reduction only for both_pass"
    d["valid"] += 1; d["classes"][cl] += 1; d["approvals"]["baseline"] += rb; d["approvals"]["candidate"] += rc
    V.append(dict(m=mk, t=p["task"], cl=cl, red=red, bt=sb["total_tokens"], ct=sc["total_tokens"], bc=sb["cost"], cc=sc["cost"], act=sc["activated_calls"]))

def summ(xs):
    if not xs: return dict(n=0)
    bt, ct, bc, cc = (sum(x[k] for x in xs) for k in ("bt", "ct", "bc", "cc"))
    reds = [x["red"] for x in xs if x["red"] is not None]
    return dict(n=len(xs), baseline_tokens=bt, candidate_tokens=ct,
                baseline_cost=round(bc, 6), candidate_cost=round(cc, 6),
                median_token_reduction_pct=round(st.median(reds), 4) if reds else None,
                aggregate_token_reduction_pct=round((1 - ct / bt) * 100, 4) if bt else None,
                aggregate_cost_reduction_pct=round((1 - cc / bc) * 100, 4) if bc else None)

def classes(xs):
    return dict(Counter(x["cl"] for x in xs))

# Double passes: both_pass pairs only
dp = [x for x in V if x["cl"] == "both_pass"]
dpa = [x for x in dp if x["act"] > 0]
dpn = [x for x in dp if x["act"] == 0]

agg = summ(dpa)

def attempt_report(m):
    # Ungraded (blank/missing reward) counts as no demonstrated pass.
    vt = {x["t"] for x in V if x["m"] == m}
    rep = {a: dict(attempts=0, approved=0, graded_not_approved=0, ungraded=0) for a in ("baseline", "candidate")}
    exg = {a: dict(graded=0, approved=0) for a in rep}
    for k, t in T.items():
        task, _, rest = str(k).partition("-")
        mod, _, arm = rest.rpartition("-")
        if mod != str(m) or arm not in rep: continue
        r = str(t.get("reward") if t.get("reward") is not None else "").strip()
        rep[arm]["attempts"] += 1
        if r == "1": rep[arm]["approved"] += 1
        elif r == "0": rep[arm]["graded_not_approved"] += 1
        else: rep[arm]["ungraded"] += 1
        if r in ("0", "1") and task not in vt:
            exg[arm]["graded"] += 1
            exg[arm]["approved"] += (r == "1")
    return dict(all_attempts=rep, excluded_graded_attempts=exg)

def positive(s, k):
    v = s.get(k)
    return v is not None and v > 0

models = {}
for m, d in per.items():
    mv = [x for x in V if x["m"] == m]
    dpm = summ([x for x in dp if x["m"] == m])
    dpam = summ([x for x in dpa if x["m"] == m])
    regs = sum(1 for x in mv if x["cl"] == "regression")
    regs_active = sum(1 for x in mv if x["cl"] == "regression" and x["act"] > 0)
    mr = []
    if regs: mr.append("regression")
    if d["excluded"]: mr.append("exclusion")
    for nm, s in (("all", dpm), ("activated", dpam)):
        if not positive(s, "aggregate_token_reduction_pct"): mr.append(f"{nm}_token_reduction_missing_or_nonpositive")
        if not positive(s, "aggregate_cost_reduction_pct"): mr.append(f"{nm}_cost_reduction_missing_or_nonpositive")
    models[m if isinstance(m, str) else str(m)] = dict(
        pairs=d["pairs"], valid=d["valid"], excluded=d["excluded"],
        classes=dict(d["classes"]), approvals=dict(d["approvals"]),
        double_pass_all=dpm,
        double_pass_activated=dpam,
        report=dict(
            valid_activation_pairs=sum(1 for x in mv if x["act"] > 0),
            regressions=regs,
            regressions_with_intervention_active=regs_active,
            approvals=attempt_report(m),
            promotion_decision="HOLD" if mr else "REPLICATE",
            promotion_reasons=mr))

reasons = sorted(k for k, v in models.items() if v["report"]["promotion_decision"] == "HOLD")
decision = "HOLD" if reasons or not models else "REPLICATE"

out = dict(
    valid=len(V), excluded=excluded, total_pairs=len(V) + excluded,
    classification=classes(V),
    double_pass_all=summ(dp),
    double_pass_activated=agg,
    double_pass_not_activated=summ(dpn),
    models=models,
    decision=decision,
    reasons=reasons,
)
print(json.dumps(out, indent=2, sort_keys=True, default=str))
