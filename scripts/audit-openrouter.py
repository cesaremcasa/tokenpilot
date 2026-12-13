"""Recompute study metrics from the archived numeric events using decimal arithmetic."""
import json
from decimal import Decimal
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1] / "docs/evidence/2026-12-12"


def total(rows, field):
    return sum(row[field] for row in rows)


def audit(group):
    runs = json.loads((ROOT / (group + ".json")).read_text(), parse_float=Decimal)
    requests = 0
    results = []
    pairs = []
    for run in runs:
        pending = {}
        rows = {}
        for event in run["events"]:
            kind = event["type"]
            if kind == "plan":
                assert event["syntheticTriggers"] is True
                continue
            if kind == "end":
                assert not pending and not rows
                continue
            key = (event["model"], event["index"], event.get("mode"))
            if kind == "request":
                assert key not in pending and key not in rows
                pending[key] = event
                requests += 1
            elif kind == "stop":
                assert pending.pop(key)
                print(group, key[0], "HTTP", event.get("httpStatus", run.get("terminalHttpStatus")))
            elif kind == "response":
                assert pending.pop(key)
                assert event["input"] + event["output"] == event["total"]
                for field in ("input", "output", "total", "latencyMs", "cost"):
                    assert event[field] >= 0
                for field, bound in (("cached", "input"), ("reasoning", "output")):
                    if field in event:
                        assert 0 <= event[field] <= event[bound]
                results.append(event)
                rows[key] = event
            elif kind == "pair":
                a, b = (rows.pop((*key[:2], mode)) for mode in ("observe", "optimized"))
                matched = a["correct"] and b["correct"] and a["provider"] == b["provider"]
                assert matched == event["matched"]
                if matched:
                    assert a["total"] - b["total"] == event["tokensDelta"]
                    assert abs(a["cost"] - b["cost"] - event["usdDelta"]) < Decimal("1e-15")
                    pairs.append((a, b))
            else:
                raise ValueError(kind)
        assert not pending and not rows
    print(group, "requests", requests, "responses", len(results), "correct", total(results, "correct"),
          "matched", len(pairs), "USD", total(results, "cost"))
    for model in sorted({r["model"] for r in results}):
        subset = [(a, b) for a, b in pairs if a["model"] == model]
        if not subset:
            continue
        baseline, compact = zip(*subset)
        print(model, len(subset), total(baseline, "total"), total(compact, "total"),
              total(baseline, "cost"), total(compact, "cost"),
              sum(b["total"] > a["total"] for a, b in subset))
    for mode in ("observe", "optimized"):
        arm = [r for r in results if r["mode"] == mode]
        if arm:
            print(mode, "input/output/total/USD/median ms", *(total(arm, k) for k in
                  ("input", "output", "total", "cost")), median(r["latencyMs"] for r in arm))
    for field in ("cached", "reasoning"):
        reported = [r for r in results if field in r]
        if reported:
            print(field, "reported", len(reported), "sum", total(reported, field))
    print("tokens down/same/up", *(sum((a["total"] > b["total"]) - (a["total"] < b["total"]) == i
                                     for a, b in pairs) for i in (1, 0, -1)))
    print("cost up", sum(a["cost"] < b["cost"] for a, b in pairs))
    for field in ("atDispatch", "atCompletion"):
        print(field, "abstentions", sum(r[field] == "unknown" for r in results))
    return total(results, "cost")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O to enable verification")
    print("Combined response USD", sum(audit(g) for g in ("pilot", "matrix", "retry")))
