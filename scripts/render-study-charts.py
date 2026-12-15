#!/usr/bin/env python3
"""Render the study charts offline from the archived response counters."""
from collections import defaultdict
from decimal import Decimal
from html import escape
import json
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1] / "docs"
EVIDENCE = DOCS / "evidence/2026-12-12"
METRICS = (("total", "#596ee0", "Input + output tokens"),
           ("cost", "#139b83", "Reported USD"))


def read_evidence(path):
    return json.loads(path.read_text(encoding="utf-8"), parse_float=Decimal)


def usage_reductions(pairs):
    reductions = []
    for metric, _, _ in METRICS:
        baseline = sum(call[metric] for before, _ in pairs for call in before)
        candidate = sum(call[metric] for _, after in pairs for call in after)
        if not pairs:
            raise ValueError("No matched pairs to compute reductions")
        if baseline == 0:
            raise ValueError(f"Zero baseline for metric {metric}")
        reductions.append(100 * (1 - Decimal(candidate) / Decimal(baseline)))
    return reductions


def same_route(calls):
    return len({(call["provider"], call["model"]) for call in calls}) == 1


def coding_rows():
    labels = {
        "context": "Context selection",
        "instructions": "Shorter instructions",
        "batch": "Batching",
        "tools": "Read reuse",
        "reasoning": "Reasoning effort",
    }
    matched = defaultdict(list)
    attempted = defaultdict(int)
    for path in sorted((EVIDENCE / "coding").glob("*.json")):
        if path.name.startswith("calibrated-"):
            continue
        for pair in read_evidence(path):
            strategy = pair["strategy"]
            attempted[strategy] += 1
            before, after = (pair[side] for side in ("baseline", "candidate"))
            if (before.get("checks") == after.get("checks") == 88
                    and all(arm.get("calls") and not arm.get("error")
                            and arm.get("passed") == 88 for arm in (before, after))
                    and same_route(before["calls"] + after["calls"])):
                for call in before["calls"] + after["calls"]:
                    if any(k not in call for k in ("input", "output", "total", "cost")):
                        raise ValueError("Missing counts in matched coding pair")
                    if call["total"] != call["input"] + call["output"]:
                        raise ValueError("Inconsistent counts in matched coding pair")
                matched[strategy].append((before["calls"], after["calls"]))
    return [(labels[key], f"{len(matched[key])}/{attempted[key]} matched",
             usage_reductions(matched[key])) for key in labels]


def reduction_text(pairs):
    before = sum(call["total"] for a, _ in pairs for call in a)
    after = sum(call["total"] for _, b in pairs for call in b)
    return f"{before:,} → {after:,} ({usage_reductions(pairs)[0]:.2f}%)"


def update_table(key, lines, path=DOCS.parent / "ENGINEERING.md"):
    text = path.read_text(encoding="utf-8")
    start, end = f"<!-- {key} -->", f"<!-- /{key} -->"
    if text.count(start) != 1 or text.count(end) != 1:
        raise ValueError(f"Missing README markers for {key}")
    prefix, rest = text.split(start)
    _, suffix = rest.split(end)
    path.write_text(prefix + start + "\n" + "\n".join(lines) + "\n" + end + suffix,
                    encoding="utf-8")


def batch_rows():
    prompt = {}
    for record in read_evidence(EVIDENCE / "matrix.json"):
        responses = [event for event in record["events"] if event["type"] == "response"]
        if not responses:
            if record.get("terminalHttpStatus") not in (403, 429):
                raise ValueError("Unexplained missing API results")
            continue
        if len(responses) != 12 or not same_route(responses) or not all(
                c["correct"] and c["input"] + c["output"] == c["total"] for c in responses):
            raise ValueError("Unexpected ticket evidence")
        by_arm = {(c["index"], c["mode"]): c for c in responses}
        route = (responses[0]["provider"], responses[0]["model"])
        prompt[route] = [([by_arm[i, "observe"]], [by_arm[i, "optimized"]]) for i in range(6)]
    table = ["Serving provider | Model ID | Shorter prompt | Batched queue",
             "---|---|---:|---:"]
    routes = []
    rows = []
    for path in sorted(EVIDENCE.glob("batch-*.json")):
        plan, *events = read_evidence(path)
        responses = {}
        for event in events:
            if event["type"] != "response":
                continue
            key = (event["index"], event["mode"], event["position"])
            if key in responses:
                raise ValueError(f"Duplicate batch response {key} in {path.name}")
            responses[key] = event
        matched = []
        for i in range(len(plan["orders"])):
            before = [responses.get((i, "single", position)) for position in range(3)]
            after = [responses.get((i, "batch", 0))]
            calls = before + after
            if all(call and call["correct"] for call in calls) and same_route(calls):
                matched.append((before, after))
        if not matched:
            raise ValueError(f"No matched batch pairs in {path.name}")
        route = (matched[0][0][0]["provider"], plan["model"])
        if len(matched) != 6 or any((c["provider"], c["model"]) != route
                                    or c["input"] + c["output"] != c["total"]
                                    for a, b in matched for c in a + b):
            raise ValueError("Inconsistent batch coverage or route")
        routes.append((route, matched))
    for (provider, model), pairs in sorted(routes):
        compact = prompt.pop((provider, model))
        table.append(f"{provider} | `{model}` | {reduction_text(compact)} | {reduction_text(pairs)}")
        rows.append((model.split("/", 1)[1], f"{provider} · {len(pairs)} pairs",
                     usage_reductions(pairs)))
    if prompt or len(routes) != 13:
        raise ValueError("Mismatched ticket coverage")
    update_table("ticket-models", table)
    return rows


def render(filename, title, subtitle, rows, ticks, notes, *, native=False):
    metrics = (("observe", "#596ee0", "Observe · baseline"),
               ("balanced", "#139b83", "TokenPilot · v18")) if native else METRICS

    def fmt(value):
        return f"{value:,}" if native else f"{value:.2f}%".replace("-", "−")

    left, right = 255, 930
    start, step = 155, 49
    legend_y = start + step * len(rows) + 10
    height = legend_y + 43 + 18 * len(notes)

    def coordinate(value):
        return float(left + (right - left) * (value - ticks[0]) / (ticks[-1] - ticks[0]))

    def text(x, y, label, style, anchor="start"):
        return (f'<text x="{x:.2f}" y="{y}" text-anchor="{anchor}" '
                f'class="{style}">{escape(label)}</text>')

    def rect(x, y, width, bar_height, radius, color):
        return (f'<rect x="{x:.2f}" y="{y}" width="{width:.2f}" height="{bar_height}" '
                f'rx="{radius}" fill="{color}"/>')

    description = " ".join([subtitle, *notes, *(
        f"{label}, {count}, {metrics[0][2]} {fmt(values[0])}, {metrics[1][2]} {fmt(values[1])}." for label, count, values in rows)])
    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="{height}" '
        f'viewBox="0 0 1000 {height}" role="img" aria-labelledby="title description">',
        f'<title id="title">{escape(title)}</title>',
        f'<desc id="description">{escape(description)}</desc>',
        '<style>text{font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;'
        'fill:#202638}.title{font-size:29px;font-weight:700}.subtitle{font-size:14px;fill:#606a7b}'
        '.model{font-size:14px}.value{font-size:14px;font-weight:650}'
        '.tick,.note{font-size:12px;fill:#606a7b}.legend{font-size:13px}</style>',
        '<rect width="100%" height="100%" fill="#fff"/>',
        text(48, 55, title, "title"),
        text(48, 82, subtitle, "subtitle"),
    ]
    for tick in ticks:
        position = coordinate(tick)
        color = "#818da2" if tick == 0 else "#dce1e9"
        dash = "" if tick == 0 else ' stroke-dasharray="2 5"'
        svg.append(f'<line x1="{position:.2f}" y1="128" x2="{position:.2f}" '
                   f'y2="{legend_y - 28}" stroke="{color}"{dash}/>')
        svg.append(text(position, 117, f"{tick//1000}k" if native else f"{tick}%".replace("-", "−"), "tick", "middle"))

    zero = coordinate(0)
    for index, (label, count, values) in enumerate(rows):
        y = start + step * index
        svg.append(text(left - 16, y + 3, label, "model", "end"))
        svg.append(text(left - 16, y + 20, count, "tick", "end"))
        for offset, (value, (_, color, _)) in enumerate(zip(values, metrics)):
            if not ticks[0] <= value <= ticks[-1]:
                raise ValueError(f"Chart axis does not contain {label}: {value:.2f}%")
            end = coordinate(value)
            bar_y = y - 10 + offset * 19
            svg.append(rect(min(end, zero), bar_y, abs(end - zero), 15, 7.5, color))
            svg.append(text(end + (8 if value >= 0 else -8), bar_y + 12,
                            fmt(value),
                            "value", "start" if value >= 0 else "end"))

    for index, (_, color, label) in enumerate(metrics):
        x = left + 200 * index
        svg.append(rect(x, legend_y, 12, 12, 3, color))
        svg.append(text(x + 18, legend_y + 11, label, "legend"))
    svg.extend(text(48, legend_y + 35 + index * 18, note, "note")
               for index, note in enumerate(notes))
    svg.append("</svg>")
    (DOCS / "assets" / filename).write_text("\n".join(svg) + "\n", encoding="utf-8")


def agentic_rows():
    rows = []
    table = ["Provider | Model | Task | Guidance | Prefetch", "---|---|---|---:|---:"]
    by_model = defaultdict(list)
    for prefix, method, policy in (
        ("", "Guidance", "codex-v13-guidance-and-snapshot-reuse"),
        ("prefetch-", "Prefetch", "small-workspace-prefetch-v1"),
    ):
        for task, label in (("medium", "One file"), ("agentic", "Three files")):
            pairs = read_evidence(EVIDENCE / "agentic" / f"{prefix}{task}.json")
            expected = {(f"anthropic/claude-{model}-5.5", i)
                        for model in ("haiku", "sonnet") for i in (1, 2)}
            samples = []
            for pair in pairs:
                expected.remove((pair["model"], pair["round"]))
                arms = ("baseline", "candidate")
                order = list(arms if pair["round"] == 1 else reversed(arms))
                if pair["policy"] != policy or pair["id"] != task or pair["order"] != order:
                    raise ValueError("Unexpected policy, task or arm order")
                for side in arms:
                    arm = pair[side]
                    calls = arm["calls"]
                    if (arm.get("error") or not arm["checks"] == arm["passed"] == 22
                            or not 1 <= len(calls) <= 6 or calls[-1]["passed"] != 22
                            or calls[-1]["failedIndices"] or calls[-1]["action"] != "write-test"):
                        raise ValueError("Incomplete or failing arm")
                    for call in calls:
                        if (call["model"] != pair["model"] or call["provider"] != "Anthropic"
                                or call["total"] != call["input"] + call["output"]
                                or min(call[k] for k in ("input", "output", "cost")) < 0):
                            raise ValueError("Route or counter mismatch")
                samples.append(tuple(pair[side]["calls"] for side in arms))
                by_model[(pair["model"], label, method)].append(samples[-1])
            if expected:
                raise ValueError("Missing agentic pair")
            rows.append((f"{label} · {method}", f"{len(samples)} matched pairs",
                         usage_reductions(samples)))
    for model, label in sorted({(m, name) for m, name, _ in by_model}):
        cells = [reduction_text(by_model[model, label, method])
                 for method in ("Guidance", "Prefetch")]
        table.append(f"Anthropic | `{model.split('/')[-1]}` | {label} | " + " | ".join(cells))
    breakdown = [(model.split("/")[-1], f"{task} · {method} · {len(samples)} pairs",
                  usage_reductions(samples))
                 for (model, task, method), samples in sorted(by_model.items())]
    render("agentic-models.svg", "Anthropic · agentic coding by model",
           "OpenRouter · token and USD reduction relative to each policy’s own baseline",
           breakdown, range(-60, 61, 20),
           ("Negative values mean an increase. All arms passed the 22 final checks for their task.",
            "Prefetch loads the tiny workspace up front and shortens instructions. The baseline requires a separate read."))
    update_table("coding-models", table)
    return rows


LARGE = DOCS / "evidence/2026-12-13"
PROJECTS = {
    "click-feature": ("Click 8.2.1", "fd183b2ced1cb5857784fe7fb22f4982f671f098", 18, 738),
    "requests-feature": ("Requests 2.32.5", "b25c87d7cb8d6a18a37fa12442b5f883f9e41741", 14, 232),
}


def native_rows(large=False):
    rows = []
    tasks = {"node-range-decimal": "Node version parser", "dashboard-agentic": "Three-file dashboard"}
    root = EVIDENCE / "agentic"
    if large:
        root = LARGE
        tasks = {key: value[0] for key, value in PROJECTS.items()}
        checks = {row["runId"]: row for row in read_evidence(root / "quality.json")}
    seen = set()
    details = ["Task | Pair | Observe | v18 | Reduction | New input + output, before → after | New tests passed, before → after",
               "---|---|---:|---:|---:|---:|---:"]
    for name, label in tasks.items():
        reports = read_evidence(root / f"{name}.json")
        number = 0
        volume = [0, 0]
        fresh = [0, 0]
        for report in reports:
            if report["model"] != "gpt-6.3-astra" or report["taskId"] != name:
                raise ValueError("Unexpected native model or task")
            attempts = {a["runId"]: a for a in report["attempts"] if "runId" in a}
            for pair in report["pairs"]:
                if pair["status"] != "matched":
                    continue
                number += 1
                totals = []
                noncached = []
                new_tests = []
                for mode in ("observe", "balanced"):
                    arm = attempts[pair[mode + "RunId"]]
                    total = arm["inputNew"] + arm["inputCached"] + arm["output"]
                    if (arm["mode"] != mode or arm["exitCode"] != 0
                            or arm["optimizationApplied"] != (mode == "balanced")
                            or arm["comparisonProfile"] != "codex-balanced-v18"
                            or arm["cliVersion"] != "0.177.3" or arm["pair"] != pair["pair"]
                            or arm["checks"] != [{"exitCode": 0, "timedOut": False}] * 2
                            or total != arm["reportedTotal"] or total != pair[mode + "Total"]):
                        raise ValueError("Invalid native arm")
                    if (arm["runId"] in seen or arm["source"] != "codex-exec-json-usage-v1"
                            or arm["reportedTotalIncludesCachedInput"] is not True
                            or arm["collectionState"] != "collected"
                            or (mode == "balanced" and arm["optimizationProfile"] != arm["comparisonProfile"])):
                        raise ValueError("Invalid native counter provenance")
                    seen.add(arm["runId"])
                    if large:
                        _, commit, acceptance, existing = PROJECTS[name]
                        audit = checks[arm["runId"]]
                        result = audit["checks"]
                        noncached.append(arm["inputNew"] + arm["output"])
                        new_tests.append(result["newTests"]["passed"])
                        if (report["sourceCommit"] != commit or audit["project"] + "-feature" != name
                                or result["acceptance"]["passed"] != acceptance
                                or result["upstream"]["passed"] != existing
                                or result["newTests"]["passed"] < 3):
                            raise ValueError("Project verification mismatch")
                    totals.append(total)
                delta = totals[0] - totals[1]
                if delta != pair["observedDifferenceTokens"]:
                    raise ValueError("Invalid paired difference")
                if large:
                    details.append(f"{label} | {number} | {totals[0]:,} | {totals[1]:,} | "
                                   f"{100*delta/totals[0]:.2f}% | {noncached[0]:,} → {noncached[1]:,} | "
                                   f"{new_tests[0]} → {new_tests[1]}")
                    for i in (0, 1):
                        volume[i] += totals[i]
                        fresh[i] += noncached[i]
                display = f"{label} · pair {number}" if large else label
                rows.append((display, f"Reduction {100 * delta / totals[0]:+.2f}%", totals))
        if large:
            if number != 3:
                raise ValueError(f"Expected three matched pairs in {name}")
            details.append(f"**{label}** | **All** | **{volume[0]:,}** | **{volume[1]:,}** | "
                           f"**{100*(1-volume[1]/volume[0]):.2f}%** | "
                           f"{fresh[0]:,} → {fresh[1]:,} ({100*(1-fresh[1]/fresh[0]):.2f}%) | —")
    if large:
        update_table("project-results", details, LARGE / "README.md")
    return rows


def render_projects(native):
    projects = native_rows(large=True)
    step = 25000
    maximum = max(max(values) for _, _, values in projects)
    while maximum / step > 7:
        step *= 2
    limit = (maximum // step + 1) * step
    render("astra-projects.svg", "GPT-6.3 Astra · upstream Python projects",
           "OpenAI Codex 0.177.3 · paired feature implementation, documentation and offline tests",
           projects, range(0, limit + 1, step),
           ("Input including cache plus output. A negative reduction means more tokens with TokenPilot.",
            "Each pair passed independent acceptance checks and the selected upstream tests. See the report for exclusions."),
           native=True)
    table = ["Provider | Model | Task | Pairs | Observe → v18 | Reduction | Pairs using fewer tokens",
             "---|---|---|---:|---:|---:|---:"]
    grouped = defaultdict(list)
    for label, _, values in projects + native:
        grouped[label.split(" · pair ")[0]].append(values)
    old = read_evidence(DOCS / "evidence/2026-12-08/codex-gpt-6.2-astra-coding-task.json")
    runs = {arm["mode"]: arm["providerReportedTotal"] for arm in old["matchedRuns"]}
    grouped["UTF-8 regression test"].append([runs["observe"], runs["balanced"]])
    for label, pairs in grouped.items():
        model = old["model"] if label == "UTF-8 regression test" else "gpt-6.3-astra"
        a, b = map(sum, zip(*pairs))
        wins = sum(x > y for x, y in pairs)
        table.append(f"OpenAI Codex | `{model}` | {label} | {len(pairs)} | {a:,} → {b:,} | "
                     f"{100 * (a-b)/a:.2f}% | {wins}/{len(pairs)}")
    update_table("native-models", table)


def main():
    native = native_rows()
    render_projects(native)
    limit = (max(max(values) for _, _, values in native) // 25000 + 1) * 25000
    render("astra-coding.svg", "GPT-6.3 Astra · tokens per coding task",
           "Native Codex 0.177.3 · individual matched pairs in run order within each task",
           native, range(0, limit + 1, 25000),
           ("Includes cached input and output. Negative reduction means the treatment used more tokens.",
            "Both arms passed the task checks. No dollar estimates. Interrupted attempts are listed in the evidence."), native=True)

    render("agentic-comparison.svg", "Agentic coding across two small projects",
           "OpenRouter · Claude Haiku 5.5 and Sonnet 5.5 · two pairs per model in each row",
           agentic_rows(), range(-40, 61, 20),
           ("Reduction relative to each experiment’s own baseline. Values below zero indicate higher usage.",
            "All arms passed 22 checks. Prefetch includes shorter instructions. These experiments are separate from native Codex."))
    coding = coding_rows()
    queues = batch_rows()
    render("coding-strategies.svg", "Measured coding strategy reductions",
           "OpenRouter · initial coding series · five strategies · 2026-12-12 evidence",
           coding, range(0, 61, 10),
           ("Only pairs with both arms passing all 88 checks on the same route contribute to reductions.",
            "Only two Claude models yielded matched pairs. Failed and unavailable arms limit what these results establish."))
    render("ticket-batching.svg", "Measured reductions from batching tickets",
           f"OpenRouter · {len(queues)} models · three calls versus one per queue · 2026-12-12 evidence",
           queues, range(-60, 81, 20),
           ("Six queues per model permuted the same three fictional tickets. Queue wait time is excluded.",
            "Negative reduction indicates an increase. MiniMax M4 used fewer tokens and cost more."))


if __name__ == "__main__":
    main()
