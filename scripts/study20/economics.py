import sys, os, csv, json
from decimal import Decimal, ROUND_HALF_UP, getcontext
getcontext().prec = 50
Q = Decimal("1e-9")

def fail(msg):
    raise ValueError(msg)

def q(x):
    return str(x.quantize(Q, ROUND_HALF_UP))

def D(s, what):
    s = (s or "").strip()
    if not s:
        fail("missing " + what)
    return Decimal(s)

def rd(base, name):
    p = os.path.join(base, name)
    if not os.path.exists(p):
        p = os.path.join(base, "docs", "evidence", "2026-12-14", name)
    with open(p, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def red(b, c, what):
    if b == 0:
        fail("zero baseline for " + what)
    return (b - c) / b * 100

def main():
    if not __debug__:
        fail("run without python -O; validation must not be optimized away")
    if len(sys.argv) != 2:
        fail("usage: economics.py DATASET_PATH")
    base = sys.argv[1]
    T = {}
    for r in rd(base, "trials.csv"):
        if r["job_id"] in T:
            fail("duplicate trial " + r["job_id"])
        T[r["job_id"]] = r
    calls, seen = {}, set()
    for r in rd(base, "calls.csv"):
        key = (r["job_id"], r["turn"])
        if key in seen:
            fail(f"duplicate call {key}")
        seen.add(key)
        if r["job_id"] not in T:
            fail("call for unknown trial " + r["job_id"])
        calls.setdefault(r["job_id"], []).append(r)
    U, arms = {}, {}
    for j, r in sorted(T.items()):
        if r["arm"] in ("nop", "oracle"):
            continue
        model, role = r["arm"].rsplit("-", 1)
        if role not in ("baseline", "candidate"):
            fail(f"unknown arm {r['arm']} in {j}")
        cost, tok = D(r["cost"], f"cost {j}"), D(r["total_tokens"], f"total_tokens {j}")
        cs = calls.get(j, [])
        if not cs or int(D(r["calls"], f"calls {j}")) != len(cs):
            fail(f"missing or extra calls for {j}")
        if sum(D(c["cost"], f"call cost {j}") for c in cs) != cost:
            fail("call cost sum mismatch " + j)
        if sum(D(c["total_tokens"], f"call tokens {j}") for c in cs) != tok:
            fail("call token sum mismatch " + j)
        if r["complete"].strip() not in ("True", "False"):
            fail("bad complete flag " + j)
        if r["complete"].strip() == "True":
            reward = D(r["reward"], f"reward {j}")
            ok = 1 if reward >= 1 else 0
        else:
            ok = 0
        U[j] = {"cost": cost, "tok": tok, "pass": ok, "model": model, "arm": r["arm"]}
        arms.setdefault((model, r["arm"]), []).append(j)
    models = sorted({m for m, _ in arms})
    for m in models:
        for role in ("baseline", "candidate"):
            n = len(arms.get((m, f"{m}-{role}"), []))
            if n != 20:
                fail(f"{m} {role} has {n} attempts, expected 20")

    def agg(jobs):
        p = sum(U[j]["pass"] for j in jobs)
        if p == 0:
            fail("no solved attempts in group")
        tc, tt = sum(U[j]["cost"] for j in jobs), sum(U[j]["tok"] for j in jobs)
        return {"attempts": len(jobs), "passed": p, "total_cost_usd": q(tc), "total_tokens": str(tt),
                "cost_per_solved_usd": q(tc / p), "tokens_per_solved": q(tt / p)}

    def loo(rows, label):
        if len(rows) < 2:
            fail("too few pairs for leave-one-out: " + label)
        sb = lambda rs: sum(U[r["bj"]]["tok"] for r in rs)
        sc = lambda rs: sum(U[r["cj"]]["tok"] for r in rs)
        full = red(sb(rows), sc(rows), label)
        without = [(r["task"], red(sb(o), sc(o), label)) for r in rows for o in [[x for x in rows if x is not r]]]
        task, val = max(without, key=lambda t: (abs(t[1] - full), t[0]))
        return {"pairs": len(rows),
                "token_decreases": sum(1 for r in rows if U[r["cj"]]["tok"] < U[r["bj"]]["tok"]),
                "token_increases": sum(1 for r in rows if U[r["cj"]]["tok"] > U[r["bj"]]["tok"]),
                "raw_token_reduction_pct": q(full), "most_influential_task": task,
                "reduction_pct_without_it": q(val),
                "min_leave_one_out_reduction_pct": q(min(v for _, v in without)),
                "max_leave_one_out_reduction_pct": q(max(v for _, v in without))}

    P = rd(base, "pairs.csv")
    report = {"models": {}, "note": "research estimates from observed usage only"}
    for m in models:
        rows, tasks = [], set()
        for r in P:
            if r["model"] != f"anthropic/claude-{m}-5.5" or r["valid"].strip() != "yes":
                continue
            if r["task"] in tasks:
                fail(f"duplicate pair {m} {r['task']}")
            tasks.add(r["task"])
            bj, cj = r["baseline_job"], r["candidate_job"]
            if bj not in U or cj not in U:
                fail(f"pair {m} {r['task']} references non-model job")
            if U[bj]["arm"] != f"{m}-baseline" or U[cj]["arm"] != f"{m}-candidate":
                fail(f"pair {m} {r['task']} arm mismatch")
            rows.append({"task": r["task"], "cls": r["classification"], "bj": bj, "cj": cj,
                         "act": int(D(r["activated_calls"], f"activated_calls {m} {r['task']}"))})
        if len(rows) != 18:
            fail(f"{m} has {len(rows)} valid pairs, expected 18")
        rows.sort(key=lambda r: r["task"])
        b, c = agg([r["bj"] for r in rows]), agg([r["cj"] for r in rows])
        bp = [r for r in rows if r["cls"] == "both_pass"]
        report["models"][m] = {
            "matched": {"baseline": b, "candidate": c, "pairs": 18,
                        "cost_per_solved_reduction_pct": q(red(Decimal(b["cost_per_solved_usd"]), Decimal(c["cost_per_solved_usd"]), "cost")),
                        "tokens_per_solved_reduction_pct": q(red(Decimal(b["tokens_per_solved"]), Decimal(c["tokens_per_solved"]), "tokens"))},
            "all_attempts_by_arm": {a: agg(js) for (mm, a), js in sorted(arms.items()) if mm == m},
            "both_pass_leave_one_out_tokens": loo(bp, m + " both_pass"),
            "both_pass_activated_leave_one_out_tokens": loo([r for r in bp if r["act"] > 0], m + " both_pass activated")}
    print(json.dumps(report, sort_keys=True, indent=2))

if __name__ == "__main__":
    main()
