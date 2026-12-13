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
            if (before["checks"] == after["checks"]
                    and all(arm["calls"] and not arm.get("error")
                            and arm["passed"] == arm["checks"] > 0 for arm in (before, after))
                    and same_route(before["calls"] + after["calls"])):
                matched[strategy].append((before["calls"], after["calls"]))
    return [(labels[key], f"{len(matched[key])}/{attempted[key]} matched",
             usage_reductions(matched[key])) for key in labels]


def batch_rows():
    rows = []
    for path in sorted(EVIDENCE.glob("batch-*.json")):
        plan, *events = read_evidence(path)
        responses = {(event["index"], event["mode"], event["position"]): event
                     for event in events if event["type"] == "response"}
        matched = []
        for i in range(len(plan["orders"])):
            before = [responses.get((i, "single", position)) for position in range(3)]
            after = [responses.get((i, "batch", 0))]
            calls = before + after
            if all(call and call["correct"] for call in calls) and same_route(calls):
                matched.append((before, after))
        label = plan["model"].split("/", 1)[1]
        rows.append((label, f"{len(matched)}/{len(plan['orders'])} matched",
                     usage_reductions(matched)))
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
            if expected:
                raise ValueError("Missing agentic pair")
            rows.append((f"{label} · {method}", f"{len(samples)} matched pairs",
                         usage_reductions(samples)))
    return rows


def native_rows():
    rows = []
    for name, label in (("node-range-decimal", "Node version parser"),
                        ("dashboard-agentic", "Three-file dashboard")):
        reports = read_evidence(EVIDENCE / "agentic" / f"{name}.json")
        for report in reports:
            if report["model"] != "gpt-6.3-astra" or report["taskId"] != name:
                raise ValueError("Unexpected native model or task")
            attempts = {a["runId"]: a for a in report["attempts"] if "runId" in a}
            for pair in report["pairs"]:
                if pair["status"] != "matched":
                    continue
                totals = []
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
                    totals.append(total)
                delta = totals[0] - totals[1]
                if delta != pair["observedDifferenceTokens"]:
                    raise ValueError("Invalid paired difference")
                rows.append((label, f"Reduction {100 * delta / totals[0]:+.2f}%", totals))
    return rows


def main():
    native = native_rows()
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
