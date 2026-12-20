#!/usr/bin/env python3
"""Render deterministic 100-dot charts from the verified study summary."""
import argparse
import json
from pathlib import Path
from xml.sax.saxutils import escape

MODELS = (("haiku", "Haiku 5.5"), ("sonnet", "Sonnet 5.5"))
COLORS = {
    "blue": ("#93c5fd", "#1d4ed8"),
    "green": ("#86efac", "#087846"),
    "purple": ("#c4b5fd", "#6d28d9"),
    "failed": ("#94a3b8", "#64748b"),
    "excluded": ("#e4e9f0", "#e4e9f0"),
}


def text(x, y, value, size=20, weight=400, color="#172033"):
    return (f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" '
            f'fill="{color}">{escape(str(value))}</text>')


def matrix(x, y, groups, spacing=18):
    """Each contiguous group of five circles stands for one original task."""
    if sum(count for _, count in groups) != 20 or any(count < 0 for _, count in groups):
        raise ValueError("Each matrix must account for all 20 tasks")
    dots = []
    for color, count in groups:
        dots.extend([color] * (count * 5))
    return [f'<circle cx="{x + (i % 10) * spacing}" cy="{y + (i // 10) * spacing}" '
            f'r="6.2" fill="url(#{color})" data-category="{color}"/>'
            for i, color in enumerate(dots)]


def svg(title, description, body, height):
    definitions = [f'<linearGradient id="{name}" x1="0" y1="0" x2="0.9" y2="1">'
                   f'<stop stop-color="{light}"/><stop offset="1" stop-color="{dark}"/>'
                   '</linearGradient>' for name, (light, dark) in COLORS.items()]
    return "\n".join([
        f'<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="{height}" '
        f'viewBox="0 0 1040 {height}" role="img" aria-labelledby="title description">',
        f'<title id="title">{escape(title)}</title>',
        f'<desc id="description">{escape(description)}</desc>',
        '<defs>', *definitions, '</defs>',
        f'<rect width="1040" height="{height}" fill="#ffffff"/>',
        '<g font-family="Arial, Helvetica, sans-serif">', *body, '</g>', '</svg>', '',
    ])


def legend(x, y, color, label):
    return [f'<rect x="{x}" y="{y-12}" width="14" height="14" rx="7" fill="url(#{color})"/>',
            text(x + 22, y, label, 15, color="#475569")]


def approvals(summary):
    title = "Task verification by model"
    body = [text(36, 43, title, 32, 700),
            text(36, 74, f'{summary["models"]["haiku"]["pairs"]} attempted tasks per model · {summary["models"]["haiku"]["valid"]} matched comparisons per arm', 19, color="#475569")]
    descriptions = []
    for i, (model, label) in enumerate(MODELS):
        data = summary["models"][model]
        valid, excluded = data["valid"], data["excluded"]
        body.append(text(36 + i * 510, 119, label, 23, 700))
        for j, (arm, arm_label, color) in enumerate((("baseline", "Baseline", "blue"),
                                                     ("candidate", "Adaptive", "green"))):
            x = 36 + i * 510 + j * 240
            passed = data["approvals"][arm]
            failed = valid - passed
            body += [text(x, 155, arm_label, 18, 500, "#475569"),
                     text(x, 193, f"{passed}/{valid}", 34, 700),
                     text(x + 110, 190, "passed", 16, color="#475569")]
            body += matrix(x + 7, 219, [(color, passed), ("failed", failed), ("excluded", excluded)])
            body.append(text(x, 415, f"{failed} failed · {excluded} excluded", 16, color="#475569"))
            descriptions.append(f"{label} {arm_label}: {passed} passed, {failed} failed, {excluded} excluded.")
    body += legend(36, 460, "blue", "Baseline pass") + legend(246, 460, "green", "Adaptive pass")
    body += legend(456, 460, "failed", "Failed verification") + legend(666, 460, "excluded", "Excluded pair")
    body.append(text(36, 495, "Each 100-dot grid represents 20 attempted tasks; 5 dots = 1 task.", 16, color="#475569"))
    return svg(title, " ".join(descriptions) + " Five dots represent one task.", body, 520)


def paired_outcomes(summary):
    title = "What changed with adaptive guidance?"
    body = [text(36, 43, title, 32, 700),
            text(36, 74, f'{summary["total_pairs"]} attempted task-model pairs · {summary["valid"]} valid · {summary["classification"].get("gain", 0)} gain · {summary["classification"].get("regression", 0)} regression', 19, color="#475569")]
    categories = (("both_pass", "green", "Both passed"), ("gain", "blue", "Adaptive only"),
                  ("regression", "purple", "Baseline only"), ("both_fail", "failed", "Neither passed"),
                  ("excluded", "excluded", "Excluded pair"))
    descriptions = []
    for i, (model, label) in enumerate(MODELS):
        data = summary["models"][model]
        counts = {**data["classes"], "excluded": data["excluded"]}
        x = 36 + i * 510
        body += [text(x, 119, label, 23, 700), text(x, 154, f'{data["valid"]} valid pairs', 18, color="#475569")]
        body += matrix(x + 7, 178, [(color, counts.get(key, 0)) for key, color, _ in categories])
        for j, (key, color, label) in enumerate(categories):
            count = counts.get(key, 0)
            y = 185 + j * 36
            body += legend(x + 205, y, color, label)
            body.append(text(x + 400, y, count, 19, 700))
            descriptions.append(f'{MODELS[i][1]} {label}: {count}.')
    body += [text(36, 380, "Each 100-dot grid represents 20 attempted pairs; 5 dots = 1 pair.", 16, color="#475569"),
             text(36, 410, "One observation per arm. Both policies remain experimental.", 16, color="#475569")]
    return svg(title, " ".join(descriptions) + " Five dots represent one pair.", body, 438)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("summary", type=Path)
    parser.add_argument("output_dir", type=Path)
    args = parser.parse_args()
    summary = json.loads(args.summary.read_text(encoding="utf-8"))
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for name, render in (("dot-matrix-approvals.svg", approvals), ("dot-matrix-pairs.svg", paired_outcomes)):
        (args.output_dir / name).write_text(render(summary), encoding="utf-8")


if __name__ == "__main__":
    main()
