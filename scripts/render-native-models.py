#!/usr/bin/env python3
"""Render docs/assets/native-models.svg from ENGINEERING.md and October evidence JSON."""
import json
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "ENGINEERING.md"
EVID = ROOT / "docs" / "evidence" / "2026-10-06"
OUT = ROOT / "docs" / "assets" / "native-models.svg"

W = 1080
X0, X1 = 330.0, 800.0
VMIN, VMAX = -20.0, 90.0
INDIGO, TEAL, RUST = "#4f46e5", "#0d9488", "#b7410e"
INK, MUTED, GRID = "#1f2937", "#6b7280", "#e5e7eb"
ROW_H, BAR_H = 44, 18
TOL = 0.01


def fail(msg):
    sys.exit("render-native-models: " + msg)


def xp(v):
    return X0 + (v - VMIN) * (X1 - X0) / (VMAX - VMIN)


def pretty(model):
    m = model.split("/")[-1]
    parts = m.split("-")
    if parts[0] == "gpt" and len(parts) > 1:
        rest = " ".join(p.capitalize() for p in parts[2:])
        return ("GPT-" + parts[1] + (" " + rest if rest else ""))
    if parts[0] == "grok":
        return "Grok " + " ".join(p.upper() if len(p) <= 2 and not p.isdigit() else p.capitalize() for p in parts[1:])
    return " ".join(p.capitalize() for p in parts)


def parse_native():
    text = README.read_text(encoding="utf-8")
    mt = re.search(r"<!--\s*native-models\s*-->(.*?)<!--\s*/native-models\s*-->", text, re.S)
    if not mt:
        fail("native-models block not found")
    rows = []
    for line in mt.group(1).strip().splitlines():
        if "|" not in line:
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if all(re.fullmatch(r":?-+:?", c) for c in cells):
            continue
        if cells[0].lower() == "provider":
            continue
        if len(cells) < 7:
            fail("unexpected native row: " + line)
        pm = re.search(r"([\d,]+)\s*→\s*([\d,]+)", cells[4])
        if not pm:
            fail("bad token cell: " + cells[4])
        b, a = (int(g.replace(",", "")) for g in pm.groups())
        rep = float(cells[5].replace("%", "").replace("−", "-"))
        calc = (b - a) / b * 100
        if abs(calc - rep) > TOL:
            fail("percentage mismatch for %s %s: %.4f vs %.2f" % (cells[1], cells[2], calc, rep))
        rows.append({
            "label": pretty(cells[1].strip("`")),
            "task": cells[2],
            "pairs": int(cells[3]),
            "before": b, "after": a, "pct": rep,
            "fewer": cells[6],
            "color": INDIGO,
        })
    if len(rows) != 5:
        fail("expected 5 native rows, found %d" % len(rows))
    return rows


def load_json(name, key, color, expected):
    data = json.loads((EVID / name).read_text(encoding="utf-8"))
    models = data.get("models") if isinstance(data, dict) else data
    if not isinstance(models, list):
        fail(name + ": models array missing")
    if len(models) != expected:
        fail("%s: expected %d models, found %d" % (name, expected, len(models)))
    rows = []
    for m in models:
        try:
            b = int(m["arms"]["observe"]["usage"][key])
            a = int(m["arms"]["reduce"]["usage"][key])
            rep = float(m["reductionPercent"])
        except (KeyError, TypeError, ValueError):
            fail("%s: malformed model entry %r" % (name, m.get("model") if isinstance(m, dict) else m))
        calc = (b - a) / b * 100
        if abs(calc - rep) > TOL:
            fail("%s: %s mismatch %.4f vs %.4f" % (name, m["model"], calc, rep))
        rows.append({
            "label": pretty(m["model"]),
            "task": "Historical repair",
            "pairs": 1,
            "before": b, "after": a, "pct": rep,
            "fewer": None,
            "color": color,
        })
    rows.sort(key=lambda r: -r["pct"])
    return rows


def fmt_pct(v):
    return ("−" if v < 0 else "") + "%.2f%%" % abs(v)


def main():
    native = parse_native()
    openai = load_json("openai-reductions.json", "totalTokens", INDIGO, 9)
    grok = load_json("grok-reductions.json", "reportedTotal", TEAL, 4)
    groups = [
        ("December 2026 · Native OpenAI Codex, observe → TokenPilot", "Five task comparisons, each task kept separate", native),
        ("October 6, 2026 · OpenAI Codex, observe → reduce", "Historical repair, 9 models, one pair each", openai),
        ("October 6, 2026 · xAI Grok Build, observe → reduce", "Historical repair, 4 models, one pair each", grok),
    ]
    allv = [r["pct"] for _, _, rs in groups for r in rs]
    if min(allv) < VMIN or max(allv) > VMAX:
        fail("value outside axis range")

    body = []
    y = 122
    # column headers
    body.append('<text x="24" y="%d" class="h">Model · task · pairs</text>' % y)
    body.append('<text x="%.0f" y="%d" class="h">Token reduction (%%)</text>' % (X0, y))
    body.append('<text x="815" y="%d" class="h">Δ %%</text>' % y)
    body.append('<text x="899" y="%d" class="h">Tokens before → after</text>' % y)
    y += 14
    for title, sub, rows in groups:
        body.append('<rect x="16" y="%d" width="1048" height="40" rx="8" fill="#f5f6fb"/>' % y)
        body.append('<text x="30" y="%d" class="gt">%s</text>' % (y + 18, escape(title)))
        body.append('<text x="30" y="%d" class="gs">%s</text>' % (y + 33, escape(sub)))
        y += 48
        top = y
        bottom = y + ROW_H * len(rows)
        for t in range(-20, 81, 20):
            body.append('<line x1="%.1f" y1="%d" x2="%.1f" y2="%d" stroke="%s" stroke-width="1"/>' % (xp(t), top, xp(t), bottom, GRID))
        body.append('<line x1="%.1f" y1="%d" x2="%.1f" y2="%d" stroke="#374151" stroke-width="1.5"/>' % (xp(0), top, xp(0), bottom))
        for i, r in enumerate(rows):
            cy = top + i * ROW_H + ROW_H / 2
            pl = "pair" if r["pairs"] == 1 else "pairs"
            sub2 = "%s · %d %s" % (r["task"], r["pairs"], pl)
            if r["fewer"]:
                sub2 += " · %s used fewer tokens" % r["fewer"]
            body.append('<text x="24" y="%.1f" class="ml">%s</text>' % (cy - 3, escape(r["label"])))
            body.append('<text x="24" y="%.1f" class="ms">%s</text>' % (cy + 12, escape(sub2)))
            v = r["pct"]
            col = RUST if v < 0 else r["color"]
            x_a, x_b = (xp(v), xp(0)) if v < 0 else (xp(0), xp(v))
            body.append('<rect x="%.1f" y="%.1f" width="%.1f" height="%d" rx="6" fill="%s"/>' % (x_a, cy - BAR_H / 2, max(x_b - x_a, 3), BAR_H, col))
            body.append('<text x="815" y="%.1f" class="pv" fill="%s">%s</text>' % (cy + 5, col, fmt_pct(v)))
            body.append('<text x="885" y="%.1f" class="tk">%s → %s</text>' % (cy + 4, "{:,}".format(r["before"]), "{:,}".format(r["after"])))
        y = bottom
        for t in range(-20, 81, 20):
            body.append('<text x="%.1f" y="%d" class="ax" text-anchor="middle">%d%%</text>' % (xp(t), y + 14, t))
        y += 34
    notes = [
        "Totals are input plus output tokens and include cached input. Positive = fewer tokens; rust bars (negative) = more tokens.",
        "Results are task-specific observations, not universal estimates, and are never pooled across tasks. No dollar claims.",
        "Sources: ENGINEERING.md native table; docs/evidence/2026-10-06/openai-reductions.json and grok-reductions.json. Percentages re-verified from counts.",
    ]
    for n in notes:
        body.append('<text x="24" y="%d" class="ft">%s</text>' % (y + 6, escape(n)))
        y += 18
    height = y + 16

    title = "Native coding · OpenAI Codex and Grok Build"
    desc = ("Horizontal bar chart of paired token reductions, axis from -20 to 90 percent. "
            "Five December 2026 native Codex task comparisons, then nine OpenAI Codex and four xAI Grok Build "
            "models on one historical October 6, 2026 repair task. Each row shows model, task, matched pairs, "
            "percent reduction and tokens before and after. Cached input is included; results are task-specific.")
    head = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img" aria-labelledby="t d">\n'
        '<title id="t">%s</title>\n<desc id="d">%s</desc>\n'
        '<style>text{font-family:Georgia,"Times New Roman",serif;fill:%s}'
        '.h{font:600 11px Helvetica,Arial,sans-serif;fill:%s;text-transform:uppercase;letter-spacing:.5px}'
        '.gt{font:700 14px Helvetica,Arial,sans-serif}.gs{font:12px Helvetica,Arial,sans-serif;fill:%s}'
        '.ml{font:700 13px Helvetica,Arial,sans-serif}.ms{font:11px Helvetica,Arial,sans-serif;fill:%s}'
        '.pv{font:700 14px Helvetica,Arial,sans-serif}.tk{font:12px Helvetica,Arial,sans-serif}'
        '.ax{font:11px Helvetica,Arial,sans-serif;fill:%s}.ft{font:11px Helvetica,Arial,sans-serif;fill:%s}</style>\n'
        '<rect width="%d" height="%d" fill="#ffffff"/>\n'
        '<text x="24" y="42" style="font:700 24px Georgia,serif">%s</text>\n'
        '<text x="24" y="66" style="font:13px Helvetica,Arial,sans-serif;fill:%s">Paired observe vs treated runs on identical tasks · cached input included · task-specific, not universal</text>\n'
        '<text x="24" y="86" style="font:13px Helvetica,Arial,sans-serif;fill:%s">Bars: <tspan fill="%s">indigo = OpenAI Codex</tspan> · <tspan fill="%s">teal = xAI Grok Build</tspan> · <tspan fill="%s">rust = more tokens</tspan></text>\n'
    ) % (W, height, W, height, escape(title), escape(desc), INK, MUTED, MUTED, MUTED, MUTED, MUTED,
         W, height, escape(title), MUTED, MUTED, INDIGO, TEAL, RUST)
    svg = head + "\n".join(body) + "\n</svg>\n"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(svg, encoding="utf-8")
    print("wrote", OUT.relative_to(ROOT))


if __name__ == "__main__":
    main()
