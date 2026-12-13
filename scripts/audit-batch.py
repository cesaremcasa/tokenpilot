"""Recompute batch efficiency and fail on incomplete or inconsistent evidence."""
from decimal import Decimal
import json
from pathlib import Path
from statistics import median

root = Path(__file__).resolve().parents[1] / "docs/evidence/2026-12-12"
if not __debug__:
    raise RuntimeError("Run without -O to enable verification")


def metrics(rows):
    return [sum(r[k] for r in rows) for k in ("input", "output", "total", "cost", "latencyMs")]


def report(name, pairs):
    singles = [r for a, b in pairs for r in a]
    batches = [b for a, b in pairs]
    a, b = metrics(singles), metrics(batches)
    def drop(i):
        return round(100 * (a[i] - b[i]) / a[i], 3) if a[i] else "unavailable"
    print(name, len(pairs), a[2], b[2], drop(2), a[3], b[3], drop(3), sep=" | ", end=" |\n")


pairs = []
all_rows = []
print("Model | Pairs | Single tokens | Batch tokens | Reduction % | Single USD | Batch USD | Reduction % |")
print("---|---:|---:|---:|---:|---:|---:|---:|")
for file in sorted(root.glob("batch-*.json")):
    events = json.loads(file.read_text(), parse_float=Decimal)
    plan = events[0]
    assert plan["type"] == "plan" and events[-1]["type"] in ("end", "stop")
    results = {}
    pending = None
    for event in events[1:-1]:
        key = (event["index"], event["mode"], event["position"])
        if event["type"] == "request":
            assert pending is None and key not in results
            pending = key
            continue
        assert event["type"] == "response" and pending == key
        pending = None
        assert event["model"] == plan["model"]
        assert event["input"] + event["output"] == event["total"]
        assert min(metrics([event])) >= 0
        if "cached" in event:
            assert 0 <= event["cached"] <= event["input"]
        if "reasoning" in event:
            assert 0 <= event["reasoning"] <= event["output"]
        results[key] = event
        all_rows.append(event)
    if events[-1]["type"] == "end":
        assert pending is None and len(results) == 4*len(plan["orders"])
    matched = []
    for i in range(len(plan["orders"])):
        rows = [results.get((i, "single", p)) for p in range(3)] + [results.get((i, "batch", 0))]
        if all(rows) and all(r["correct"] for r in rows) and len({r["provider"] for r in rows}) == 1:
            matched.append((rows[:3], rows[3]))
    report(plan["model"], matched)
    pairs.extend(matched)
assert pairs
report("Pooled", pairs)
print()
print("All responses", len(all_rows), "correct", sum(r["correct"] for r in all_rows), "metrics", *metrics(all_rows))
for label, rows in [("Single", [r for a,b in pairs for r in a]), ("Batch", [b for a,b in pairs])]:
    print(label, "input/output/total/USD/summed ms", *metrics(rows))
    for field in ("cached", "reasoning"):
        reported = [r[field] for r in rows if field in r]
        if reported:
            print(label, field, "samples", len(reported), "sum", sum(reported))
for field in ("total", "cost", "latencyMs"):
    deltas = [(sum(r[field] for r in a), b[field]) for a, b in pairs]
    print(field, "down/same/up", sum(a>b for a,b in deltas), sum(a==b for a,b in deltas),
          sum(a<b for a,b in deltas), "median paired reduction %", median(100*(a-b)/a for a,b in deltas if a))
